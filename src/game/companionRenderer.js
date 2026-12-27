import { atlases, drawAtlasFrame } from './atlasLoader';

/**
 * Find the real solid platform surface under a companion's X coordinate.
 * - If horizontally over a platform near Akari's height, stand on it with her.
 * - Otherwise drop cleanly to the highest solid platform directly beneath (e.g. main ground).
 * - If over a pit gap with no platform below, clamp X onto the nearest solid edge.
 */
function resolveCompanionSurface(rawX, refFeetY, halfW, platforms) {
  if (!platforms || platforms.length === 0) {
    return { x: rawX, feetY: refFeetY, onSameLevel: true };
  }
  const margin = 12;
  const cx = rawX + halfW;
  const covering = platforms.filter((p) => cx >= p.x + margin && cx <= p.x + p.w - margin);

  if (covering.length > 0) {
    // Prefer a platform close to Akari's feet (same elevated ledge if they fit on it)
    const sameLevel = covering
      .filter((p) => Math.abs(p.y - refFeetY) <= 28)
      .sort((a, b) => Math.abs(a.y - refFeetY) - Math.abs(b.y - refFeetY));
    if (sameLevel.length > 0) {
      return { x: rawX, feetY: sameLevel[0].y, onSameLevel: true };
    }
    // Otherwise stand on the highest solid surface below Akari's feet (never float in sky!)
    const below = covering.filter((p) => p.y >= refFeetY - 14).sort((a, b) => a.y - b.y);
    if (below.length > 0) {
      return { x: rawX, feetY: below[0].y, onSameLevel: false };
    }
    // Fallback: lowest platform covering cx (e.g. player jumped high above a ledge)
    const highest = covering.sort((a, b) => a.y - b.y)[0];
    return { x: rawX, feetY: highest.y, onSameLevel: false };
  }

  // Pit gap: pull X onto the nearest solid platform edge so no ally hovers over open air
  let bestX = rawX;
  let bestFeetY = refFeetY;
  let bestDist = Infinity;
  for (let i = 0; i < platforms.length; i++) {
    const p = platforms[i];
    if (p.w < margin * 2 + 8) continue;
    const clampedCx = Math.max(p.x + margin + 6, Math.min(p.x + p.w - margin - 6, cx));
    const dx = Math.abs(clampedCx - cx);
    // Slightly prefer the ground slab / platforms at or below Akari's elevation
    const elevPenalty = p.y < refFeetY - 24 ? 120 : 0;
    if (dx + elevPenalty < bestDist) {
      bestDist = dx + elevPenalty;
      bestX = clampedCx - halfW;
      bestFeetY = p.y;
    }
  }
  return { x: bestX, feetY: bestFeetY, onSameLevel: Math.abs(bestFeetY - refFeetY) <= 28 };
}

/**
 * Render rescued companions in a clean, non-overlapping squad formation strictly behind Akari.
 * Every ally snaps/settles onto real solid platform geometry so nobody ever floats in empty sky.
 */
