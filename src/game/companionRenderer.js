import { atlases, drawAtlasFrame } from './atlasLoader';

export function drawCompanions(ctx, activeRescues, player, cameraX, frames, nearEnemies = false) {
  const flipMap = (atlases.companions && atlases.companions.flipDefault) || {};

  activeRescues.forEach((char, idx) => {
    const targetIdx = Math.max(0, player.history.length - 1 - (idx + 1) * 14);
    const offsetHistory = player.history[targetIdx] || { x: player.x, y: player.y };
    const cx = offsetHistory.x - cameraX + player.width / 2;
    const groundY = offsetHistory.y + player.height + 2;

    const isMoving = Math.abs(player.vx) > 0.25;
    const shouldAttack = Boolean(nearEnemies);
    const groupName = shouldAttack
      ? `${char.id}_attack`
      : !isMoving && atlases.companions?.frames?.[`${char.id}_idle`]
        ? `${char.id}_idle`
        : `${char.id}_walk`;

    const speedDiv = shouldAttack ? 4 : 5;
    const frameIdx = shouldAttack || isMoving || groupName.endsWith('_idle')
      ? Math.floor(frames / speedDiv)
      : 0;
    const renderH = shouldAttack ? 68 : 60;

    const drawn = drawAtlasFrame(
      ctx,
      'companions',
      groupName,
      frameIdx,
      cx,
      groundY,
      renderH,
      player.facingLeft,
      { flipDefault: Boolean(flipMap[char.id]), smooth: char.id !== 'giyu' }
    );

    if (drawn && shouldAttack) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      if (char.id === 'muichiro') {
        ctx.fillStyle = 'rgba(224, 242, 254, 0.24)';
        for (let i = 0; i < 3; i++) {
          const mx = cx + Math.sin(frames / 10 + i * 2) * 16;
          const my = groundY - 18 - i * 10;
          ctx.beginPath();
          ctx.arc(mx, my, 9 + ((frames / 3 + i * 4) % 10), 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (char.id === 'chuuya') {
        ctx.strokeStyle = 'rgba(251, 146, 60, 0.4)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(cx, groundY - 24, 14 + ((frames * 0.9) % 20), 0, Math.PI * 2);
        ctx.stroke();
      } else if (char.id === 'yuta') {
        ctx.fillStyle = 'rgba(232, 121, 249, 0.35)';
        for (let i = 0; i < 3; i++) {
          const px = cx + Math.sin(frames / 7 + i * 2.1) * 20;
          const py = groundY - 26 + Math.cos(frames / 7 + i * 2.1) * 14;
          ctx.fillRect(px, py, 3, 3);
        }
      } else if (char.id === 'giyu') {
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.4)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(cx, groundY - 24, 15 + Math.sin(frames / 6) * 5, 0, Math.PI * 2);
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
  });
}
