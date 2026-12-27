import React, { useEffect, useState } from 'react';
import { getAtlasPreviewStyle } from '../game/atlasLoader';

const CONFETTI = Array.from({ length: 24 }, (_, i) => {
  const colors = ['#ffd13b', '#ff3b6b', '#8c52ff', '#00e5ff', '#ff6f9c', '#ffb347', '#4ade80'];
  return {
    color: colors[i % colors.length],
    cw: `${5 + (i % 4) * 2}px`,
    ch: `${8 + (i % 4) * 2}px`,
    cf: `${3.6 + (i % 4) * 0.8}s`,
    cs: `${1.8 + (i % 3) * 0.6}s`,
    cd: `${(i % 7) * 0.55}s`,
    cx: `${(i % 2 === 0 ? 1 : -1) * (10 + (i % 4) * 9)}px`,
    left: `${((i * 15 + 4) % 94) + 3}%`,
  };
});

const ALLY_WISHES = [
  {
    id: 'muichiro',
    name: 'Muichiro',
    kanji: '霞',
    color: '#8ecae6',
    group: 'muichiro_walk',
    wish: '“The mist cleared just for today. Happy birthday, Akari.”',
  },
  {
    id: 'chuuya',
    name: 'Chuuya',
    kanji: '重',
    color: '#fb8500',
    group: 'chuuya_walk',
    wish: '“Gravity bends for you tonight. Cheers, birthday girl!”',
  },
  {
    id: 'yuta',
    name: 'Yuta',
    kanji: '呪',
    color: '#e0b1cb',
    group: 'yuta_walk',
    wish: '“Rika and I will keep you safe. Always. Happy birthday.”',
  },
  {
    id: 'giyu',
    name: 'Giyu',
    kanji: '水',
    color: '#219ebc',
    group: 'giyu_walk',
    wish: '“Still water, clear sky. You earned this day.”',
  },
];

export function VictoryScreen({ score, alliesCount, isMuted, onToggleAudio, onPlayAgain, onTitle }) {
  const [frame, setFrame] = useState(0);

  useEffect(() => {
    const id = setInterval(() => setFrame((f) => f + 1), 260);
    return () => clearInterval(id);
  }, []);

  // Akari's curated heroic victory pose (raised sword skyward, planted stance)
  const akariStyle = getAtlasPreviewStyle('akari', 'victory', frame, 162);

  return (
    <div className="victory-shell">
      <div className="start-aura" aria-hidden="true" />
      <div className="vc-confetti" aria-hidden="true">
        {CONFETTI.map((c, i) => (
          <div
            key={i}
            className="vc-confetti-piece"
            style={{
              '--cc': c.color,
              '--cw': c.cw,
              '--ch': c.ch,
              '--cf': c.cf,
              '--cs': c.cs,
              '--cd': c.cd,
              '--cx': c.cx,
              left: c.left,
            }}
          />
        ))}
      </div>

      {/* Matching left vertical Japanese calligraphy spine */}
      <span className="ts-vert vc-vert" aria-hidden="true">
        {'誕生日おめでとう'.split('').map((ch, i) => (
          <span key={i} className="ts-vert-ch">
            {ch}
          </span>
        ))}
      </span>

      {/* Matching Top Bar */}
      <header className="start-topbar vc-topbar">
        <div className="start-brand">
          <span className="ts-title-main">HAPPY BIRTHDAY</span>
          <span className="ts-title-sub">AKARI &bull; MISSION COMPLETE</span>
        </div>
        <div className="start-top-meta">
          <span className="best-pill">★ {score.toLocaleString()}</span>
          <button className="hud-icon-btn" onClick={onToggleAudio} aria-label={isMuted ? 'Unmute' : 'Mute'}>
            {isMuted ? '🔇' : '♪'}
          </button>
        </div>
      </header>

      {/* Main Split Ending Showcase matching StartCarousel aesthetic */}
      <main className="vc-layout">
        {/* Left/Top: Hero Victory Stage + Squad Lineup */}
        <section className="vc-hero-card">
          <div className="vc-stage-cast">
            {ALLY_WISHES.slice(0, 2).map((ally) => {
              const st = getAtlasPreviewStyle('companions', ally.group, frame, 66);
              return (
                <div key={ally.id} className="vc-cast-ally" style={{ '--ally': ally.color }}>
                  {st ? <div className="vc-cast-sprite" style={st} /> : <span>{ally.kanji}</span>}
                </div>
              );
            })}

            <div className="vc-cast-hero">
              <div className="vc-hero-pedestal" />
              {akariStyle ? (
                <div className="vc-hero-sprite" style={akariStyle} />
              ) : (
                <span className="car-kanji-fallback">刀</span>
              )}
              <span className="vc-hero-badge">VICTORY</span>
            </div>

            {ALLY_WISHES.slice(2, 4).map((ally) => {
              const st = getAtlasPreviewStyle('companions', ally.group, frame, 66);
              return (
                <div key={ally.id} className="vc-cast-ally" style={{ '--ally': ally.color }}>
                  {st ? <div className="vc-cast-sprite" style={st} /> : <span>{ally.kanji}</span>}
                </div>
              );
            })}
          </div>

          <div className="vc-hero-meta">
            <span className="vc-chip">0{alliesCount} ALLIES FREED</span>
            <span className="vc-chip gold">{score.toLocaleString()} PTS</span>
            <span className="vc-chip">4/4 STAGES</span>
          </div>

          <div className="vc-cta-row">
            <button className="ts-play" onClick={onPlayAgain}>
              <span className="ts-play-label">PLAY AGAIN</span>
              <span className="ts-play-icon">↺</span>
            </button>
            <button className="btn-ghost" onClick={onTitle}>
              TITLE MENU
            </button>
          </div>
        </section>

        {/* Right/Bottom: Trinno's Letter + Ally Wish Cards */}
        <section className="vc-story-col">
          <div className="vc-letter-card">
            <div className="vc-letter-head">
              <span className="vc-msg-from">A Message From TRINNO</span>
              <span className="vc-letter-seal">🎂</span>
            </div>
            <p className="vc-msg-text">
              Hey Akari — you really crushed it out there. Every shadow, every boss, every locked
              cage — you faced them all head-on, and honestly, I wouldn&rsquo;t expect anything less from you.
            </p>
            <p className="vc-msg-text">
              I built this entire game from scratch, just for you — every sprite, every level, every line
              of code. It was <strong>absolutely worth it</strong> if it made you smile even once.
            </p>
            <p className="vc-msg-text">
              <strong>Happy Birthday, Akari.</strong> Today belongs to you — wishing you the brightest, happiest year ahead! ✨
            </p>
            <span className="vc-msg-sign">— TRINNO</span>
          </div>

          <ul className="vc-wishes-grid">
            {ALLY_WISHES.map((ally) => (
              <li key={ally.id} className="vc-wish-card" style={{ '--ally': ally.color }}>
                <span className="vc-wish-kanji">{ally.kanji}</span>
                <div className="vc-wish-copy">
                  <span className="vc-wish-name">{ally.name}</span>
                  <span className="vc-wish-text">{ally.wish}</span>
                </div>
              </li>
            ))}
          </ul>
        </section>
      </main>
    </div>
  );
}
