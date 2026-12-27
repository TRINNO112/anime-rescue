import { atlases, drawAtlasFrame } from './atlasLoader';

/**
 * Render rescued companions in a clean, non-overlapping squad formation strictly behind Akari.
 * Uses per-companion spring/lerp positions so characters never collapse onto the same pixel when idle!
 */
export function drawCompanions(ctx, activeRescues, player, cameraX, frames, nearEnemies = false) {
  const flipMap = (atlases.companions && atlases.companions.flipDefault) || {};
  if (!player._compPos) player._compPos = {};

  const facingDir = player.facingLeft ? -1 : 1;

  // Draw back-to-front so companions closer to Akari stay crisp in front of further ones
  for (let idx = activeRescues.length - 1; idx >= 0; idx--) {
    const char = activeRescues[idx];
    const slotOffset = 62 + idx * 54;
    const targetX = Math.max(8, player.x - facingDir * slotOffset);
    const targetY = player.y;

    let pos = player._compPos[char.id];
    if (!pos) {
      pos = { x: targetX, y: targetY, facingLeft: player.facingLeft };
      player._compPos[char.id] = pos;
    }

    const dx = targetX - pos.x;
    const dy = targetY - pos.y;
    const lerpX = Math.max(0.06, 0.11 - idx * 0.01);
    const lerpY = 0.13;
    pos.x += dx * lerpX;
    pos.y += dy * lerpY;

    const isMoving = Math.abs(dx) > 2.6;
    if (isMoving) {
      pos.facingLeft = dx < 0;
    } else {
      pos.facingLeft = player.facingLeft;
    }

    const cx = pos.x - cameraX + player.width / 2;
    const groundY = pos.y + player.height + 2;

    const shouldAttack = Boolean(nearEnemies);
    const hasIdle = Boolean(atlases.companions?.frames?.[`${char.id}_idle`]);
    const groupName = shouldAttack
      ? `${char.id}_attack`
      : !isMoving && hasIdle
        ? `${char.id}_idle`
        : `${char.id}_walk`;

    const frameCount = atlases.companions?.frames?.[groupName]?.length || 1;
    const speedDiv = shouldAttack ? (frameCount <= 5 ? 6 : 4) : (frameCount <= 5 ? 6 : 5);
    const frameIdx = shouldAttack || isMoving || groupName.endsWith('_idle')
      ? Math.floor(frames / speedDiv)
      : 0;
    const renderH = shouldAttack ? 62 : 56;

    // Subtle ally grounding shadow so formation spacing reads clearly
    ctx.save();
    ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
    ctx.beginPath();
    ctx.ellipse(cx, groundY - 1, 14, 4, 0, 0, Math.PI * 2);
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