export function drawCompanions(ctx, activeRescues, player, platforms, cameraX, frames, nearEnemies = false) {
  const flipMap = (atlases.companions && atlases.companions.flipDefault) || {};
  if (!player._compPos) player._compPos = {};

  const facingDir = player.facingLeft ? -1 : 1;
  const halfW = player.width / 2;
  // Use Akari's real ground level below her if she is mid-jump so allies stay grounded
  const akariGround = resolveCompanionSurface(player.x, player.y + player.height, halfW, platforms);
  const refFeetY = player.isGrounded ? player.y + player.height : akariGround.feetY;

  // Draw back-to-front so companions closer to Akari stay crisp in front of further ones
  for (let idx = activeRescues.length - 1; idx >= 0; idx--) {
    const char = activeRescues[idx];
    const slotOffset = 62 + idx * 54;
    const rawTargetX = Math.max(8, player.x - facingDir * slotOffset);
    const targetSurf = resolveCompanionSurface(rawTargetX, refFeetY, halfW, platforms);
    const targetX = targetSurf.x;

    let pos = player._compPos[char.id];
    if (!pos) {
      pos = {
        x: targetX,
        y: targetSurf.feetY - player.height,
        vy: 0,
        facingLeft: player.facingLeft,
      };
      player._compPos[char.id] = pos;
    }

    const dx = targetX - pos.x;
    const lerpX = Math.max(0.06, 0.11 - idx * 0.01);
    pos.x += dx * lerpX;

    // Resolve the actual solid floor directly under the companion's CURRENT X
    const currentSurf = resolveCompanionSurface(pos.x, refFeetY, halfW, platforms);
    // Keep companion from drifting over a pit mid-lerp
    if (Math.abs(currentSurf.x - pos.x) > 0.5) {
      pos.x += (currentSurf.x - pos.x) * 0.35;
    }
    const floorFeetY = currentSurf.feetY;
    const targetY = floorFeetY - player.height;
    const dy = targetY - pos.y;

    if (dy > 2) {
      // Falling down off an elevated ledge onto ground below: smooth crisp gravity
      pos.vy = Math.min((pos.vy || 0) + 0.65, 11);
      pos.y = Math.min(targetY, pos.y + pos.vy);
    } else if (dy < -2) {
      // Climbing/hopping up onto a ledge once horizontally over it
      pos.vy = 0;
      pos.y += dy * 0.18;
    } else {
      pos.vy = 0;
      pos.y = targetY;
    }

    const isMoving = Math.abs(dx) > 2.6;
    if (isMoving) {
      pos.facingLeft = dx < 0;
    } else {
      pos.facingLeft = player.facingLeft;
    }

    const cx = pos.x - cameraX + halfW;
    const groundY = pos.y + player.height + 2;
    const shadowY = floorFeetY + 1;
    const airGap = Math.max(0, floorFeetY - (pos.y + player.height));
    const shadowScale = Math.max(0.45, 1 - airGap / 140);

    const shouldAttack = Boolean(nearEnemies);
    const groupName = shouldAttack ? `${char.id}_attack` : `${char.id}_walk`;

    const frameCount = atlases.companions?.frames?.[groupName]?.length || 1;
    const speedDiv = shouldAttack ? (frameCount <= 5 ? 6 : 4) : (frameCount <= 5 ? 6 : 5);
    const frameIdx = shouldAttack || isMoving ? Math.floor(frames / speedDiv) : 0;
    const renderH = shouldAttack ? 62 : 56;

    // Grounding shadow always rests on the solid platform surface beneath the companion
    ctx.save();
    ctx.fillStyle = `rgba(0, 0, 0, ${(0.36 * shadowScale).toFixed(2)})`;
    ctx.beginPath();
    ctx.ellipse(cx, shadowY, 14 * shadowScale, 4 * shadowScale, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    const drawn = drawAtlasFrame(
      ctx,
      'companions',
      groupName,
      frameIdx,
      cx,
      groundY,
      renderH,
      pos.facingLeft,
      { flipDefault: Boolean(flipMap[char.id]), smooth: true, alpha: 0.92 }
    );

    if (drawn && shouldAttack) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      if (char.id === 'muichiro') {
        ctx.fillStyle = 'rgba(224, 242, 254, 0.22)';
        for (let i = 0; i < 3; i++) {
          const mx = cx + Math.sin(frames / 10 + i * 2) * 14;
          const my = groundY - 16 - i * 9;
          ctx.beginPath();
          ctx.arc(mx, my, 8 + ((frames / 3 + i * 4) % 8), 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (char.id === 'chuuya') {
        ctx.strokeStyle = 'rgba(251, 146, 60, 0.35)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(cx, groundY - 22, 13 + ((frames * 0.8) % 18), 0, Math.PI * 2);
        ctx.stroke();
      } else if (char.id === 'yuta') {
        ctx.fillStyle = 'rgba(232, 121, 249, 0.3)';
        for (let i = 0; i < 3; i++) {
          const px = cx + Math.sin(frames / 7 + i * 2.1) * 18;
          const py = groundY - 24 + Math.cos(frames / 7 + i * 2.1) * 12;
          ctx.fillRect(px, py, 3, 3);
        }
      } else if (char.id === 'giyu') {
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.35)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(cx, groundY - 22, 14 + Math.sin(frames / 6) * 4, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }

    if (!drawn) {
      ctx.save();
      ctx.fillStyle = char.color || '#a855f7';
      ctx.fillRect(cx - 10, groundY - 36, 20, 34);
      ctx.restore();
    }
  }
}
