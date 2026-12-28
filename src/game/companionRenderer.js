import { atlases, drawAtlasFrame } from './atlasLoader';

// Reusable scratch surface result (zero allocations per frame!)
const _surf = { x: 0, feetY: 0, onSameLevel: true };
const _drawOpts = { flipDefault: false, smooth: true, alpha: 0.92 };
const WALK_GROUPS = {
  muichiro: 'muichiro_walk',
  chuuya: 'chuuya_walk',
  yuta: 'yuta_walk',
  giyu: 'giyu_walk',
};
const ATK_GROUPS = {
  muichiro: 'muichiro_attack',
  chuuya: 'chuuya_attack',
  yuta: 'yuta_attack',
  giyu: 'giyu_attack',
};

/**
 * Zero-allocation lookup of the solid platform surface beneath rawX.
 * Writes directly into `out` ({ x, feetY, onSameLevel }).
 */
export function resolveSupportSurface(rawX, refFeetY, halfW, platforms, out = _surf) {
  if (!platforms || platforms.length === 0) {
    out.x = rawX;
    out.feetY = refFeetY;
    out.onSameLevel = true;
    return out;
  }

  const margin = 12;
  const cx = rawX + halfW;
  let sameY = Infinity;
  let sameDiff = Infinity;
  let belowY = Infinity;
  let highestY = Infinity;
  let foundCover = false;

  for (let i = 0; i < platforms.length; i++) {
    const p = platforms[i];
    if (cx >= p.x + margin && cx <= p.x + p.w - margin) {
      foundCover = true;
      const diff = Math.abs(p.y - refFeetY);
      if (diff <= 28 && diff < sameDiff) {
        sameDiff = diff;
        sameY = p.y;
      }
      if (p.y >= refFeetY - 14 && p.y < belowY) {
        belowY = p.y;
      }
      if (p.y < highestY) {
        highestY = p.y;
      }
    }
  }

  if (foundCover) {
    out.x = rawX;
    if (sameDiff < Infinity) {
      out.feetY = sameY;
      out.onSameLevel = true;
    } else if (belowY < Infinity) {
      out.feetY = belowY;
      out.onSameLevel = false;
    } else {
      out.feetY = highestY;
      out.onSameLevel = false;
    }
    return out;
  }

  // Pit gap: pull X onto the nearest solid platform edge so no ally hovers over open air
  let bestX = rawX;
  let bestFeetY = refFeetY;
  let bestScore = Infinity;
  for (let i = 0; i < platforms.length; i++) {
    const p = platforms[i];
    if (p.w < margin * 2 + 8) continue;
    const minCx = p.x + margin + 6;
    const maxCx = p.x + p.w - margin - 6;
    const clampedCx = cx < minCx ? minCx : cx > maxCx ? maxCx : cx;
    const dx = Math.abs(clampedCx - cx);
    const elevPenalty = p.y < refFeetY - 24 ? 120 : 0;
    if (dx + elevPenalty < bestScore) {
      bestScore = dx + elevPenalty;
      bestX = clampedCx - halfW;
      bestFeetY = p.y;
    }
  }
  out.x = bestX;
  out.feetY = bestFeetY;
  out.onSameLevel = Math.abs(bestFeetY - refFeetY) <= 28;
  return out;
}

/**
 * Advance companion positions on the fixed 60Hz simulation tick (never inside render!).
 */
export function updateCompanions(activeRescues, player, platforms) {
  if (!activeRescues || activeRescues.length === 0) return;
  if (!player._compPos) player._compPos = {};

  const facingDir = player.facingLeft ? -1 : 1;
  const halfW = player.width / 2;
  const akariGround = resolveSupportSurface(player.x, player.y + player.height, halfW, platforms, _surf);
  const refFeetY = player.isGrounded ? player.y + player.height : akariGround.feetY;

  for (let idx = 0; idx < activeRescues.length; idx++) {
    const char = activeRescues[idx];
    const slotOffset = 58 + idx * 48;
    const rawTargetX = Math.max(12, player.x - facingDir * slotOffset);
    const targetSurf = resolveSupportSurface(rawTargetX, refFeetY, halfW, platforms, _surf);
    const targetX = targetSurf.x;

    let pos = player._compPos[char.id];
    if (!pos) {
      pos = {
        x: targetX,
        y: targetSurf.feetY - player.height,
        vy: 0,
        floorFeetY: targetSurf.feetY,
        isMoving: false,
        facingLeft: player.facingLeft,
      };
      player._compPos[char.id] = pos;
    }

    const dx = targetX - pos.x;
    const lerpX = Math.max(0.07, 0.12 - idx * 0.01);
    pos.x += dx * lerpX;

    const currentSurf = resolveSupportSurface(pos.x, refFeetY, halfW, platforms, _surf);
    if (Math.abs(currentSurf.x - pos.x) > 0.5) {
      pos.x += (currentSurf.x - pos.x) * 0.35;
    }
    const floorFeetY = currentSurf.feetY;
    pos.floorFeetY = floorFeetY;
    const targetY = floorFeetY - player.height;
    const dy = targetY - pos.y;

    if (dy > 2) {
      pos.vy = Math.min((pos.vy || 0) + 0.65, 11);
      pos.y = Math.min(targetY, pos.y + pos.vy);
    } else if (dy < -2) {
      pos.vy = 0;
      pos.y += dy * 0.18;
    } else {
      pos.vy = 0;
      pos.y = targetY;
    }

    pos.isMoving = Math.abs(dx) > 2.6;
    pos.facingLeft = pos.isMoving ? dx < 0 : player.facingLeft;
  }
}

