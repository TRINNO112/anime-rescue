import React from 'react';

export const HUD = React.memo(function HUD({
  hp,
  maxHp,
  score,
  combo,
  comboPct,
  gemsCollected,
  gemsTotal,
  rescuedList,
  stageIndex,
  stageName,
  boss,
  isMuted,
  isFullscreen,
  onToggleAudio,
  onToggleFullscreen,
  onPause,
}) {
  const hearts = [];
  for (let i = 0; i < maxHp; i++) {
    hearts.push(
      <span key={i} className={`hud-heart ${i < hp ? 'is-full' : 'is-empty'}`}>
        ♥
      </span>
    );
  }

  return (
    <div className="hud-overlay">
      {/* Top Left: Hearts, Stage badge & rescued ally glyphs */}
      <div className="hud-cluster hud-left">
        <div className="hud-hearts" role="img" aria-label={`Health ${hp} of ${maxHp}`}>
          {hearts}
        </div>
        <div className="hud-meta-row">
          <span className="hud-chip hud-stage-chip">
            {stageIndex + 1}/4 {stageName}
          </span>
          {rescuedList.map((char) => (
            <span
              key={char.id}
              className="hud-ally-dot"
              style={{ borderColor: char.color, color: char.color }}
              title={char.name}
            >
              {char.kanji}
            </span>
          ))}
        </div>
      </div>

      {/* Top Center: Boss HP Bar (only shown during guardian/boss encounter) */}
      {boss && (
        <div className="hud-boss">
          <span className="hud-boss-name">{boss.name}</span>
          <div className="hud-boss-track">
            <div
              className="hud-boss-fill"
              style={{ width: `${Math.max(0, (boss.hp / boss.maxHp) * 100)}%` }}
            />
          </div>
        </div>
      )}

      {/* Top Right: Score, Combo, Gems, Mute, Fullscreen, Pause */}
      <div className="hud-cluster hud-right">
        <div className="hud-stats">
          <span className="hud-score">{score.toLocaleString()}</span>
          <span className="hud-gems">◆ {gemsCollected}/{gemsTotal}</span>
          {combo >= 2 && (
            <span className="hud-combo">
              x{combo}
              <i style={{ width: `${Math.max(0, comboPct * 100)}%` }} />
            </span>
          )}
        </div>
        <div className="hud-actions">
          <button
            className="hud-icon-btn"
            onClick={onToggleAudio}
            aria-label={isMuted ? 'Unmute audio' : 'Mute audio'}
          >
            {isMuted ? '🔇' : '♪'}
          </button>
          <button
            className="hud-icon-btn"
            onClick={onToggleFullscreen}
            aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
          >
            {isFullscreen ? '⤡' : '⤢'}
          </button>
          <button
            className="hud-icon-btn"
            onClick={onPause}
            aria-label="Pause game"
          >
            ❚❚
          </button>
        </div>
      </div>
    </div>
  );
});
