import { atlases, envImages, drawAtlasFrame } from './atlasLoader';
import { CHARACTERS } from './levelsConfig';

const CHAR_BY_ID = Object.fromEntries(CHARACTERS.map((c) => [c.id, c]));

function tileLayer(ctx, img, offsetX, y, drawW, drawH, viewW) {
  if (!img || !img.complete || img.naturalWidth === 0) return false;
  const start = -((offsetX % drawW) + drawW) % drawW - drawW;
  const iy = Math.round(y);
  for (let x = start; x < viewW + drawW; x += drawW) {
    ctx.drawImage(img, Math.round(x), iy, drawW, drawH);
  }
  return true;
}

export class EnvironmentRenderer {
  constructor(viewH = 500) {
    this.h = viewH;
    this._cachedTheme = null;
    this._skyGrad = null;
    this._overlayGrad = null;
    this.stars = Array.from({ length: 84 }, () => ({
      x: Math.random() * 1600,
      y: Math.random() * (viewH * 0.56),
      size: Math.random() * 2 + 1,
      opacity: Math.random() * 0.55 + 0.3,
      twinkle: Math.random() * 0.045 + 0.012,
    }));
    this.embers = Array.from({ length: 36 }, () => ({
      x: Math.random() * 4400,
      y: Math.random() * viewH,
      size: Math.random() * 2.4 + 1.2,
      sy: Math.random() * 0.55 + 0.15,
      sx: (Math.random() - 0.5) * 0.35,
      alpha: Math.random() * 0.6 + 0.25,
    }));
  }

  _ensureGradients(ctx, stage) {
    const key = `${stage.id}|${this.h}`;
    if (this._cachedTheme === key) return;
    this._cachedTheme = key;

    const sky = ctx.createLinearGradient(0, 0, 0, this.h);
    sky.addColorStop(0, stage.skyTop);
    sky.addColorStop(1, stage.skyBot);
    this._skyGrad = sky;

    if (stage.theme === 'forest') {
      const mist = ctx.createLinearGradient(0, 320, 0, this.h);
      mist.addColorStop(0, 'rgba(52, 211, 153, 0)');
      mist.addColorStop(1, 'rgba(13, 34, 36, 0.45)');
      this._overlayGrad = mist;
    } else if (stage.theme === 'castle') {
      const vig = ctx.createLinearGradient(0, 0, 0, this.h);
      vig.addColorStop(0, 'rgba(7, 14, 22, 0.45)');
      vig.addColorStop(0.55, 'rgba(7, 14, 22, 0.16)');
      vig.addColorStop(1, 'rgba(7, 14, 22, 0.58)');
      this._overlayGrad = vig;
    } else if (stage.theme === 'lava') {
      const glow = ctx.createLinearGradient(0, this.h - 140, 0, this.h);
      glow.addColorStop(0, 'rgba(239, 68, 68, 0)');
      glow.addColorStop(1, 'rgba(255, 70, 30, 0.34)');
      this._overlayGrad = glow;
    } else {
      this._overlayGrad = null;
    }
  }

  /** Advance background ambient embers on fixed 60Hz tick (never inside render!). */
  update() {
    const h = this.h;
    for (let i = 0; i < this.embers.length; i++) {
      const e = this.embers[i];
      e.y -= e.sy;
      e.x += e.sx;
      if (e.y < -12) e.y = h + 12;
    }
  }

