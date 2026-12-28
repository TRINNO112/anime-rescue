// Modular 2D Particle, Floating Text, FX Sprite, and Screen Shake Engine (Zero-churn mobile friendly!)
import { drawAtlasCentered } from './atlasLoader';

const MAX_PARTICLES = 180;
const CONFETTI_COLORS = ['#ffd13b', '#ff3b6b', '#8c52ff', '#00e5ff', '#ff6f9c', '#4ade80'];

export class ParticleEngine {
  constructor() {
    this.particles = [];
    this.texts = [];
    this.fxAnims = [];
    this.screenShakeTime = 0;
    this.screenShakeIntensity = 0;
    this.shakeX = 0;
    this.shakeY = 0;
  }

  triggerShake(durationFrames = 12, intensity = 6) {
    this.screenShakeTime = Math.max(this.screenShakeTime, durationFrames);
    this.screenShakeIntensity = Math.max(this.screenShakeIntensity, intensity);
  }

  /** Advance shake strictly inside fixed 60Hz updateTick() (never inside render!). */
  updateShake() {
    if (this.screenShakeTime <= 0) {
      this.shakeX = 0;
      this.shakeY = 0;
      return;
    }
    this.screenShakeTime--;
    this.shakeX = Math.round((Math.random() - 0.5) * this.screenShakeIntensity);
    this.shakeY = Math.round((Math.random() - 0.5) * this.screenShakeIntensity);
  }

  _push(p) {
    if (this.particles.length >= MAX_PARTICLES) {
      // O(1) drop oldest via overwrite instead of O(n) shift()
      this.particles[0] = this.particles[this.particles.length - 1];
      this.particles.pop();
    }
    this.particles.push(p);
  }

  addFxAnim(group, x, y, size = 64, totalFrames = 24, smooth = false, rotation = 0) {
    this.fxAnims.push({ group, x, y, size, age: 0, maxAge: totalFrames, smooth, rotation });
  }

  addFloatingText(x, y, text, color = '#ffd13b', size = 14) {
    this.texts.push({ x, y, text, color, size, age: 0, maxAge: 52, font: `900 ${size}px Outfit, system-ui, sans-serif` });
  }

