import React from 'react';
import { getAtlasPreviewStyle } from '../game/atlasLoader';

// Soft distant bokeh embers (behind content only — zero blocks covering text)
const EMBERS = Array.from({ length: 18 }, (_, i) => {
  const palette = ['#ffd13b', '#ff8fab', '#e0b1cb', '#90e0ef', '#fff3c4'];
  return {
    color: palette[i % palette.length],
    size: `${3 + (i % 3) * 2}px`,
    left: `${((i * 17 + 5) % 92) + 4}%`,
    top: `${((i * 23 + 11) % 86) + 7}%`,
    dur: `${4.5 + (i % 4) * 1.3}s`,
    delay: `${(i % 6) * 0.65}s`,
  };
});

// Steady inward-facing standing poses (zero walking loops, zero layout jitter!)
const ALLY_WISHES = [
  {
    id: 'muichiro',
    name: 'Muichiro',
    kanji: '霞',
    color: '#8ecae6',
    group: 'muichiro_walk',
    frameIdx: 9,
    faceRight: true,
    wish: '“The mist cleared just for today. Happy birthday, Akari.”',
  },
  {
    id: 'chuuya',
    name: 'Chuuya',
    kanji: '重',
    color: '#fb8500',
    group: 'chuuya_walk',
    frameIdx: 10,
    faceRight: true,
    wish: '“Gravity bends for you tonight. Cheers, birthday girl.”',
  },
  {
    id: 'yuta',
    name: 'Yuta',
    kanji: '呪',
    color: '#e0b1cb',
    group: 'yuta_walk',
    frameIdx: 8,
    faceRight: false,
    wish: '“Rika and I will keep you safe. Always.”',
  },
  {
    id: 'giyu',
    name: 'Giyu',
    kanji: '水',
    color: '#38bdf8',
    group: 'giyu_idle',
    frameIdx: 0,
    faceRight: false,
    wish: '“Still water, clear sky. You earned this day.”',
  },
];

function getFacingTransform(style, wantFaceRight, defaultFacesRight) {
  if (!style) return undefined;
  const shouldMirror = defaultFacesRight ? !wantFaceRight : wantFaceRight;
  return {
    ...style,
    transform: shouldMirror ? 'scaleX(-1)' : 'none',
  };
}