  drawBackground(ctx, stage, cameraX, viewW, frames) {
    ctx.imageSmoothingEnabled = false;
    this._ensureGradients(ctx, stage);
    const theme = stage.theme;

    // 1. Cached Sky Gradient
    ctx.fillStyle = this._skyGrad;
    ctx.fillRect(0, 0, viewW, this.h);

    if (theme === 'night') {
      tileLayer(ctx, envImages.s1_sky, cameraX * 0.03, 0, 220, this.h, viewW);
      this.drawStars(ctx, cameraX, viewW, frames, '#f5d0fe', 1);
      tileLayer(ctx, envImages.s1_mountains, cameraX * 0.1, this.h - 448, 192, 448, viewW);
      tileLayer(ctx, envImages.s1_buildings, cameraX * 0.22, this.h - 190, 640, 160, viewW);
      tileLayer(ctx, envImages.s1_town, cameraX * 0.38, this.h - 244, 1024, 198, viewW);
    } else if (theme === 'forest') {
      tileLayer(ctx, envImages.s2_back, cameraX * 0.06, 0, 1140, this.h, viewW);
      this.drawStars(ctx, cameraX, viewW, frames, '#a7f3d0', 0.45);
      tileLayer(ctx, envImages.s2_mid, cameraX * 0.18, this.h - 448, 320, 448, viewW);
      tileLayer(ctx, envImages.s2_rocks, cameraX * 0.3, this.h - 418, 416, 448, viewW);

      const t1 = envImages.s2_tree1;
      const t2 = envImages.s2_tree2;
      for (let tx = 180; tx < stage.length + 400; tx += 520) {
        const dx = Math.round(tx - cameraX * 0.62);
        if (dx > -260 && dx < viewW + 260) {
          if (t1 && t1.naturalWidth) ctx.drawImage(t1, dx, this.h - 290, 185, 210);
          if (t2 && t2.naturalWidth) ctx.drawImage(t2, dx + 260, this.h - 275, 190, 195);
        }
      }
      if (this._overlayGrad) {
        ctx.fillStyle = this._overlayGrad;
        ctx.fillRect(0, 320, viewW, this.h - 320);
      }
    } else if (theme === 'castle') {
      tileLayer(ctx, envImages.s3_bg, cameraX * 0.2, 0, 1580, this.h, viewW);
      if (this._overlayGrad) {
        ctx.fillStyle = this._overlayGrad;
        ctx.fillRect(0, 0, viewW, this.h);
      }
    } else {
      tileLayer(ctx, envImages.s4_bg, cameraX * 0.1, 0, 900, this.h, viewW);
      tileLayer(ctx, envImages.s4_rocks, cameraX * 0.25, this.h - 460, 392, 480, viewW);
      ctx.globalAlpha = 0.28;
      tileLayer(ctx, envImages.s4_caverns_back, cameraX * 0.4, 0, 888, this.h, viewW);
      ctx.globalAlpha = 1;
      const lava = envImages.s4_lava;
      if (lava && lava.naturalWidth) {
        const wave = Math.sin(frames / 16) * 4;
        tileLayer(ctx, lava, cameraX * 0.55 + frames * 0.35, this.h - 52 + wave, 72, 90, viewW);
      }
      if (this._overlayGrad) {
        ctx.fillStyle = this._overlayGrad;
        ctx.fillRect(0, this.h - 140, viewW, 140);
      }
      // Subtle atmospheric dim veil behind foreground so dark boss & crimson heroes pop clearly
      ctx.fillStyle = 'rgba(10, 4, 18, 0.22)';
      ctx.fillRect(0, 0, viewW, this.h - 90);
    }

    // Floating embers / motes (single fillStyle state + globalAlpha!)
    ctx.fillStyle =
      theme === 'lava' ? '#fb713c' : theme === 'forest' ? '#86efac' : theme === 'castle' ? '#c084fc' : '#ffb4d2';
    const wrapW = viewW + 160;
    for (let i = 0; i < this.embers.length; i++) {
      const e = this.embers[i];
      const ex = (((e.x - cameraX * 0.45) % wrapW) + wrapW) % wrapW - 80;
      ctx.globalAlpha = e.alpha;
      ctx.fillRect(Math.round(ex), Math.round(e.y), e.size, e.size);
    }
    ctx.globalAlpha = 1;
  }

  drawStars(ctx, cameraX, viewW, frames, color, mult = 1) {
    ctx.fillStyle = color;
    for (let i = 0; i < this.stars.length; i++) {
      const s = this.stars[i];
      const a = (Math.sin(frames * s.twinkle) * 0.25 + s.opacity) * mult;
      ctx.globalAlpha = a < 0.08 ? 0.08 : a > 1 ? 1 : a;
      const sx = (((s.x - cameraX * 0.04) % viewW) + viewW) % viewW;
      ctx.fillRect(Math.round(sx), Math.round(s.y), s.size, s.size);
    }
    ctx.globalAlpha = 1;
  }

