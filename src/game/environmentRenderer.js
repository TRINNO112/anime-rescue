import { atlases, envImages, drawAtlasFrame } from './atlasLoader';
import { CHARACTERS } from './levelsConfig';

function tileLayer(ctx, img, offsetX, y, drawW, drawH, viewW) {
  if (!img || !img.complete || img.naturalWidth === 0) return false;
  const start = -((offsetX % drawW) + drawW) % drawW - drawW;
  for (let x = start; x < viewW + drawW; x += drawW) {
    ctx.drawImage(img, Math.floor(x), Math.floor(y), drawW, drawH);
  }
  return true;
}

export class EnvironmentRenderer {
  constructor(viewH = 500) {
    this.h = viewH;
    this.stars = Array.from({ length: 90 }, () => ({
      x: Math.random() * 1600,
      y: Math.random() * (viewH * 0.56),
      size: Math.random() * 2 + 1,
      opacity: Math.random() * 0.55 + 0.3,
      twinkle: Math.random() * 0.045 + 0.012,
    }));
    this.embers = Array.from({ length: 42 }, () => ({
      x: Math.random() * 4400,
      y: Math.random() * viewH,
      size: Math.random() * 2.5 + 1.2,
      sy: Math.random() * 0.55 + 0.15,
      sx: (Math.random() - 0.5) * 0.35,
      alpha: Math.random() * 0.65 + 0.25,
    }));
  }

  drawBackground(ctx, stage, cameraX, viewW, frames) {
    ctx.imageSmoothingEnabled = false;
    const theme = stage.theme;

    // 1. Base Sky Gradient
    const sky = ctx.createLinearGradient(0, 0, 0, this.h);
    sky.addColorStop(0, stage.skyTop);
    sky.addColorStop(1, stage.skyBot);
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, viewW, this.h);

    if (theme === 'night') {
      tileLayer(ctx, envImages.s1_sky, cameraX * 0.03, 0, 220, this.h, viewW);
      this.drawStars(ctx, cameraX, viewW, frames, '#f5d0fe');
      tileLayer(ctx, envImages.s1_mountains, cameraX * 0.1, this.h - 448, 192, 448, viewW);
      tileLayer(ctx, envImages.s1_buildings, cameraX * 0.22, this.h - 190, 640, 160, viewW);
      tileLayer(ctx, envImages.s1_town, cameraX * 0.38, this.h - 244, 1024, 198, viewW);
    } else if (theme === 'forest') {
      tileLayer(ctx, envImages.s2_back, cameraX * 0.06, 0, 1140, this.h, viewW);
      this.drawStars(ctx, cameraX, viewW, frames, '#a7f3d0', 0.45);
      tileLayer(ctx, envImages.s2_mid, cameraX * 0.18, this.h - 448, 320, 448, viewW);
      tileLayer(ctx, envImages.s2_rocks, cameraX * 0.3, this.h - 418, 416, 448, viewW);

      // Atmospheric haunted trees anchored to horizon
      const t1 = envImages.s2_tree1;
      const t2 = envImages.s2_tree2;
      for (let tx = 180; tx < stage.length + 400; tx += 520) {
        const dx = tx - cameraX * 0.62;
        if (dx > -260 && dx < viewW + 260) {
          if (t1 && t1.naturalWidth) ctx.drawImage(t1, dx, this.h - 290, 185, 210);
          if (t2 && t2.naturalWidth) ctx.drawImage(t2, dx + 260, this.h - 275, 190, 195);
        }
      }
      // Subtle forest mist band
      const mist = ctx.createLinearGradient(0, 320, 0, this.h);
      mist.addColorStop(0, 'rgba(52, 211, 153, 0)');
      mist.addColorStop(1, 'rgba(13, 34, 36, 0.45)');
      ctx.fillStyle = mist;
      ctx.fillRect(0, 320, viewW, this.h - 320);
    } else if (theme === 'castle') {
      tileLayer(ctx, envImages.s3_bg, cameraX * 0.2, 0, 1580, this.h, viewW);
      // Warm vignette so characters pop clearly against interior stone
      const vig = ctx.createLinearGradient(0, 0, 0, this.h);
      vig.addColorStop(0, 'rgba(7, 14, 22, 0.45)');
      vig.addColorStop(0.55, 'rgba(7, 14, 22, 0.12)');
      vig.addColorStop(1, 'rgba(7, 14, 22, 0.55)');
      ctx.fillStyle = vig;
      ctx.fillRect(0, 0, viewW, this.h);
    } else {
      tileLayer(ctx, envImages.s4_bg, cameraX * 0.1, 0, 900, this.h, viewW);
      tileLayer(ctx, envImages.s4_rocks, cameraX * 0.25, this.h - 460, 392, 480, viewW);
      ctx.save();
      ctx.globalAlpha = 0.28;
      tileLayer(ctx, envImages.s4_caverns_back, cameraX * 0.4, 0, 888, this.h, viewW);
      ctx.restore();
      // Animated bubbling lava glow along pit bottom
      const lava = envImages.s4_lava;
      if (lava && lava.naturalWidth) {
        const wave = Math.sin(frames / 16) * 4;
        tileLayer(ctx, lava, cameraX * 0.55 + frames * 0.35, this.h - 52 + wave, 72, 90, viewW);
      }
      const glow = ctx.createLinearGradient(0, this.h - 140, 0, this.h);
      glow.addColorStop(0, 'rgba(239, 68, 68, 0)');
      glow.addColorStop(1, 'rgba(255, 70, 30, 0.35)');
      ctx.fillStyle = glow;
      ctx.fillRect(0, this.h - 140, viewW, 140);
    }

