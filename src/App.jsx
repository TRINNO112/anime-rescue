import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import './App.css';
import { synth } from './game/soundSynth';
import { preloadAllAssets } from './game/atlasLoader';
import { STAGES } from './game/levelsConfig';
import { createGameEngine } from './game/gameEngine';
import { loadSave, recordHighScore, recordStageClear } from './game/saveSystem';
import { HUD } from './components/HUD';
import { MobileControls } from './components/MobileControls';
import { StartCarousel } from './components/StartCarousel';

const LOADING_PETALS = Array.from({ length: 16 }, (_, i) => ({
  x: `${((i * 19 + 7) % 94) + 3}%`,
  fall: `${4.5 + (i % 5) * 1.1}s`,
  sway: `${2 + (i % 3) * 0.8}s`,
  delay: `${(i % 6) * 0.7}s`,
  size: `${7 + (i % 4) * 3}px`,
}));

const VICTORY_CONFETTI = Array.from({ length: 28 }, (_, i) => {
  const colors = ['#ffd13b', '#ff3b6b', '#8c52ff', '#00e5ff', '#ff6f9c', '#ffb347', '#4ade80'];
  return {
    color: colors[i % colors.length],
    cw: `${5 + (i % 4) * 2}px`,
    ch: `${8 + (i % 5) * 2}px`,
    cf: `${3.2 + (i % 4) * 0.9}s`,
    cs: `${1.6 + (i % 3) * 0.6}s`,
    cd: `${(i % 7) * 0.5}s`,
    cx: `${((i % 2 === 0 ? 1 : -1) * (12 + (i % 4) * 10))}px`,
    left: `${((i * 13 + 5) % 96) + 2}%`,
  };
});