export function VictoryScreen({ score, alliesCount, isMuted, onToggleAudio, onPlayAgain, onTitle }) {
  // Single rock-steady heroic victory frame anchored cleanly at Akari's boots (ax = 0.591)
  const akariRaw = getAtlasPreviewStyle('akari', 'victory', 0, 146);
  const akariStyle = akariRaw
    ? { ...akariRaw, position: 'absolute', bottom: 0, left: '50%', transform: 'translateX(-59%)' }
    : null;

  // Determine which allies naturally face right after atlasLoader's flipDefault is applied
  const renderAlly = (ally, heightPx) => {
    const raw = getAtlasPreviewStyle('companions', ally.group, ally.frameIdx, heightPx);
    if (!raw) return <span className="vc-ally-fallback">{ally.kanji}</span>;
    // atlasLoader already flipped muichiro/chuuya to face right; yuta/giyu already face right natively.
    const oriented = getFacingTransform(raw, ally.faceRight, true);
    return (
      <div
        className="vc-ally-sprite"
        style={{
          ...oriented,
          position: 'absolute',
          bottom: 0,
          left: '50%',
          transform: `translateX(-50%)${oriented.transform === 'scaleX(-1)' ? ' scaleX(-1)' : ''}`,
        }}
      />
    );
  };

  return (
    <div className="victory-shell">
      <div className="vc-sky-glow" aria-hidden="true" />
      <div className="vc-embers" aria-hidden="true">
        {EMBERS.map((e, i) => (
          <span
            key={i}
            className="vc-ember"
            style={{
              '--ec': e.color,
              '--es': e.size,
              '--ed': e.dur,
              '--edel': e.delay,
              left: e.left,
              top: e.top,
            }}
          />
        ))}
      </div>

      {/* Subtle Japanese calligraphy accent along far left edge */}
      <span className="ts-vert vc-vert" aria-hidden="true">
        {'誕生日おめでとう'.split('').map((ch, i) => (
          <span key={i} className="ts-vert-ch">
            {ch}
          </span>
        ))}
      </span>

      {/* Minimal Finale Header */}
      <header className="vc-header">
        <div className="vc-header-left">
          <h1 className="vc-title">Happy Birthday, Akari</h1>
          <span className="vc-subtitle">MISSION COMPLETE &bull; FIN</span>
        </div>
        <div className="vc-header-right">
          <span className="vc-score">{score.toLocaleString()} PTS</span>
          <button
            className="hud-icon-btn vc-mute-btn"
            onClick={onToggleAudio}
            aria-label={isMuted ? 'Unmute' : 'Mute'}
          >
            {isMuted ? '🔇' : '♪'}
          </button>
        </div>
      </header>

      {/* Main Split Ending Tribute (fixed-slot portrait left, quiet letter right) */}
      <main className="vc-content">
        <section className="vc-portrait-col">
          <div className="vc-portrait-stage">
            <div className="vc-halo" aria-hidden="true" />
            <div className="vc-lineup">
              {ALLY_WISHES.slice(0, 2).map((ally) => (
                <div key={ally.id} className="vc-ally-slot" style={{ '--ally': ally.color }}>
                  {renderAlly(ally, 62)}
                </div>
              ))}

              <div className="vc-hero-slot">
                <div className="vc-hero-glow" aria-hidden="true" />
                {akariStyle ? (
                  <div className="vc-hero-sprite" style={akariStyle} />
                ) : (
                  <span className="car-kanji-fallback">刀</span>
                )}
              </div>

              {ALLY_WISHES.slice(2, 4).map((ally) => (
                <div key={ally.id} className="vc-ally-slot" style={{ '--ally': ally.color }}>
                  {renderAlly(ally, 62)}
                </div>
              ))}
            </div>
            <div className="vc-floor-line" aria-hidden="true" />
          </div>

          <p className="vc-summary">
            {alliesCount} Allies Rescued &nbsp;&middot;&nbsp; 4 Stages Cleared
          </p>

          <div className="vc-actions">
            <button className="vc-btn-primary" onClick={onPlayAgain}>
              Play Again
            </button>
            <button className="vc-btn-secondary" onClick={onTitle}>
              Title Menu
            </button>
          </div>
        </section>

        <section className="vc-letter-col">
          <article className="vc-letter">
            <div className="vc-letter-kicker">A note from Trinno</div>
            <p className="vc-letter-p">
              Hey Akari &mdash; you really crushed it out there. Every shadow, every boss, every locked
              cage &mdash; you faced them all head-on, and honestly, I wouldn&rsquo;t expect anything less from you.
            </p>
            <p className="vc-letter-p">
              I built this entire game from scratch just for you &mdash; every sprite, every level, every line
              of code. It was <em>absolutely worth it</em> if it made you smile even once.
            </p>
            <p className="vc-letter-p vc-letter-close">
              Happy Birthday, Akari. Wishing you the brightest, happiest year ahead.
            </p>
            <div className="vc-sign">&mdash; Trinno</div>
          </article>

          <div className="vc-divider" aria-hidden="true" />

          <ul className="vc-wishes">
            {ALLY_WISHES.map((ally) => (
              <li key={ally.id} className="vc-wish" style={{ '--ally': ally.color }}>
                <span className="vc-wish-glyph">{ally.kanji}</span>
                <div className="vc-wish-body">
                  <span className="vc-wish-name">{ally.name}</span>
                  <span className="vc-wish-quote">{ally.wish}</span>
                </div>
              </li>
            ))}
          </ul>
        </section>
      </main>
    </div>
  );
}