    // Floating embers / motes / sakura sparks
    const emberColor =
      theme === 'lava' ? '251, 113, 60' : theme === 'forest' ? '134, 239, 172' : theme === 'castle' ? '192, 132, 252' : '255, 180, 210';
    this.embers.forEach((e) => {
      e.y -= e.sy;
      e.x += e.sx;
      if (e.y < -12) e.y = this.h + 12;
      const ex = ((e.x - cameraX * 0.45) % (viewW + 160) + (viewW + 160)) % (viewW + 160) - 80;
      ctx.fillStyle = `rgba(${emberColor}, ${e.alpha})`;
      ctx.fillRect(ex, e.y, e.size, e.size);
    });
  }

  drawStars(ctx, cameraX, viewW, frames, color, mult = 1) {
    this.stars.forEach((s) => {
      const a = (Math.sin(frames * s.twinkle) * 0.25 + s.opacity) * mult;
      ctx.fillStyle = color;
      ctx.globalAlpha = Math.max(0.08, Math.min(1, a));
      const sx = ((s.x - cameraX * 0.04) % viewW + viewW) % viewW;
      ctx.fillRect(sx, s.y, s.size, s.size);
    });
    ctx.globalAlpha = 1;
  }

  drawPlatforms(ctx, stage, cameraX, viewW) {
    ctx.imageSmoothingEnabled = false;
    const theme = stage.theme;

    stage.platforms.forEach((plat) => {
      const px = plat.x - cameraX;
      if (px + plat.w < -60 || px > viewW + 60) return;

      ctx.save();
      if (theme === 'night' && envImages.s1_tiles) {
        const tiles = envImages.s1_tiles;
        ctx.fillStyle = '#0f0b22';
        ctx.fillRect(px, plat.y, plat.w, plat.h);
        const ts = 16;
        for (let x = px; x < px + plat.w; x += ts) {
          const isL = x === px;
          const isR = x + ts >= px + plat.w;
          const cw = Math.min(ts, px + plat.w - x);
          const srcX = isL ? 32 : isR ? 80 : 48;
          const topH = Math.min(32, plat.h);
          ctx.drawImage(tiles, srcX, 32, 16, topH, x, plat.y, cw, topH);
          for (let y = plat.y + topH; y < plat.y + plat.h; y += ts) {
            ctx.drawImage(tiles, srcX, 48, 16, 16, x, y, cw, Math.min(ts, plat.y + plat.h - y));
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
        // Subtle moss highlight line
        ctx.fillStyle = '#4ade80';
        ctx.globalAlpha = 0.28;
        ctx.fillRect(px, plat.y, plat.w, 2);
        ctx.globalAlpha = 1;
      } else if (theme === 'castle' && envImages.s3_tiles) {
        const tiles = envImages.s3_tiles;
        ctx.fillStyle = '#0c1c20';
        ctx.fillRect(px, plat.y, plat.w, plat.h);
        // Slice clean gold-topped gothic stone ledge (exact bbox x=64..112, y=91..112)
        const sw = 48;
        for (let x = px; x < px + plat.w; x += sw) {
          const cw = Math.min(sw, px + plat.w - x);
          ctx.drawImage(tiles, 64, 91, cw, 21, x, plat.y, cw, Math.min(21, plat.h));
        }
        ctx.fillStyle = 'rgba(192, 132, 252, 0.22)';
        ctx.fillRect(px, plat.y, plat.w, 2);
      } else if (theme === 'lava' && envImages.s4_tiles) {
        const tiles = envImages.s4_tiles;
        ctx.fillStyle = '#1b0d1e';
        ctx.fillRect(px, plat.y, plat.w, plat.h);
        // Use clean caverns violet-stone ledge strip (x=128..352, y=144..168 -> top rim!)
        const stripW = 96;
        for (let x = px; x < px + plat.w; x += stripW) {
          const cw = Math.min(stripW, px + plat.w - x);
          ctx.drawImage(tiles, 144, 144, cw, 24, x, plat.y, cw, Math.min(24, plat.h));
        }
        ctx.fillStyle = '#f97316';
        ctx.globalAlpha = 0.55;
        ctx.fillRect(px, plat.y, plat.w, 2);
        ctx.globalAlpha = 1;
      } else {
        const g = ctx.createLinearGradient(px, plat.y, px, plat.y + plat.h);
        g.addColorStop(0, '#312055');
        g.addColorStop(1, '#120a24');
        ctx.fillStyle = g;
        ctx.fillRect(px, plat.y, plat.w, plat.h);
        ctx.fillStyle = stage.accent || '#a855f7';
        ctx.fillRect(px, plat.y, plat.w, 3);
      }

      // Crisp edge trim
      ctx.fillStyle = 'rgba(0,0,0,0.42)';
      ctx.fillRect(px, plat.y + plat.h - 4, plat.w, 4);
      ctx.restore();
    });
  }

  drawCheckpoint(ctx, checkpoint, cameraX, viewW, frames) {
    if (!checkpoint) return;
    const x = checkpoint.x - cameraX;
    if (x < -80 || x > viewW + 80) return;
    const y = checkpoint.y;
    const lit = Boolean(checkpoint.activated);
    const pulse = 0.5 + 0.5 * Math.sin(frames / 10);

    ctx.save();
    // Pole & Shrine Lantern
    ctx.fillStyle = lit ? '#fbbf24' : '#475569';
    ctx.fillRect(x - 3, y - 62, 6, 62);
    ctx.fillRect(x - 14, y - 6, 28, 6);

    if (lit) {
      const grad = ctx.createRadialGradient(x, y - 54, 4, x, y - 54, 44 + pulse * 10);
      grad.addColorStop(0, 'rgba(255, 209, 59, 0.75)');
      grad.addColorStop(1, 'transparent');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(x, y - 54, 54, 0, Math.PI * 2);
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
    ctx.fillStyle = lit ? '#ffffff' : '#64748b';
    ctx.font = 'bold 10px Outfit, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(lit ? 'SAVED' : 'CHECKPOINT', x, y - 70);
    ctx.restore();
  }

  drawGate(ctx, xPos, groundY, unlocked, cameraX, viewW, frames) {
    const x = xPos - cameraX;
    if (x < -120 || x > viewW + 120) return;
    const pulse = 0.5 + 0.5 * Math.sin(frames / 8);

    ctx.save();
    // Torii / Portal arch
    ctx.fillStyle = unlocked ? '#2e1065' : '#1e1b2e';
    ctx.fillRect(x - 42, groundY - 126, 12, 126);
    ctx.fillRect(x + 30, groundY - 126, 12, 126);
    ctx.fillStyle = unlocked ? '#ffd13b' : '#475569';
    ctx.fillRect(x - 54, groundY - 134, 108, 12);
    ctx.fillRect(x - 46, groundY - 114, 92, 6);

    if (unlocked) {
      const portal = ctx.createRadialGradient(x, groundY - 58, 6, x, groundY - 58, 52 + pulse * 8);
      portal.addColorStop(0, 'rgba(255, 209, 59, 0.92)');
      portal.addColorStop(0.45, 'rgba(255, 59, 107, 0.65)');
      portal.addColorStop(1, 'rgba(168, 85, 247, 0)');
      ctx.fillStyle = portal;
      ctx.beginPath();
      ctx.ellipse(x, groundY - 58, 32, 56, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.fillStyle = unlocked ? '#ffd13b' : '#94a3b8';
    ctx.font = '800 11px Outfit, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(unlocked ? 'ENTER GATE ▶' : 'DEFEAT GUARDIAN', x, groundY - 144);
    ctx.restore();
  }

  drawCages(ctx, cages, cameraX, viewW, frames, player) {
    cages.forEach((cage) => {
      if (cage.rescued) return;
      const cx = cage.x - cameraX;
      if (cx + cage.w < -60 || cx > viewW + 60) return;

      const animeChar = CHARACTERS.find((ch) => ch.id === cage.charId);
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

      const archY = (x) => {
        const half = span / 2;
        const t = x <= midX ? (x - left) / half : (right - x) / half;
        const inv = 1 - t;
        return inv * inv * top + 2 * inv * t * (top - 3) + t * t * apex;
      };

      const traceArch = () => {
        ctx.moveTo(left, bottom);
        ctx.lineTo(left, top);
        ctx.quadraticCurveTo(left + span * 0.14, top - 3, midX, apex);
        ctx.quadraticCurveTo(right - span * 0.14, top - 3, right, top);
        ctx.lineTo(right, bottom);
      };

      ctx.save();
      // Stone alcove & dark interior
      ctx.beginPath();
      traceArch();
      ctx.closePath();
      ctx.fillStyle = '#070512';
      ctx.fill();

      ctx.save();
      ctx.clip();
      const aura = ctx.createRadialGradient(midX, bottom - 14, 2, midX, bottom - 14, HALF * 1.9);
      aura.addColorStop(0, accent);
      aura.addColorStop(1, 'transparent');
      ctx.globalAlpha = 0.28 + pulse * 0.22;
      ctx.fillStyle = aura;
      ctx.fillRect(left, apex, span, bottom - apex);
      ctx.globalAlpha = 1;

      if (animeChar) {
        const flipMap = atlases?.companions?.flipDefault || {};
        drawAtlasFrame(ctx, 'companions', `${animeChar.id}_walk`, 0, midX, bottom - 3, 46, false, {
          flipDefault: Boolean(flipMap[animeChar.id]),
          smooth: animeChar.id !== 'giyu',
        });
      }
      ctx.restore();

      // Iron bars
      const BAR_W = 3;
      const GAP = 11;
      for (let bx = midX - Math.floor((HALF - 5) / GAP) * GAP; bx <= right - 5; bx += GAP) {
        const bTop = archY(bx) + 2;
        ctx.fillStyle = '#94a3b8';
        ctx.fillRect(bx - BAR_W / 2, bTop, BAR_W, bottom - bTop);
      }
      ctx.fillStyle = '#475569';
      ctx.fillRect(left + 2, bottom - 42, span - 4, 4);
      ctx.fillRect(left + 2, bottom - 14, span - 4, 4);

      ctx.beginPath();
      traceArch();
      ctx.lineWidth = 3;
      ctx.strokeStyle = accent;
      ctx.stroke();

      // Keystone gem + lock icon
      ctx.fillStyle = '#ffd13b';
      ctx.font = '15px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('🔒', midX, bottom - 26);

      // Proximity slash prompt
      const dist = Math.hypot(player.x + player.width / 2 - (cage.x + cage.w / 2), player.y - cage.y);
      if (dist < 115) {
        const bounce = Math.sin(frames / 7) * 4;
        ctx.fillStyle = 'rgba(10, 8, 26, 0.9)';
        ctx.strokeStyle = accent;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.roundRect(midX - 58, apex - 34 + bounce, 116, 24, 999);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#ffffff';
        ctx.font = '800 10px Outfit, system-ui, sans-serif';
        ctx.fillText('⚔ SLASH TO FREE', midX, apex - 22 + bounce);
      }
      ctx.restore();
    });
  }
}
