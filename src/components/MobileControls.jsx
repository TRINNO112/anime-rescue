import React from 'react';

function TouchKey({ className, label, sub, keyName, onPress, onRelease, children }) {
  const handleDown = (e) => {
    e.preventDefault();
    e.stopPropagation();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore if unsupported
    }
    onPress(keyName);
  };

  const handleUp = (e) => {
    e.preventDefault();
    e.stopPropagation();
    onRelease(keyName);
  };

  return (
    <button
      type="button"
      className={`touch-btn ${className}`}
      onPointerDown={handleDown}
      onPointerUp={handleUp}
      onPointerCancel={handleUp}
      onLostPointerCapture={handleUp}
      onContextMenu={(e) => e.preventDefault()}
      aria-label={label}
    >
      {children || (
        <>
          <span className="touch-btn-glyph">{label}</span>
          {sub && <span className="touch-btn-sub">{sub}</span>}
        </>
      )}
    </button>
  );
}

export const MobileControls = React.memo(function MobileControls({ onTouchStartKey, onTouchEndKey, specialReadyPct = 1, onSpecial }) {
  const ready = specialReadyPct >= 0.999;
  const r = 27;
  const circ = 2 * Math.PI * r;
  const offset = circ * (1 - Math.max(0, Math.min(1, specialReadyPct)));

  const handleSpecialDown = (e) => {
    e.preventDefault();
    e.stopPropagation();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore if unsupported
    }
    if (onSpecial) onSpecial();
  };

  return (
    <div className="mobile-touch-gamepad">
      <div className="dpad-container">
        <TouchKey
          className="dpad-left"
          keyName="left"
          label="◀"
          onPress={onTouchStartKey}
          onRelease={onTouchEndKey}
        />
        <TouchKey
          className="dpad-right"
          keyName="right"
          label="▶"
          onPress={onTouchStartKey}
          onRelease={onTouchEndKey}
        />
      </div>

      <div className="action-container">
        <button
          type="button"
          className={`touch-btn action-special ${ready ? 'is-ready' : 'is-cooling'}`}
          onPointerDown={handleSpecialDown}
          onContextMenu={(e) => e.preventDefault()}
          aria-label="Special ability"
        >
          <svg className="special-ring" viewBox="0 0 64 64" aria-hidden="true">
            <circle className="ring-bg" cx="32" cy="32" r={r} />
            <circle
              className="ring-fg"
              cx="32"
              cy="32"
              r={r}
              strokeDasharray={circ}
              strokeDashoffset={offset}
            />
          </svg>
          <span className="touch-btn-glyph">✦</span>
          <span className="touch-btn-sub">SP</span>
        </button>

        <TouchKey
          className="action-attack"
          keyName="attack"
          label="⚔"
          sub="HIT"
          onPress={onTouchStartKey}
          onRelease={onTouchEndKey}
        />

        <TouchKey
          className="action-jump"
          keyName="jump"
          label="▲"
          sub="JUMP"
          onPress={onTouchStartKey}
          onRelease={onTouchEndKey}
        />
      </div>
    </div>
  );
});