  addExplosion(x, y, color, count = 12, speedScale = 1.0) {
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = (Math.random() * 4 + 1.8) * speedScale;
      this._push({
        x, y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 0.8,
        color,
        size: Math.random() * 4 + 2,
        life: 24 + Math.random() * 18,
        maxLife: 42,
        shape: Math.random() > 0.5 ? 'circle' : 'square',
        rotation: 0,
        rotSpeed: 0,
        gravity: 0,
      });
    }
  }

  addDust(x, y, count = 5) {
    for (let i = 0; i < count; i++) {
      this._push({
        x, y,
        vx: (Math.random() - 0.5) * 2.2,
        vy: -Math.random() * 1.4 - 0.4,
        color: 'rgba(255, 255, 255, 0.45)',
        size: Math.random() * 3 + 2,
        life: 14 + Math.random() * 10,
        maxLife: 24,
        shape: 'circle',
        rotation: 0,
        rotSpeed: 0,
        gravity: 0,
      });
    }
  }

  addRescueEnergyBurst(x, y, charColor) {
    for (let i = 0; i < 28; i++) {
      const angle = (i / 28) * Math.PI * 2;
      const speed = Math.random() * 5.5 + 2.8;
      this._push({
        x, y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        color: i % 2 === 0 ? charColor : '#ffffff',
        size: Math.random() * 5 + 3,
        life: 36 + Math.random() * 16,
        maxLife: 52,
        shape: 'spark',
        rotation: 0,
        rotSpeed: 0,
        gravity: 0,
      });
    }
  }

  addStarBurst(x, y, color, count = 18) {
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = Math.random() * 4.5 + 2;
      this._push({
        x, y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 1.5,
        color,
        size: Math.random() * 6 + 3.5,
        life: 44 + Math.random() * 16,
        maxLife: 60,
        shape: 'star',
        rotation: Math.random() * 6.28,
        rotSpeed: (Math.random() - 0.5) * 0.17,
        gravity: 0.06,
      });
    }
  }

  addConfettiBurst(x, y, count = 48) {
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = Math.random() * 7 + 2.5;
      this._push({
        x, y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 5,
        color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
        size: Math.random() * 5 + 3,
        life: 70 + Math.random() * 36,
        maxLife: 106,
        shape: 'confetti',
        rotation: Math.random() * 6.28,
        rotSpeed: (Math.random() - 0.5) * 0.21,
        gravity: 0.12,
      });
    }
  }

  update() {
    this.updateShake();

    // O(1) swap-and-pop removal for particles
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.x += p.vx;
      p.y += p.vy;
      if (p.gravity) {
        p.vy += p.gravity;
        p.vx *= 0.99;
      }
      if (p.rotSpeed) p.rotation += p.rotSpeed;
      p.life--;
      if (p.life <= 0) {
        const last = this.particles.length - 1;
        this.particles[i] = this.particles[last];
        this.particles.pop();
      }
    }

    for (let i = this.fxAnims.length - 1; i >= 0; i--) {
      const fx = this.fxAnims[i];
      fx.age++;
      if (fx.age >= fx.maxAge) {
        const last = this.fxAnims.length - 1;
        this.fxAnims[i] = this.fxAnims[last];
        this.fxAnims.pop();
      }
    }

    for (let i = this.texts.length - 1; i >= 0; i--) {
      const t = this.texts[i];
      t.y -= 0.9;
      t.age++;
      if (t.age >= t.maxAge) {
        const last = this.texts.length - 1;
        this.texts[i] = this.texts[last];
        this.texts.pop();
      }
    }
  }

  draw(ctx, cameraX) {
    // 1. Particles without save/restore per particle for fast mobile Canvas batching
    const pLen = this.particles.length;
    if (pLen > 0) {
      let lastColor = '';
      for (let i = 0; i < pLen; i++) {
        const p = this.particles[i];
        ctx.globalAlpha = p.life > 0 ? p.life / p.maxLife : 0;
        if (p.color !== lastColor) {
          ctx.fillStyle = p.color;
          lastColor = p.color;
        }
        const px = p.x - cameraX;
        const py = p.y;
        if (p.shape === 'confetti') {
          ctx.save();
          ctx.translate(px, py);
          ctx.rotate(p.rotation);
          ctx.fillRect(-p.size * 0.5, -p.size * 0.25, p.size, p.size * 0.5);
          ctx.restore();
        } else if (p.shape === 'circle' || p.shape === 'spark') {
          ctx.beginPath();
          ctx.arc(px, py, p.size, 0, Math.PI * 2);
          ctx.fill();
        } else if (p.shape === 'star') {
          ctx.save();
          ctx.translate(px, py);
          ctx.rotate(p.rotation);
          ctx.beginPath();
          for (let s = 0; s < 10; s++) {
            const r = s % 2 === 0 ? p.size : p.size * 0.42;
            const a = s * 0.6283185 - 1.5707963;
            if (s === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
            else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
          }
          ctx.closePath();
          ctx.fill();
          ctx.restore();
        } else {
          ctx.fillRect(px - p.size * 0.5, py - p.size * 0.5, p.size, p.size);
        }
      }
      ctx.globalAlpha = 1;
    }

    // 2. Atlas-backed FX animations (7 non-empty enemy_death frames safe)
    for (let i = 0; i < this.fxAnims.length; i++) {
      const fx = this.fxAnims[i];
      const frameIdx = Math.floor((fx.age / fx.maxAge) * 7);
      const isField = fx.group === 'energy_field';
      if (isField) {
        ctx.globalAlpha = Math.max(0.08, (1 - fx.age / fx.maxAge) * 0.62);
      }
      drawAtlasCentered(ctx, 'fx', fx.group, frameIdx, fx.x - cameraX, fx.y, fx.size, fx.smooth || isField, fx.rotation);
      if (isField) ctx.globalAlpha = 1;
    }

    // 3. Crisp dark-outlined floating combat popups (high contrast over Stage 4 lava!)
    if (this.texts.length > 0) {
      ctx.textAlign = 'center';
      ctx.lineJoin = 'round';
      ctx.lineWidth = 3.2;
      ctx.strokeStyle = 'rgba(7, 4, 15, 0.92)';
      for (let i = 0; i < this.texts.length; i++) {
        const t = this.texts[i];
        ctx.globalAlpha = Math.max(0, 1 - t.age / t.maxAge);
        ctx.font = t.font;
        const tx = Math.round(t.x - cameraX);
        const ty = Math.round(t.y);
        ctx.strokeText(t.text, tx, ty);
        ctx.fillStyle = t.color;
        ctx.fillText(t.text, tx, ty);
      }
      ctx.globalAlpha = 1;
    }
  }
}