  drawPlatforms(ctx, stage, cameraX, viewW) {
    ctx.imageSmoothingEnabled = false;
    const theme = stage.theme;
    const plats = stage.platforms;

    for (let i = 0; i < plats.length; i++) {
      const plat = plats[i];
      const px = Math.round(plat.x - cameraX);
      if (px + plat.w < -60 || px > viewW + 60) continue;

      if (theme === 'night' && envImages.s1_tiles) {
        const tiles = envImages.s1_tiles;
        ctx.fillStyle = '#0f0b22';
        ctx.fillRect(px, plat.y, plat.w, plat.h);
        const ts = 16;
        const topH = Math.min(32, plat.h);
        for (let x = px; x < px + plat.w; x += ts) {
          const isL = x === px;
          const isR = x + ts >= px + plat.w;
          const cw = Math.min(ts, px + plat.w - x);
          const srcX = isL ? 32 : isR ? 80 : 48;
          // Slice exact source width cw so partial end-caps never squish!
          ctx.drawImage(tiles, srcX, 32, cw, topH, x, plat.y, cw, topH);
          // Only tile the top 3 rows of bricks (below that is dark mortar covered cleanly by fillRect)
          if (plat.h > topH) {
            ctx.drawImage(tiles, srcX, 48, cw, 16, x, plat.y + topH, cw, Math.min(16, plat.h - topH));
          }
        }
      } else if (theme === 'forest' && envImages.s2_tiles) {
        const tiles = envImages.s2_tiles;
        ctx.fillStyle = '#081b1a';
        ctx.fillRect(px, plat.y, plat.w, plat.h);
        const stripW = 128;
        for (let x = px; x < px + plat.w; x += stripW) {
          const cw = Math.min(stripW, px + plat.w - x);
          ctx.drawImage(tiles, 48, 30, cw, 34, x, plat.y - 2, cw, Math.min(34, plat.h + 2));
        }
        ctx.fillStyle = 'rgba(74, 222, 128, 0.30)';
        ctx.fillRect(px, plat.y, plat.w, 2);
      } else if (theme === 'castle' && envImages.s3_tiles) {
        const tiles = envImages.s3_tiles;
        ctx.fillStyle = '#0c1c20';
        ctx.fillRect(px, plat.y, plat.w, plat.h);
        const sw = 48;
        for (let x = px; x < px + plat.w; x += sw) {
          const cw = Math.min(sw, px + plat.w - x);
          ctx.drawImage(tiles, 64, 91, cw, 21, x, plat.y, cw, Math.min(21, plat.h));
        }
        ctx.fillStyle = 'rgba(192, 132, 252, 0.25)';
        ctx.fillRect(px, plat.y, plat.w, 2);
      } else if (theme === 'lava' && envImages.s4_tiles) {
        const tiles = envImages.s4_tiles;
        ctx.fillStyle = '#1b0d1e';
        ctx.fillRect(px, plat.y, plat.w, plat.h);
        const stripW = 96;
        for (let x = px; x < px + plat.w; x += stripW) {
          const cw = Math.min(stripW, px + plat.w - x);
          ctx.drawImage(tiles, 144, 144, cw, 24, x, plat.y, cw, Math.min(24, plat.h));
        }
        ctx.fillStyle = 'rgba(249, 115, 22, 0.58)';
        ctx.fillRect(px, plat.y, plat.w, 2);
      } else {
        ctx.fillStyle = '#241740';
        ctx.fillRect(px, plat.y, plat.w, plat.h);
        ctx.fillStyle = stage.accent || '#a855f7';
        ctx.fillRect(px, plat.y, plat.w, 3);
      }

      ctx.fillStyle = 'rgba(0,0,0,0.42)';
      ctx.fillRect(px, plat.y + plat.h - 4, plat.w, 4);
    }
  }

