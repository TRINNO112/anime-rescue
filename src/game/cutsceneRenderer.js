import { atlases, drawAtlasFrame } from './atlasLoader';

const RESCUE_DIALOGUES = {
  muichiro: {
    avatar: '🗡️',
    title: 'MIST HASHIRA • MUICHIRO TOKITO',
    speech: 'Happy Birthday, Akari-san! Mist Breathing 7th Form — Obscuring Clouds! You unlocked Air Double Jump + Mist Cyclone!',
  },
  chuuya: {
    avatar: '🍷',
    title: 'GRAVITY USER • CHUUYA NAKAHARA',
    speech: 'Happy Birthday, Akari! Upon the Tainted Sorrow — nobody locks us in cages! You unlocked Gravity Float + Gravity Crush!',
  },
  yuta: {
    avatar: '💍',
    title: 'SPECIAL GRADE • YUTA OKKOTSU',
    speech: 'Akari-san, Happy Birthday! Rika and I are right behind you. You unlocked Cursed Wave Slash on your Special button!',
  },
  giyu: {
    avatar: '🌊',
    title: 'WATER HASHIRA • GIYU TOMIOKA',
    speech: 'Happy Birthday, Akari. Water Breathing 11th Form — Dead Calm. My Water Shield protects you from shadow strikes.',
  },
};

export const lastOkBtnBounds = { x: 0, y: 0, w: 0, h: 0, viewW: 1000, viewH: 500 };

const _wrapCache = { key: '', lines: [] };

export function drawRescueCutscene(ctx, cutsceneData, viewW, viewH, frames) {
  if (!cutsceneData || !cutsceneData.active || !cutsceneData.char) return;

  const char = cutsceneData.char;
  const dialog = RESCUE_DIALOGUES[char.id] || {
    avatar: '👑',
    title: `${char.name.toUpperCase()} RESCUED!`,
    speech: `Happy Birthday, Akari! Let's defeat the Shadow Overlord together!`,
  };

  ctx.save();
  ctx.fillStyle = 'rgba(5, 3, 14, 0.72)';
  ctx.fillRect(0, 0, viewW, viewH);

  const compact = viewH < 430 || viewW < 680;
  const cardW = Math.min(720, viewW - 44);
  const fontSize = compact ? 12 : 14;
  const lineH = compact ? 18 : 21;
  const cardH = compact ? 116 : 132;
  const cardX = Math.round((viewW - cardW) / 2);
  const cardY = Math.round(viewH - cardH - 38);

  // Showcase animated attack sprite above the dialogue box
  const flipMap = (atlases.companions && atlases.companions.flipDefault) || {};
  const atkGroup = `${char.id}_attack`;
  const spriteY = Math.max(150, cardY - 14);
  const auraR = compact ? 52 : 66;
  ctx.fillStyle = `${char.color}2e`;
  ctx.beginPath();
  ctx.arc(viewW / 2, spriteY - 52, auraR, 0, Math.PI * 2);
  ctx.fill();

  drawAtlasFrame(
    ctx,
    'companions',
    atkGroup,
    Math.floor(frames / 6),
    viewW / 2,
    spriteY,
    compact ? 98 : 118,
    false,
    { flipDefault: Boolean(flipMap[char.id]), smooth: true }
  );

  // Dialogue card
  ctx.fillStyle = 'rgba(10, 8, 24, 0.96)';
  ctx.strokeStyle = char.color || '#a855f7';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.roundRect(cardX, cardY, cardW, cardH, 16);
  ctx.fill();
  ctx.stroke();

  // Portrait badge
  const portR = compact ? 24 : 28;
  const portCx = cardX + 16 + portR;
  const portCy = cardY + cardH / 2 - 4;
  ctx.fillStyle = `${char.color}30`;
  ctx.beginPath();
  ctx.arc(portCx, portCy, portR, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.font = `${compact ? 22 : 28}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(dialog.avatar, portCx, portCy + 1);

  // Cached word-wrapped speech text
  const textX = portCx + portR + 16;
  const maxTextW = cardW - (textX - cardX) - 22;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = char.color || '#ffd13b';
  ctx.font = `800 ${compact ? 11 : 12}px Outfit, system-ui, sans-serif`;
  ctx.fillText(dialog.title, textX, cardY + 28);

  ctx.fillStyle = '#f8fafc';
  ctx.font = `600 ${fontSize}px Outfit, system-ui, sans-serif`;
  const wrapKey = `${char.id}|${maxTextW}|${fontSize}`;
  if (_wrapCache.key !== wrapKey) {
    const words = dialog.speech.split(' ');
    const lines = [];
    let line = '';
    for (let i = 0; i < words.length; i++) {
      const test = line + words[i] + ' ';
      if (ctx.measureText(test).width > maxTextW && i > 0) {
        lines.push(line.trim());
        line = words[i] + ' ';
      } else {
        line = test;
      }
    }
    if (line.trim()) lines.push(line.trim());
    _wrapCache.key = wrapKey;
    _wrapCache.lines = lines;
  }
  let ly = cardY + 52;
  for (let i = 0; i < _wrapCache.lines.length; i++) {
    ctx.fillText(_wrapCache.lines[i], textX, ly);
    ly += lineH;
  }

  // OK button
  const btnW = 148;
  const btnH = 34;
  const btnX = cardX + cardW - btnW - 14;
  const btnY = cardY + cardH - btnH - 10;

  lastOkBtnBounds.x = btnX;
  lastOkBtnBounds.y = btnY;
  lastOkBtnBounds.w = btnW;
  lastOkBtnBounds.h = btnH;
  lastOkBtnBounds.viewW = viewW;
  lastOkBtnBounds.viewH = viewH;

  ctx.fillStyle = char.color || '#ffd13b';
  ctx.beginPath();
  ctx.roundRect(btnX, btnY, btnW, btnH, 999);
  ctx.fill();

  ctx.fillStyle = '#07040f';
  ctx.font = `800 12px Outfit, system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('CONTINUE ▶', btnX + btnW / 2, btnY + btnH / 2 + 1);

  ctx.restore();
}

export function isInsideCutsceneDismiss(clickX, clickY, canvasEl) {
  if (!canvasEl) return true;
  const rect = canvasEl.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return false;
  const cx = ((clickX - rect.left) / rect.width) * lastOkBtnBounds.viewW;
  const cy = ((clickY - rect.top) / rect.height) * lastOkBtnBounds.viewH;
  return cx >= 0 && cy >= 0 && cx <= lastOkBtnBounds.viewW && cy <= lastOkBtnBounds.viewH;
}
