import React, { useEffect, useRef, useState } from 'react';
import { CHARACTERS, STAGES } from '../game/levelsConfig';
import { getAtlasPreviewStyle } from '../game/atlasLoader';

export function StartCarousel({
  selectedStage,
  onSelectStage,
  saveData,
  isMuted,
  isFullscreen,
  onToggleAudio,
  onToggleFullscreen,
  onPlay,
  onOpenVictory,
}) {
  const [activeIdx, setActiveIdx] = useState(0);
  const [animFrame, setAnimFrame] = useState(0);
  const [showAttack, setShowAttack] = useState(false);
  const brandTapRef = useRef({ count: 0, lastAt: 0 });

  // Subtle sprite idle/attack animation tick (paused while tab is hidden)
  useEffect(() => {
    const id = setInterval(() => {
      if (!document.hidden) setAnimFrame((f) => f + 1);
    }, 130);
    return () => clearInterval(id);
  }, []);

  const current = CHARACTERS[activeIdx] || CHARACTERS[0];
  const group = showAttack ? current.attackGroup : current.previewGroup;
  const rawStyle = getAtlasPreviewStyle(current.atlasKey, group, animFrame, 118, 152);
  const spriteStyle = rawStyle
    ? {
        ...rawStyle,
        position: 'absolute',
        bottom: '10px',
        left: '50%',
        transform: `translateX(-50%)${rawStyle.transform === 'scaleX(-1)' ? ' scaleX(-1)' : ''}`,
      }
    : null;

  const step = (delta) => {
    setShowAttack(false);
    setActiveIdx((i) => (i + delta + CHARACTERS.length) % CHARACTERS.length);
  };

  const handleBrandTap = () => {
    if (!onOpenVictory) return;
    const now = Date.now();
    const ref = brandTapRef.current;
    ref.count = now - ref.lastAt < 900 ? ref.count + 1 : 1;
    ref.lastAt = now;
    if (ref.count >= 3) {
      ref.count = 0;
      onOpenVictory();
    }
  };

  return (
    <div className="start-shell">
      <div className="start-aura" aria-hidden="true" />
      <span className="ts-vert" aria-hidden="true">
        {'アカリの誕生日レスキュー'.split('').map((ch, i) => (
          <span key={i} className="ts-vert-ch" style={{ '--vi': i }}>
            {ch}
          </span>
        ))}
      </span>

      {/* Top Bar inside safe area */}
      <header className="start-topbar">
        <div
          className="start-brand"
          onClick={handleBrandTap}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && handleBrandTap()}
        >
          <span className="ts-title-main">AKARI&rsquo;S</span>
          <span className="ts-title-sub">BIRTHDAY RESCUE MISSION</span>
        </div>

        <div className="start-top-meta">
          <span className="best-pill">BEST {saveData.bestScore.toLocaleString()}</span>
          <button
            className="hud-icon-btn"
            onClick={onToggleAudio}
            aria-label={isMuted ? 'Unmute' : 'Mute'}
          >
            {isMuted ? '🔇' : '♪'}
          </button>
          <button
            className="hud-icon-btn"
            onClick={onToggleFullscreen}
            aria-label={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
          >
            {isFullscreen ? '⤡' : '⤢'}
          </button>
        </div>
      </header>

      {/* Main Split Area: Featured Character Carousel + Stage Picker / CTA */}
      <main className="start-grid">
        <section className="carousel-panel" style={{ '--ally': current.color }}>
          <button className="car-arrow car-prev" onClick={() => step(-1)} aria-label="Previous character">
            ‹
          </button>

          <div
            className="car-stage"
            onClick={() => setShowAttack((s) => !s)}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && setShowAttack((s) => !s)}
            title="Tap to preview attack!"
          >
            <div className="car-pedestal" />
            {spriteStyle ? (
              <div className="car-sprite" style={spriteStyle} />
            ) : (
              <span className="car-kanji-fallback">{current.kanji}</span>
            )}
            <span className="car-tap-tag">{showAttack ? 'ATTACK' : 'TAP: SLASH'}</span>
          </div>

          <div className="car-info">
            <div className="car-head">
              <span className="car-glyph">{current.kanji}</span>
              <div>
                <div className="car-role">{current.role}</div>
                <div className="car-name">{current.name}</div>
              </div>
            </div>
            <div className="car-power">{current.power}</div>
            <p className="car-desc">{current.specialDesc}</p>

            <div className="car-stats">
              {Object.entries(current.stats).map(([k, val]) => (
                <div key={k} className="stat-row">
                  <span>{k}</span>
                  <div className="stat-track">
                    <i style={{ width: `${(val / 5) * 100}%` }} />
                  </div>
                </div>
              ))}
            </div>
          </div>

          <button className="car-arrow car-next" onClick={() => step(1)} aria-label="Next character">
            ›
          </button>
        </section>

        {/* Character thumb selector strip */}
        <div className="car-dots" role="tablist" aria-label="Characters">
          {CHARACTERS.map((ch, idx) => (
            <button
              key={ch.id}
              type="button"
              role="tab"
              aria-selected={idx === activeIdx}
              className={`car-chip ${idx === activeIdx ? 'is-active' : ''}`}
              style={{ '--ally': ch.color }}
              onClick={() => {
                setActiveIdx(idx);
                setShowAttack(false);
              }}
            >
              <span className="car-chip-kanji">{ch.kanji}</span>
              <span className="car-chip-name">{ch.name.split(' ')[0]}</span>
            </button>
          ))}
        </div>

        {/* Stage Select + Play Button */}
        <section className="stage-play-row">
          <div className="stage-pills">
            {STAGES.map((st) => {
              const unlocked = st.index <= saveData.unlockedStage || st.index === 0;
              const stars = saveData.stageStars[st.index] || 0;
              const selected = selectedStage === st.index;
              return (
                <button
                  key={st.id}
                  type="button"
                  disabled={!unlocked}
                  className={`stage-pill ${selected ? 'is-selected' : ''} ${unlocked ? '' : 'is-locked'}`}
                  style={{ '--stage-accent': st.accent }}
                  onClick={() => onSelectStage(st.index)}
                >
                  <span className="sp-num">{unlocked ? `0${st.index + 1}` : '🔒'}</span>
                  <span className="sp-name">{st.name}</span>
                  <span className="sp-stars">
                    {'★'.repeat(stars)}
                    {'☆'.repeat(Math.max(0, 3 - stars))}
                  </span>
                </button>
              );
            })}
          </div>

          <button className="ts-play" onClick={() => onPlay(selectedStage)}>
            <span className="ts-play-label">PLAY</span>
            <span className="ts-play-icon">▶</span>
          </button>
        </section>
      </main>
    </div>
  );
}