/**
 * Pure render of rescued companions + batched additive attack glow overlays.
 */
export function drawCompanions(ctx, activeRescues, player, cameraX, frames, nearEnemies = false) {
  if (!activeRescues || activeRescues.length === 0 || !player._compPos) return;
  const flipMap = (atlases.companions && atlases.companions.flipDefault) || {};
  const halfW = player.width / 2;
  const shouldAttack = Boolean(nearEnemies);

  // Pass 1: Grounding shadows (single fillStyle state!)
  ctx.save();
  ctx.fillStyle = '#000000';
  for (let idx = activeRescues.length - 1; idx >= 0; idx--) {
    const pos = player._compPos[activeRescues[idx].id];
    if (!pos) continue;
    const cx = Math.round(pos.x - cameraX + halfW);
    const floorFeetY = pos.floorFeetY !== undefined ? pos.floorFeetY : pos.y + player.height;
    const airGap = Math.max(0, floorFeetY - (pos.y + player.height));
    const shadowScale = Math.max(0.45, 1 - airGap / 140);
    ctx.globalAlpha = 0.36 * shadowScale;
    ctx.beginPath();
    ctx.ellipse(cx, Math.round(floorFeetY + 1), 14 * shadowScale, 4 * shadowScale, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // Pass 2: Companion sprites back-to-front (zero GC options object reuse!)
  for (let idx = activeRescues.length - 1; idx >= 0; idx--) {
    const char = activeRescues[idx];
    const pos = player._compPos[char.id];
    if (!pos) continue;

    const cx = Math.round(pos.x - cameraX + halfW);
    const groundY = Math.round(pos.y + player.height + 2);
    const groupName = shouldAttack ? ATK_GROUPS[char.id] : WALK_GROUPS[char.id];
    const frameCount = atlases.companions?.frames?.[groupName]?.length || 1;
    const speedDiv = shouldAttack ? (frameCount <= 5 ? 6 : 4) : (frameCount <= 5 ? 6 : 5);
    const frameIdx = shouldAttack || pos.isMoving ? Math.floor(frames / speedDiv) : 0;
    const renderH = shouldAttack ? 62 : 56;

    _drawOpts.flipDefault = Boolean(flipMap[char.id]);
    const drawn = drawAtlasFrame(ctx, 'companions', groupName, frameIdx, cx, groundY, renderH, pos.facingLeft, _drawOpts);
    if (!drawn) {
      ctx.fillStyle = char.color || '#a855f7';
      ctx.fillRect(cx - 10, groundY - 36, 20, 34);
    }
  }

  // Pass 3: Single batched additive pass for elemental attack auras (avoids per-sprite GPU flush!)
  if (shouldAttack) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let idx = activeRescues.length - 1; idx >= 0; idx--) {
      const char = activeRescues[idx];
      const pos = player._compPos[char.id];
      if (!pos) continue;
      const cx = Math.round(pos.x - cameraX + halfW);
      const groundY = Math.round(pos.y + player.height + 2);
      if (char.id === 'muichiro') {
        ctx.fillStyle = 'rgba(224, 242, 254, 0.16)';
        for (let i = 0; i < 2; i++) {
          const mx = cx + Math.sin(frames / 10 + i * 2.4) * 14;
          const my = groundY - 18 - i * 10;
          ctx.beginPath();
          ctx.arc(mx, my, 8 + ((frames / 3 + i * 4) % 7), 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (char.id === 'chuuya') {
        ctx.strokeStyle = 'rgba(251, 146, 60, 0.34)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(cx, groundY - 22, 13 + ((frames * 0.8) % 16), 0, Math.PI * 2);
        ctx.stroke();
      } else if (char.id === 'yuta') {
        ctx.fillStyle = 'rgba(232, 121, 249, 0.3)';
        for (let i = 0; i < 3; i++) {
          const px = cx + Math.sin(frames / 7 + i * 2.1) * 18;
          const py = groundY - 24 + Math.cos(frames / 7 + i * 2.1) * 12;
          ctx.fillRect(px, py, 3, 3);
        }
      } else if (char.id === 'giyu') {
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.32)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(cx, groundY - 22, 14 + Math.sin(frames / 6) * 4, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    ctx.restore();
  }
}
