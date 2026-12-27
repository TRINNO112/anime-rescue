// Modular 2D Particle, Floating Text, FX Sprite, and Screen Shake Engine
import { drawAtlasCentered } from './atlasLoader';

const MAX_PARTICLES = 240;

export class ParticleEngine {
  constructor() {
    this.particles = [];
    this.texts = [];
    this.fxAnims = [];
    this.screenShakeTime = 0;
    this.screenShakeIntensity = 0;
  }

  triggerShake(durationFrames = 12, intensity = 6) {
    this.screenShakeTime = Math.max(this.screenShakeTime, durationFrames);
    this.screenShakeIntensity = Math.max(this.screenShakeIntensity, intensity);
  }

  getShakeOffset() {
    if (this.screenShakeTime <= 0) return { x: 0, y: 0 };
    this.screenShakeTime--;
    return {
      x: (Math.random() - 0.5) * this.screenShakeIntensity,
      y: (Math.random() - 0.5) * this.screenShakeIntensity,
    };
  }

  _push(p) {
    if (this.particles.length >= MAX_PARTICLES) {
      this.particles.shift();
    }
    this.particles.push(p);
  }

  addFxAnim(group, x, y, size = 64, totalFrames = 24, smooth = false, rotation = 0) {
    this.fxAnims.push({ group, x, y, size, age: 0, maxAge: totalFrames, smooth, rotation });
  }

  addFloatingText(x, y, text, color = '#ffd13b', size = 14) {
    this.texts.push({ x, y, text, color, size, age: 0, maxAge: 46 });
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
      });
    }
  }

  addRescueEnergyBurst(x, y, charColor) {
    for (let i = 0; i < 32; i++) {
      const angle = (i / 32) * Math.PI * 2;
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
      });
    }
  }

  addStarBurst(x, y, color, count = 20) {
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
        rotation: Math.random() * 360,
        rotSpeed: (Math.random() - 0.5) * 10,
        gravity: 0.06,
      });
    }
  }

  addConfettiBurst(x, y, count = 56) {
    const colors = ['#ffd13b', '#ff3b6b', '#8c52ff', '#00e5ff', '#ff6f9c', '#4ade80'];
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = Math.random() * 7 + 2.5;
      this._push({
        x, y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 5,
        color: colors[i % colors.length],
        size: Math.random() * 5 + 3,
        life: 70 + Math.random() * 36,
        maxLife: 106,
        shape: 'confetti',
        rotation: Math.random() * 360,
        rotSpeed: (Math.random() - 0.5) * 12,
        gravity: 0.12,
      });
    }
  }

  update() {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.x += p.vx;
      p.y += p.vy;
      if (p.gravity) {
        p.vy += p.gravity;
        p.vx *= 0.99;
      }
      if (p.rotation !== undefined) p.rotation += p.rotSpeed || 0;
      p.life--;
      if (p.life <= 0) this.particles.splice(i, 1);
    }

    for (let i = this.fxAnims.length - 1; i >= 0; i--) {
      const fx = this.fxAnims[i];
      fx.age++;
      if (fx.age >= fx.maxAge) this.fxAnims.splice(i, 1);
    }

    for (let i = this.texts.length - 1; i >= 0; i--) {
      const t = this.texts[i];
      t.y -= 1.05;
      t.age++;
      if (t.age >= t.maxAge) this.texts.splice(i, 1);
    }
  }

  draw(ctx, cameraX) {
    // 1. Particles
    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i];
      const alpha = Math.max(0, p.life / p.maxLife);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = p.color;
      const px = p.x - cameraX;
      const py = p.y;
      if (p.shape === 'confetti') {
        ctx.translate(px, py);
        ctx.rotate((p.rotation || 0) * Math.PI / 180);
        ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2);
      } else if (p.shape === 'circle' || p.shape === 'spark') {
        ctx.beginPath();
        ctx.arc(px, py, p.size, 0, Math.PI * 2);
        ctx.fill();
      } else if (p.shape === 'star') {
        ctx.translate(px, py);
        ctx.rotate((p.rotation || 0) * Math.PI / 180);
        ctx.beginPath();
        for (let s = 0; s < 10; s++) {
          const r = s % 2 === 0 ? p.size : p.size * 0.42;
          const a = (s * Math.PI) / 5 - Math.PI / 2;
          if (s === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
          else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
        }
        ctx.closePath();
        ctx.fill();
      } else {
        ctx.fillRect(px - p.size / 2, py - p.size / 2, p.size, p.size);
      }
      ctx.restore();
    }

    // 2. Atlas-backed FX animations
    for (let i = 0; i < this.fxAnims.length; i++) {
      const fx = this.fxAnims[i];
      const progress = fx.age / fx.maxAge;
      const frameIdx = Math.floor(progress * 8);
      drawAtlasCentered(ctx, 'fx', fx.group, frameIdx, fx.x - cameraX, fx.y, fx.size, fx.smooth, fx.rotation);
    }

    // 3. Floating score / combat popups
    for (let i = 0; i < this.texts.length; i++) {
      const t = this.texts[i];
      const alpha = Math.max(0, 1 - t.age / t.maxAge);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.font = `900 ${t.size}px Outfit, system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillStyle = '#07040f';
      ctx.fillText(t.text, t.x - cameraX + 1.5, t.y + 1.5);
      ctx.fillStyle = t.color;
      ctx.fillText(t.text, t.x - cameraX, t.y);
      ctx.restore();
    }
  }
}
