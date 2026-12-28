// Web Audio API synthesizer + lazy-loaded Victory MP3 track
export class SoundSynth {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.bgmPlaying = false;
    this._bgmStage = 0;
    this._shouldPlayVictory = false;
    this.synthBgmInterval = null;
    this.birthdayInterval = null;
    this.victoryAudio = null;
    this.giyuSlashAudio = null;
    this._noiseBufferShort = null;
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.muted) {
      if (this.victoryAudio) this.victoryAudio.pause();
      if (this.giyuSlashAudio) this.giyuSlashAudio.pause();
      this.stopBirthdayTheme();
    } else if (this._shouldPlayVictory) {
      if (this.victoryAudio) {
        this.victoryAudio.play().catch(() => this.playBirthdayTheme());
      } else {
        this.playVictoryTrack();
      }
    }
    return this.muted;
  }

  init() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) this.ctx = new AudioCtx();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    if (this.ctx && !this._noiseBufferShort) {
      const bufferSize = Math.floor(this.ctx.sampleRate * 0.22);
      const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) data[i] = Math.random() * 2 - 1;
      this._noiseBufferShort = buffer;
    }
  }

  getNoiseBuffer() {
    if (!this.ctx) return null;
    if (!this._noiseBufferShort) this.init();
    return this._noiseBufferShort;
  }

  playSfx(type) {
    if (this.muted) return;
    try {
      this.init();
      if (!this.ctx) return;
      const now = this.ctx.currentTime;

      if (type === 'jump') {
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(220, now);
        osc.frequency.exponentialRampToValueAtTime(780, now + 0.14);
        gain.gain.setValueAtTime(0.24, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
        osc.connect(gain).connect(this.ctx.destination);
        osc.start(now);
        osc.stop(now + 0.15);
      } else if (type === 'sword' || type === 'attack') {
        const nBuffer = this.getNoiseBuffer();
        if (nBuffer) {
          const noise = this.ctx.createBufferSource();
          noise.buffer = nBuffer;
          const filter = this.ctx.createBiquadFilter();
          filter.type = 'highpass';
          filter.frequency.setValueAtTime(1600, now);
          filter.frequency.exponentialRampToValueAtTime(7200, now + 0.12);
          const ng = this.ctx.createGain();
          ng.gain.setValueAtTime(0.22, now);
          ng.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
          noise.connect(filter).connect(ng).connect(this.ctx.destination);
          noise.start(now);
          noise.stop(now + 0.14);
        }
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(680, now);
        osc.frequency.exponentialRampToValueAtTime(160, now + 0.12);
        g.gain.setValueAtTime(0.11, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
        osc.connect(g).connect(this.ctx.destination);
        osc.start(now);
        osc.stop(now + 0.13);
      } else if (type === 'special') {
        const freqs = [330, 494, 659, 988];
        for (let i = 0; i < freqs.length; i++) {
          const f = freqs[i];
          const osc = this.ctx.createOscillator();
          const g = this.ctx.createGain();
          osc.type = 'sawtooth';
          const filt = this.ctx.createBiquadFilter();
          filt.type = 'lowpass';
          filt.frequency.setValueAtTime(2400, now + i * 0.04);
          osc.frequency.setValueAtTime(f, now + i * 0.04);
          osc.frequency.exponentialRampToValueAtTime(f * 1.35, now + i * 0.04 + 0.22);
          g.gain.setValueAtTime(0.09, now + i * 0.04);
          g.gain.exponentialRampToValueAtTime(0.001, now + i * 0.04 + 0.24);
          osc.connect(filt).connect(g).connect(this.ctx.destination);
          osc.start(now + i * 0.04);
          osc.stop(now + i * 0.04 + 0.25);
        }
      } else if (type === 'gem') {
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(880, now);
        osc.frequency.setValueAtTime(1318.5, now + 0.055);
        g.gain.setValueAtTime(0.14, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
        osc.connect(g).connect(this.ctx.destination);
        osc.start(now);
        osc.stop(now + 0.19);
      } else if (type === 'potion') {
        [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
          this.playSynthNote(f, 0.22, 'sine', 0.12, 2200, now + i * 0.06);
        });
      } else if (type === 'checkpoint') {
        [440, 554.37, 659.25, 880].forEach((f, i) => {
          this.playSynthNote(f, 0.35, 'triangle', 0.12, 1800, now + i * 0.08);
        });
      } else if (type === 'hit') {
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = 'square';
        osc.frequency.setValueAtTime(180, now);
        osc.frequency.exponentialRampToValueAtTime(35, now + 0.18);
        gain.gain.setValueAtTime(0.26, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.19);
        osc.connect(gain).connect(this.ctx.destination);
        osc.start(now);
        osc.stop(now + 0.2);
      } else if (type === 'bossHit') {
        const nBuffer = this.getNoiseBuffer();
        if (nBuffer) {
          const noise = this.ctx.createBufferSource();
          noise.buffer = nBuffer;
          const filter = this.ctx.createBiquadFilter();
          filter.type = 'lowpass';
          filter.frequency.setValueAtTime(420, now);
          const ng = this.ctx.createGain();
          ng.gain.setValueAtTime(0.38, now);
          ng.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
          noise.connect(filter).connect(ng).connect(this.ctx.destination);
          noise.start(now);
          noise.stop(now + 0.22);
        }
        const osc = this.ctx.createOscillator();
        const og = this.ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(140, now);
        osc.frequency.linearRampToValueAtTime(36, now + 0.24);
        og.gain.setValueAtTime(0.24, now);
        og.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
        osc.connect(og).connect(this.ctx.destination);
        osc.start(now);
        osc.stop(now + 0.25);
      } else if (type === 'unlock' || type === 'stageClear') {
        this.playRescueFanfare();
      }
    } catch {
      // Ignore audio errors on restricted mobile browsers
    }
  }

  playGiyuSlash() {
    if (this.muted) return;
    try {
      const baseUrl = import.meta.env.BASE_URL || './';
      const src = (baseUrl.endsWith('/') ? baseUrl : baseUrl + '/') + 'game/giyu_slash.mp3';
      if (!this.giyuSlashAudio) {
        this.giyuSlashAudio = new Audio(src);
        this.giyuSlashAudio.volume = 0.7;
      }
      this.giyuSlashAudio.currentTime = 0;
      this.giyuSlashAudio.play().catch(() => {});
    } catch {
      // Already played base special SFX in gameEngine
    }
  }

  playRescueFanfare() {
    if (this.muted) return;
    try {
      this.init();
      if (!this.ctx) return;
      const now = this.ctx.currentTime;
      const arpeggio = [523.25, 659.25, 783.99, 1046.5, 1318.5];
      arpeggio.forEach((freq, i) => {
        this.playSynthNote(freq, 0.38, 'triangle', 0.14, 2400, now + i * 0.085);
      });
    } catch {
      // ignore
    }
  }

  playSynthNote(freq, dur, type = 'sine', vol = 0.05, filterFreq = 1200, startTime = null) {
    if (this.muted || !this.ctx) return;
    const now = startTime !== null ? startTime : this.ctx.currentTime;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(filterFreq, now);
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(vol, now + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    osc.connect(gain).connect(filter).connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + dur + 0.02);
  }

  startBgm(stageIndex = 0) {
    this._shouldPlayVictory = false;
    this.stopBirthdayTheme();
    if (this.victoryAudio) {
      this.victoryAudio.pause();
      this.victoryAudio.currentTime = 0;
    }
    if (this.muted) return;
    this.init();
    if (this.bgmPlaying && this._bgmStage === stageIndex) return;
    this.stopSynthBgm();
    this._bgmStage = stageIndex;
    this.startSynthBgmLoop(stageIndex);
  }

  stopSynthBgm() {
    if (this.synthBgmInterval) {
      clearInterval(this.synthBgmInterval);
      this.synthBgmInterval = null;
    }
    this.bgmPlaying = false;
  }

  stopBirthdayTheme() {
    if (this.birthdayInterval) {
      clearInterval(this.birthdayInterval);
      this.birthdayInterval = null;
    }
  }

  stopBgm() {
    this._shouldPlayVictory = false;
    this.stopSynthBgm();
    this.stopBirthdayTheme();
    if (this.victoryAudio) {
      this.victoryAudio.pause();
      this.victoryAudio.currentTime = 0;
    }
    if (this.giyuSlashAudio) this.giyuSlashAudio.pause();
  }

  startSynthBgmLoop(stageIndex = 0) {
    if (this.synthBgmInterval) return;
    this.bgmPlaying = true;

    const melodies = [
      [329.63, 392.0, 440.0, 523.25, 440.0, 392.0, 329.63, 293.66],
      [293.66, 349.23, 392.0, 440.0, 392.0, 329.63, 261.63, 293.66],
      [261.63, 311.13, 392.0, 466.16, 392.0, 349.23, 311.13, 261.63],
      [220.0, 261.63, 329.63, 392.0, 440.0, 329.63, 293.66, 246.94],
    ];
    const chords = [
      [130.81, 196.0, 261.63],
      [110.0, 164.81, 220.0],
      [87.31, 130.81, 174.61],
      [98.0, 146.83, 196.0],
    ];
    const melody = melodies[stageIndex % melodies.length];

    let step = 0;
    const tempo = stageIndex === 3 ? 420 : stageIndex === 2 ? 480 : 560;
    const tick = () => {
      if (this.muted || !this.bgmPlaying || document.hidden) return;
      try {
        this.playSynthNote(melody[step % melody.length], 0.65, 'sine', 0.035, 1400);
        if (step % 4 === 0) {
          const ch = chords[Math.floor(step / 4) % chords.length];
          for (let i = 0; i < ch.length; i++) {
            this.playSynthNote(ch[i], 1.8, 'triangle', 0.018, 560);
          }
        }
        step++;
      } catch {
        // ignore
      }
    };
    tick();
    this.synthBgmInterval = setInterval(tick, tempo);
  }

  playVictoryTrack() {
    this.stopSynthBgm();
    this.stopBirthdayTheme();
    this._shouldPlayVictory = true;
    if (this.muted) return;
    const baseUrl = import.meta.env.BASE_URL || './';
    const src = (baseUrl.endsWith('/') ? baseUrl : baseUrl + '/') + 'Twelve_Candles_Burning.mp3';
    if (!this.victoryAudio) {
      const audio = new Audio();
      audio.preload = 'auto';
      audio.loop = true;
      audio.volume = 0.72;
      audio.src = src;
      this.victoryAudio = audio;
    }
    this.victoryAudio.currentTime = 0;
    this.victoryAudio.play().catch(() => {
      this.playBirthdayTheme();
    });
  }

  playBirthdayTheme() {
    try {
      this.init();
      if (!this.ctx || !this._shouldPlayVictory) return;
      this.stopBirthdayTheme();
      const melody = [
        [261.63, 0.35], [261.63, 0.2], [293.66, 0.5], [261.63, 0.5], [349.23, 0.5], [329.63, 0.9],
        [261.63, 0.35], [261.63, 0.2], [293.66, 0.5], [261.63, 0.5], [392.0, 0.5], [349.23, 0.9],
        [261.63, 0.35], [261.63, 0.2], [523.25, 0.5], [440.0, 0.5], [349.23, 0.5], [329.63, 0.5], [293.66, 0.9],
        [466.16, 0.35], [466.16, 0.2], [440.0, 0.5], [349.23, 0.5], [392.0, 0.5], [349.23, 1.1],
      ];
      const playMelody = () => {
        if (this.muted || !this.ctx || !this._shouldPlayVictory || document.hidden) return;
        const now = this.ctx.currentTime;
        let elapsed = 0;
        for (let i = 0; i < melody.length; i++) {
          const note = melody[i][0];
          const dur = melody[i][1];
          this.playSynthNote(note, dur, 'triangle', 0.16, 2000, now + elapsed);
          this.playSynthNote(note * 0.5, dur, 'sine', 0.11, 1000, now + elapsed);
          elapsed += dur + 0.06;
        }
      };
      playMelody();
      this.birthdayInterval = setInterval(playMelody, 8800);
    } catch {
      // ignore
    }
  }
}

export const synth = new SoundSynth();