function App() {
  const [gameState, setGameState] = useState('START'); // START | PLAYING | STAGE_CLEAR | GAME_OVER | VICTORY
  const [isLoaded, setIsLoaded] = useState(false);
  const [loadPct, setLoadPct] = useState(0);
  const [loadErr, setLoadErr] = useState('');
  const [selectedStage, setSelectedStage] = useState(0);
  const [saveData, setSaveData] = useState(() => loadSave());
  const [isMuted, setIsMuted] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [runSeed, setRunSeed] = useState(0);
  const [startAtCheckpoint, setStartAtCheckpoint] = useState(false);
  const [carriedRescued, setCarriedRescued] = useState([]);
  const [carriedScore, setCarriedScore] = useState(0);
  const [lastClear, setLastClear] = useState(null);
  const [gameOverInfo, setGameOverInfo] = useState({ score: 0, checkpointReached: false, rescuedIds: [] });

  const [hud, setHud] = useState({
    hp: 5,
    maxHp: 5,
    score: 0,
    combo: 0,
    comboPct: 0,
    gemsCollected: 0,
    gemsTotal: 0,
    specialReadyPct: 1,
    shieldActive: false,
    rescuedList: [],
    checkpointReached: false,
    stageName: STAGES[0].name,
    stageIndex: 0,
    boss: null,
  });

  const canvasRef = useRef(null);
  const engineRef = useRef(null);
  const keysRef = useRef({ left: false, right: false, jump: false, attack: false, special: false });

  const clearKeys = useCallback(() => {
    keysRef.current.left = false;
    keysRef.current.right = false;
    keysRef.current.jump = false;
    keysRef.current.attack = false;
    keysRef.current.special = false;
  }, []);

  const runPreload = useCallback(() => {
    setLoadErr('');
    setLoadPct(5);
    preloadAllAssets((pct) => setLoadPct(Math.round(pct * 0.85)))
      .then(({ errors }) => {
        if (errors.length > 0) {
          setLoadErr(`${errors.length} asset(s) failed to load.`);
        }
        const finish = () => {
          setLoadPct(100);
          setTimeout(() => setIsLoaded(true), 240);
        };
        if (document.fonts?.ready) {
          document.fonts.ready.then(finish).catch(finish);
        } else {
          finish();
        }
      })
      .catch(() => {
        setLoadErr('Could not load game assets. Check your connection.');
      });
  }, []);

  useEffect(() => {
    runPreload();
  }, [runPreload]);

  // Developer/QA shortcut: ?stage=1..4 launches that stage immediately after preload
  useEffect(() => {
    if (!isLoaded) return;
    const params = new URLSearchParams(window.location.search);
    const stParam = parseInt(params.get('stage') || '', 10);
    if (stParam >= 1 && stParam <= STAGES.length) {
      const idx = stParam - 1;
      setSelectedStage(idx);
      setCarriedRescued(['muichiro', 'chuuya', 'yuta', 'giyu'].slice(0, idx));
      setGameState('PLAYING');
      window.history.replaceState({}, '', window.location.pathname);
    }
  }, [isLoaded]);

  // Track fullscreen state across native browser gestures (e.g. Android back / swipe down)
  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement || document.webkitFullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    document.addEventListener('webkitfullscreenchange', onFsChange);
    return () => {
      document.removeEventListener('fullscreenchange', onFsChange);
      document.removeEventListener('webkitfullscreenchange', onFsChange);
    };
  }, []);

  const requestFullscreenSafe = useCallback(async () => {
    try {
      const el = document.documentElement;
      if (!document.fullscreenElement && !document.webkitFullscreenElement) {
        if (el.requestFullscreen) await el.requestFullscreen({ navigationUI: 'hide' });
        else if (el.webkitRequestFullscreen) await el.webkitRequestFullscreen();
      }
      if (screen.orientation?.lock) {
        await screen.orientation.lock('landscape').catch(() => {});
      }
    } catch {
      // Silently ignore on iOS Safari or restricted WebViews
    }
  }, []);

  const toggleFullscreen = useCallback(async () => {
    try {
      if (document.fullscreenElement || document.webkitFullscreenElement) {
        if (document.exitFullscreen) await document.exitFullscreen();
        else if (document.webkitExitFullscreen) await document.webkitExitFullscreen();
      } else {
        await requestFullscreenSafe();
      }
    } catch {
      // ignore
    }
  }, [requestFullscreenSafe]);

  const toggleAudio = useCallback(() => {
    const muted = synth.toggleMute();
    setIsMuted(muted);
    if (!muted && gameState === 'PLAYING') synth.startBgm(selectedStage);
    else if (!muted && gameState === 'VICTORY') synth.playVictoryTrack();
    else if (muted) synth.stopSynthBgm();
  }, [gameState, selectedStage]);

  const startStage = useCallback(
    (stageIdx, opts = {}) => {
      const { atCheckpoint = false, keepScore = 0, keepRescued = null } = opts;
      clearKeys();
      // Unlock previously earned companions when jumping straight to later stages
      const defaultRescued = keepRescued || ['muichiro', 'chuuya', 'yuta', 'giyu'].slice(0, stageIdx);
      setSelectedStage(stageIdx);
      setCarriedRescued(defaultRescued);
      setCarriedScore(keepScore);
      setStartAtCheckpoint(atCheckpoint);
      setIsPaused(false);
      setRunSeed((n) => n + 1);
      setGameState('PLAYING');
      synth.init();
      synth.startBgm(stageIdx);
      requestFullscreenSafe();
    },
    [clearKeys, requestFullscreenSafe]
  );

  // Sync Victory track playback & save score
  useEffect(() => {
    if (gameState === 'VICTORY') {
      synth.playVictoryTrack();
    } else if (gameState === 'START') {
      synth.stopBgm();
    }
  }, [gameState]);

  // Mount/unmount decoupled game engine when PLAYING
  useEffect(() => {
    if (gameState !== 'PLAYING' || !canvasRef.current) return;

    const engine = createGameEngine({
      canvas: canvasRef.current,
      stageIndex: selectedStage,
      initialRescuedIds: carriedRescued,
      initialScore: carriedScore,
      startAtCheckpoint,
      keysRef,
      onHudUpdate: (snapshot) => setHud(snapshot),
      onStageClear: ({ score, gemsCollected, gemsTotal, rescuedIds }) => {
        const stars = gemsCollected / Math.max(1, gemsTotal) >= 0.7 ? 3 : gemsCollected / Math.max(1, gemsTotal) >= 0.35 ? 2 : 1;
        const nextSave = recordStageClear(selectedStage, score, stars, gemsCollected);
        setSaveData(nextSave);
        setCarriedRescued(rescuedIds);
        setCarriedScore(score);
        setLastClear({ stageIndex: selectedStage, score, stars, gemsCollected, gemsTotal });
        setGameState('STAGE_CLEAR');
      },
      onGameOver: ({ score, checkpointReached, rescuedIds }) => {
        setSaveData(recordHighScore(score));
        setGameOverInfo({ score, checkpointReached, rescuedIds });
        setGameState('GAME_OVER');
      },
      onVictory: ({ score, gemsCollected }) => {
        const stars = 3;
        setSaveData(recordStageClear(selectedStage, score, stars, gemsCollected));
        setCarriedScore(score);
        setGameState('VICTORY');
      },
    });
    engineRef.current = engine;

    return () => {
      engine.destroy();
      engineRef.current = null;
      clearKeys();
    };
  }, [gameState, selectedStage, runSeed, carriedRescued, carriedScore, startAtCheckpoint, clearKeys]);

  // Propagate pause flag to running engine
  useEffect(() => {
    engineRef.current?.setPaused(isPaused);
    if (isPaused) clearKeys();
  }, [isPaused, clearKeys]);

  // Keyboard bindings (including preserved developer shortcut 'V' for Victory screen!)
  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'v' || e.key === 'V') {
        setGameState('VICTORY');
        return;
      }
      if (gameState !== 'PLAYING') return;
      if (e.key === 'Escape' || e.key === 'p' || e.key === 'P') {
        setIsPaused((p) => !p);
        return;
      }
      if (e.key === 'f' || e.key === 'F') {
        toggleFullscreen();
        return;
      }
      if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', ' '].includes(e.key)) {
        e.preventDefault();
      }
      if (engineRef.current?.isCutsceneActive() && ['Enter', ' ', 'x', 'X'].includes(e.key)) {
        engineRef.current.dismissCutscene();
        return;
      }
      if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') keysRef.current.left = true;
      if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') keysRef.current.right = true;
      if (e.key === ' ' || e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') keysRef.current.jump = true;
      if (e.key === 'x' || e.key === 'X' || e.key === 'j' || e.key === 'J') keysRef.current.attack = true;
      if (e.key === 'c' || e.key === 'C' || e.key === 'k' || e.key === 'K' || e.key === 'Shift') {
        keysRef.current.special = true;
      }
    };

    const onKeyUp = (e) => {
      if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') keysRef.current.left = false;
      if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') keysRef.current.right = false;
      if (e.key === ' ' || e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') keysRef.current.jump = false;
      if (e.key === 'x' || e.key === 'X' || e.key === 'j' || e.key === 'J') keysRef.current.attack = false;
    };

    const onBlur = () => clearKeys();
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [gameState, toggleFullscreen, clearKeys]);

  const alliesFreedCount = useMemo(
    () => Math.max(4, hud.rescuedList.length),
    [hud.rescuedList.length]
  );

  return (
    <div className={`app-viewport state-${gameState.toLowerCase()}`}>
      {/* Preloader Curtain */}
      {!isLoaded && (
        <div className="loading-screen">
          <div className="ld-veil" aria-hidden="true" />
          <div className="ld-petals" aria-hidden="true">
            {LOADING_PETALS.map((p, i) => (
              <span
                key={i}
                className="ld-petal"
                style={{ '--x': p.x, '--fall': p.fall, '--sway': p.sway, '--delay': p.delay, '--size': p.size }}
              >
                ❀
              </span>
            ))}
          </div>
          <div className="ld-core">
            <div className="ld-kanji-wrap">
              <div className="ld-ring" aria-hidden="true" />
              <span className="ld-kanji">
                {'誕生日'.split('').map((ch, i) => (
                  <span key={i} className="ld-kanji-ch" style={{ '--ki': i }}>
                    {ch}
                  </span>
                ))}
              </span>
            </div>
            <h1 className="ld-title">
              <span className="ld-title-sm">AKARI&rsquo;S</span>
              <span className="ld-title-lg">BIRTHDAY RESCUE</span>
            </h1>
            <div className="ld-bar">
              <i style={{ width: `${loadPct}%` }} />
            </div>
            <div className="ld-foot">
              <span className="ld-status">{loadErr || 'Loading atlases'}</span>
              <span className="ld-pct">
                {String(loadPct).padStart(2, '0')}
                <em>%</em>
              </span>
            </div>
            {loadErr && (
              <button className="ts-play ld-retry" onClick={runPreload}>
                RETRY
              </button>
            )}
          </div>
        </div>
      )}

      {/* Portrait Phone Rotate Prompt */}
      <div className="portrait-guard" aria-live="polite">
        <div className="pg-icon">📱↻</div>
        <h2>Rotate to Landscape</h2>
        <p>Flip your phone sideways for full-screen gameplay.</p>
      </div>

      {/* Start Screen: Character-Select Carousel */}
      {isLoaded && gameState === 'START' && (
        <StartCarousel
          selectedStage={selectedStage}
          onSelectStage={setSelectedStage}
          saveData={saveData}
          isMuted={isMuted}
          isFullscreen={isFullscreen}
          onToggleAudio={toggleAudio}
          onToggleFullscreen={toggleFullscreen}
          onPlay={(idx) => startStage(idx, { atCheckpoint: false, keepScore: 0 })}
        />
      )}

      {/* Full-Bleed Playing Viewport (zero bars, zero top/bottom limits!) */}
      {gameState === 'PLAYING' && (
        <div className="game-stage">
          <canvas ref={canvasRef} className="game-canvas" />

          <HUD
            hp={hud.hp}
            maxHp={hud.maxHp}
            score={hud.score}
            combo={hud.combo}
            comboPct={hud.comboPct}
            gemsCollected={hud.gemsCollected}
            gemsTotal={hud.gemsTotal}
            rescuedList={hud.rescuedList}
            stageIndex={hud.stageIndex}
            stageName={hud.stageName}
            boss={hud.boss}
            isMuted={isMuted}
            isFullscreen={isFullscreen}
            onToggleAudio={toggleAudio}
            onToggleFullscreen={toggleFullscreen}
            onPause={() => setIsPaused(true)}
          />

          <MobileControls
            specialReadyPct={hud.specialReadyPct}
            onSpecial={() => engineRef.current?.triggerSpecial()}
            onTouchStartKey={(k) => {
              synth.init();
              keysRef.current[k] = true;
            }}
            onTouchEndKey={(k) => {
              keysRef.current[k] = false;
            }}
          />

          {isPaused && (
            <div className="modal-backdrop">
              <div className="modal-card">
                <h2 className="modal-title">PAUSED</h2>
                <div className="modal-btns">
                  <button className="ts-play" onClick={() => setIsPaused(false)}>
                    RESUME ▶
                  </button>
                  <button
                    className="btn-ghost"
                    onClick={() => startStage(selectedStage, { atCheckpoint: false, keepScore: 0 })}
                  >
                    RESTART STAGE
                  </button>
                  <button className="btn-ghost" onClick={toggleFullscreen}>
                    {isFullscreen ? 'EXIT FULLSCREEN' : 'FULLSCREEN'}
                  </button>
                  <button
                    className="btn-ghost"
                    onClick={() => {
                      setIsPaused(false);
                      setGameState('START');
                    }}
                  >
                    TITLE MENU
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Stage Clear Celebration */}
      {gameState === 'STAGE_CLEAR' && lastClear && (
        <div className="modal-backdrop solid-bg">
          <div className="modal-card clear-card">
            <span className="modal-eyebrow">STAGE 0{lastClear.stageIndex + 1} CLEARED</span>
            <h2 className="modal-title-gold">{STAGES[lastClear.stageIndex].name}</h2>
            <div className="clear-stars">
              {'★'.repeat(lastClear.stars)}
              {'☆'.repeat(Math.max(0, 3 - lastClear.stars))}
            </div>
            <div className="clear-stats">
              <span><b>{lastClear.score.toLocaleString()}</b> Score</span>
              <span><b>{lastClear.gemsCollected}/{lastClear.gemsTotal}</b> Gems</span>
            </div>
            <div className="modal-btns">
              <button
                className="ts-play"
                onClick={() =>
                  startStage(Math.min(STAGES.length - 1, lastClear.stageIndex + 1), {
                    atCheckpoint: false,
                    keepScore: lastClear.score,
                    keepRescued: carriedRescued,
                  })
                }
              >
                NEXT STAGE ▶
              </button>
              <button className="btn-ghost" onClick={() => setGameState('START')}>
                STAGE SELECT
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Game Over Screen */}
      {gameState === 'GAME_OVER' && (
        <div className="modal-backdrop solid-bg">
          <div className="modal-card over-card">
            <h2 className="over-title">GAME OVER</h2>
            <p className="over-sub">Score: {gameOverInfo.score.toLocaleString()}</p>
            <div className="modal-btns">
              {gameOverInfo.checkpointReached && (
                <button
                  className="ts-play"
                  onClick={() =>
                    startStage(selectedStage, {
                      atCheckpoint: true,
                      keepScore: gameOverInfo.score,
                      keepRescued: gameOverInfo.rescuedIds,
                    })
                  }
                >
                  RETRY CHECKPOINT
                </button>
              )}
              <button
                className={gameOverInfo.checkpointReached ? 'btn-ghost' : 'ts-play'}
                onClick={() => startStage(selectedStage, { atCheckpoint: false, keepScore: 0 })}
              >
                RESTART STAGE
              </button>
              <button className="btn-ghost" onClick={() => setGameState('START')}>
                TITLE MENU
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Victory Birthday Screen (Preserving Trinno's message, fonts & 'V' shortcut!) */}
      {gameState === 'VICTORY' && (
        <div className="victory-scroll">
          <div className="victory-screen">
            <div className="vc-glow" aria-hidden="true" />
            <div className="vc-confetti" aria-hidden="true">
              {VICTORY_CONFETTI.map((c, i) => (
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

            <span className="vc-eyebrow">✧ 誕生日おめでとう ✧</span>
            <h1 className="vc-title">
              <span className="vc-title-line">HAPPY</span>
              <span className="vc-title-line vc-title-big">BIRTHDAY</span>
              <span className="vc-title-line vc-title-name">AKARI</span>
            </h1>

            <p className="vc-note">
              The shadows are gone, every cell is broken, and everyone you saved
              is standing here just to say one thing &mdash;{' '}
              <strong>today belongs to you.</strong> 🎂
            </p>

            <div className="vc-personal-msg">
              <span className="vc-msg-from">A message from TRINNO ✉️</span>
              <p className="vc-msg-text">
                Hey Akari — you really crushed it out there. Every shadow, every boss,
                every locked cage — you faced them all head-on, and honestly, I wouldn&rsquo;t
                expect anything less from you.
              </p>
              <p className="vc-msg-text">
                I built this entire game from scratch, just for you — every sprite, every level,
                every line of code. It was <strong>absolutely worth it</strong> if it made you
                smile even once while playing.
              </p>
              <p className="vc-msg-text">
                <strong>Happy Birthday, Akari.</strong> Wishing you the brightest, happiest year ahead! 🎂✨
              </p>
              <span className="vc-msg-sign">— TRINNO</span>
            </div>

            <ul className="vc-wishes">
              <li className="vc-wish" style={{ '--ally': '#8ecae6' }}>
                <span className="vc-wish-face">🗡️</span>
                <div>
                  <div className="vc-wish-name">Muichiro</div>
                  <div className="vc-wish-text">&ldquo;The mist cleared just for today. Happy birthday, Akari.&rdquo;</div>
                </div>
              </li>
              <li className="vc-wish" style={{ '--ally': '#fb8500' }}>
                <span className="vc-wish-face">🍷</span>
                <div>
                  <div className="vc-wish-name">Chuuya</div>
                  <div className="vc-wish-text">&ldquo;Gravity bends for you tonight. Cheers, birthday girl!&rdquo;</div>
                </div>
              </li>
              <li className="vc-wish" style={{ '--ally': '#e0b1cb' }}>
                <span className="vc-wish-face">💍</span>
                <div>
                  <div className="vc-wish-name">Yuta</div>
                  <div className="vc-wish-text">&ldquo;Rika and I will keep you safe. Always. Happy birthday.&rdquo;</div>
                </div>
              </li>
              <li className="vc-wish" style={{ '--ally': '#219ebc' }}>
                <span className="vc-wish-face">🌊</span>
                <div>
                  <div className="vc-wish-name">Giyu</div>
                  <div className="vc-wish-text">&ldquo;Still water, clear sky. You earned this day.&rdquo;</div>
                </div>
              </li>
            </ul>

            <div className="vc-stats">
              <span><b>0{alliesFreedCount}</b> Allies Freed</span>
              <span><b>{Math.max(carriedScore, hud.score).toLocaleString()}</b> Score</span>
              <span><b>4/4</b> Stages</span>
            </div>

            <div className="modal-btns row">
              <button className="vc-again" onClick={() => startStage(0, { atCheckpoint: false, keepScore: 0 })}>
                Play Again ↺
              </button>
              <button className="btn-ghost" onClick={toggleAudio}>
                {isMuted ? '🔇 Unmute Music' : '♪ Mute Music'}
              </button>
              <button className="btn-ghost" onClick={() => setGameState('START')}>
                Title Menu
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default App;