  drawCheckpoint(ctx, checkpoint, cameraX, viewW, frames) {
    if (!checkpoint) return;
    const x = Math.round(checkpoint.x - cameraX);
    if (x < -80 || x > viewW + 80) return;
    const y = checkpoint.y;
    const lit = Boolean(checkpoint.activated);
    const pulse = 0.5 + 0.5 * Math.sin(frames / 10);

    ctx.fillStyle = lit ? '#fbbf24' : '#475569';
    ctx.fillRect(x - 3, y - 62, 6, 62);
    ctx.fillRect(x - 14, y - 6, 28, 6);

    if (lit) {
      ctx.fillStyle = 'rgba(255, 209, 59, 0.22)';
      ctx.beginPath();
      ctx.arc(x, y - 50, 32 + pulse * 10, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255, 232, 130, 0.34)';
      ctx.beginPath();
      ctx.arc(x, y - 50, 18 + pulse * 5, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.fillStyle = lit ? '#ffd13b' : '#334155';
    ctx.beginPath();
    ctx.moveTo(x - 12, y - 48);
    ctx.lineTo(x + 12, y - 48);
    ctx.lineTo(x + 16, y - 34);
    ctx.lineTo(x - 16, y - 34);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = lit ? '#ffffff' : '#94a3b8';
    ctx.font = 'bold 10px Outfit, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(lit ? 'SAVED' : 'CHECKPOINT', x, y - 70);
  }

  drawGate(ctx, xPos, groundY, unlocked, cameraX, viewW, frames) {
    const x = Math.round(xPos - cameraX);
    if (x < -120 || x > viewW + 120) return;
    const pulse = 0.5 + 0.5 * Math.sin(frames / 8);

    ctx.fillStyle = unlocked ? '#2e1065' : '#1e1b2e';
    ctx.fillRect(x - 42, groundY - 126, 12, 126);
    ctx.fillRect(x + 30, groundY - 126, 12, 126);
    ctx.fillStyle = unlocked ? '#ffd13b' : '#475569';
    ctx.fillRect(x - 54, groundY - 134, 108, 12);
    ctx.fillRect(x - 46, groundY - 114, 92, 6);

    if (unlocked) {
      ctx.fillStyle = 'rgba(168, 85, 247, 0.28)';
      ctx.beginPath();
      ctx.ellipse(x, groundY - 58, 34 + pulse * 4, 56, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255, 209, 59, 0.62)';
      ctx.beginPath();
      ctx.ellipse(x, groundY - 58, 18 + pulse * 3, 38, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.fillStyle = unlocked ? '#ffd13b' : '#94a3b8';
    ctx.font = '800 11px Outfit, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(unlocked ? 'ENTER GATE ▶' : 'DEFEAT GUARDIAN', x, groundY - 144);
  }

  drawCages(ctx, cages, cameraX, viewW, frames, player) {
    const flipMap = atlases?.companions?.flipDefault || {};
    for (let i = 0; i < cages.length; i++) {
      const cage = cages[i];
      if (cage.rescued) continue;
      const cx = Math.round(cage.x - cameraX);
      if (cx + cage.w < -60 || cx > viewW + 60) continue;

      const animeChar = CHAR_BY_ID[cage.charId];
      const accent = animeChar?.color || '#c084fc';
      const midX = cx + cage.w / 2;
      const bottom = cage.y + cage.h;
      const HALF = cage.w / 2 + 8;
      const left = midX - HALF;
      const right = midX + HALF;
      const span = right - left;
      const top = bottom - 62;
      const apex = top - 20;
      const pulse = 0.5 + Math.sin(frames / 24) * 0.5;

      // Grounding shadow
      ctx.fillStyle = 'rgba(0,0,0,0.36)';
      ctx.beginPath();
      ctx.ellipse(midX, bottom + 1, HALF + 2, 4, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.save();
      ctx.beginPath();
      ctx.moveTo(left, bottom);
      ctx.lineTo(left, top);
      ctx.quadraticCurveTo(left + span * 0.14, top - 3, midX, apex);
      ctx.quadraticCurveTo(right - span * 0.14, top - 3, right, top);
      ctx.lineTo(right, bottom);
      ctx.closePath();
      ctx.fillStyle = '#070512';
      ctx.fill();

      ctx.save();
      ctx.clip();
      ctx.fillStyle = accent;
      ctx.globalAlpha = 0.18 + pulse * 0.14;
      ctx.beginPath();
      ctx.arc(midX, bottom - 22, HALF * 1.15, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;

      if (animeChar) {
        drawAtlasFrame(ctx, 'companions', `${animeChar.id}_walk`, 0, midX, bottom - 3, 48, false, {
          flipDefault: Boolean(flipMap[animeChar.id]),
          smooth: true,
        });
      }
      ctx.restore();

      // Iron bars
      const BAR_W = 3;
      const GAP = 11;
      const halfSpan = span / 2;
      ctx.fillStyle = '#94a3b8';
      for (let bx = midX - Math.floor((HALF - 5) / GAP) * GAP; bx <= right - 5; bx += GAP) {
        const t = bx <= midX ? (bx - left) / halfSpan : (right - bx) / halfSpan;
        const inv = 1 - t;
        const bTop = inv * inv * top + 2 * inv * t * (top - 3) + t * t * apex + 2;
        ctx.fillRect(Math.round(bx - BAR_W / 2), Math.round(bTop), BAR_W, Math.round(bottom - bTop));
      }
      ctx.fillStyle = '#475569';
      ctx.fillRect(left + 2, bottom - 42, span - 4, 4);
      ctx.fillRect(left + 2, bottom - 14, span - 4, 4);

      ctx.lineWidth = 3;
      ctx.strokeStyle = accent;
      ctx.stroke();

      // Crisp cross-platform vector padlock (no OS-dependent emoji!)
      ctx.strokeStyle = '#ffd13b';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(midX, bottom - 31, 4.5, Math.PI, 0);
      ctx.stroke();
      ctx.fillStyle = '#ffd13b';
      ctx.fillRect(midX - 6.5, bottom - 30, 13, 10);
      ctx.fillStyle = '#0f0b22';
      ctx.beginPath();
      ctx.arc(midX, bottom - 25.5, 1.8, 0, Math.PI * 2);
      ctx.fill();

      // Proximity slash prompt
      const dist = Math.hypot(player.x + player.width / 2 - (cage.x + cage.w / 2), player.y - cage.y);
      if (dist < 115) {
        const bounce = Math.round(Math.sin(frames / 7) * 4);
        ctx.fillStyle = 'rgba(10, 8, 26, 0.9)';
        ctx.strokeStyle = accent;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.roundRect(midX - 58, apex - 34 + bounce, 116, 24, 999);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#ffffff';
        ctx.font = '800 10px Outfit, system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('⚔ SLASH TO FREE', midX, apex - 22 + bounce);
      }
      ctx.restore();
    }
  }
}
