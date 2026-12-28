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
import { VictoryScreen } from './components/VictoryScreen';

const LOADING_PETALS = Array.from({ length: 16 }, (_, i) => ({
  x: `${((i * 19 + 7) % 94) + 3}%`,
  fall: `${4.5 + (i % 5) * 1.1}s`,
  sway: `${2 + (i % 3) * 0.8}s`,
  delay: `${(i % 6) * 0.7}s`,
  size: `${7 + (i % 4) * 3}px`,
}));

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
  const [startAtBoss, setStartAtBoss] = useState(false);
  const [bossHpOverride, setBossHpOverride] = useState(null);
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
    let cancelled = false;
    let doneTimer = null;
    preloadAllAssets((pct) => {
      if (!cancelled) setLoadPct(Math.round(pct * 0.85));
    })
      .then(({ errors }) => {
        if (cancelled) return;
        if (errors.length > 0) {
          setLoadErr(`${errors.length} asset(s) failed to load.`);
          setLoadPct(100);
          return;
        }
        const finish = () => {
          if (cancelled) return;
          setLoadPct(100);
          doneTimer = setTimeout(() => {
            if (!cancelled) setIsLoaded(true);
          }, 240);
        };
        if (document.fonts?.ready) {
          document.fonts.ready.then(finish).catch(finish);
        } else {
          finish();
        }
      })
      .catch(() => {
        if (!cancelled) setLoadErr('Could not load game assets. Check your connection.');
      });
    return () => {
      cancelled = true;
      if (doneTimer) clearTimeout(doneTimer);
    };
  }, []);

  useEffect(() => runPreload(), [runPreload]);

  // Developer/QA shortcuts: ?victory=1 or ?stage=1..4 (optional &party=all, &boss=1, &bosshp=N)
  useEffect(() => {
    if (!isLoaded) return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('victory') === '1') {
      setCarriedRescued(['muichiro', 'chuuya', 'yuta', 'giyu']);
      setGameState('VICTORY');
      window.history.replaceState({}, '', window.location.pathname);
      return;
    }
    const stParam = parseInt(params.get('stage') || '', 10);
    if (stParam >= 1 && stParam <= STAGES.length) {
      const idx = stParam - 1;
      const partyAll = params.get('party') === 'all';
      const atBoss = params.get('boss') === '1';
      const hpParam = parseInt(params.get('bosshp') || '', 10);
      setSelectedStage(idx);
      setCarriedRescued(
        partyAll
          ? ['muichiro', 'chuuya', 'yuta', 'giyu']
          : ['muichiro', 'chuuya', 'yuta', 'giyu'].slice(0, idx)
      );
      setStartAtBoss(atBoss);
      setBossHpOverride(hpParam >= 1 ? hpParam : null);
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
    else if (muted) synth.stopSynthBgm();
  }, [gameState, selectedStage]);

  const handlePause = useCallback(() => setIsPaused(true), []);
  const handleSpecial = useCallback(() => engineRef.current?.triggerSpecial(), []);
  const handleTouchStartKey = useCallback((k) => {
    synth.init();
    keysRef.current[k] = true;
  }, []);
  const handleTouchEndKey = useCallback((k) => {
    keysRef.current[k] = false;
  }, []);

  const startStage = useCallback(
    (stageIdx, opts = {}) => {
      const { atCheckpoint = false, atBoss = false, keepScore = 0, keepRescued = null } = opts;
      clearKeys();
      const defaultRescued = keepRescued || ['muichiro', 'chuuya', 'yuta', 'giyu'].slice(0, stageIdx);
      setSelectedStage(stageIdx);
      setCarriedRescued(defaultRescued);
      setCarriedScore(keepScore);
      setStartAtCheckpoint(atCheckpoint);
      setStartAtBoss(atBoss);
      setBossHpOverride(null);
      setIsPaused(false);
      setRunSeed((n) => n + 1);
      setGameState('PLAYING');
      synth.init();
      synth.startBgm(stageIdx);
      requestFullscreenSafe();
    },
    [clearKeys, requestFullscreenSafe]
  );

  // Sync Victory track & stop BGM cleanly across non-playing screens + unmount
  useEffect(() => {
    if (gameState === 'VICTORY') {
      synth.playVictoryTrack();
    } else if (gameState === 'START' || gameState === 'STAGE_CLEAR' || gameState === 'GAME_OVER') {
      synth.stopBgm();
    }
  }, [gameState]);

  useEffect(() => () => synth.stopBgm(), []);

  // Mount/unmount decoupled game engine when PLAYING
  useEffect(() => {
    if (gameState !== 'PLAYING' || !canvasRef.current) return;

    const engine = createGameEngine({
      canvas: canvasRef.current,
      stageIndex: selectedStage,
      initialRescuedIds: carriedRescued,
      initialScore: carriedScore,
      startAtCheckpoint,
      startAtBoss,
      bossHpOverride,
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
      onVictory: ({ score, gemsCollected, rescuedIds }) => {
        const stars = 3;
        setSaveData(recordStageClear(selectedStage, score, stars, gemsCollected));
        setCarriedRescued(rescuedIds);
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
  }, [gameState, selectedStage, runSeed, carriedRescued, carriedScore, startAtCheckpoint, startAtBoss, bossHpOverride, clearKeys]);

  // Propagate pause flag to running engine
  useEffect(() => {
    engineRef.current?.setPaused(isPaused);
    if (isPaused) clearKeys();
  }, [isPaused, clearKeys]);

  // Keyboard bindings (including preserved developer shortcut 'V' for Victory screen!)
  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'v' || e.key === 'V') {
        clearKeys();
        setIsPaused(false);
        setCarriedRescued(['muichiro', 'chuuya', 'yuta', 'giyu']);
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
      if (e.key === 'c' || e.key === 'C' || e.key === 'k' || e.key === 'K' || e.key === 'Shift') {
        keysRef.current.special = false;
      }
    };

    const onVisibility = () => {
      if (document.hidden) clearKeys();
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', clearKeys);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', clearKeys);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [gameState, toggleFullscreen, clearKeys]);

  const alliesFreedCount = useMemo(
    () => Math.max(hud.rescuedList.length, carriedRescued.length, 4),
    [hud.rescuedList.length, carriedRescued.length]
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
          onOpenVictory={() => {
            setCarriedRescued(['muichiro', 'chuuya', 'yuta', 'giyu']);
            setGameState('VICTORY');
          }}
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
            onPause={handlePause}
          />

          <MobileControls
            specialReadyPct={hud.specialReadyPct}
            onSpecial={handleSpecial}
            onTouchStartKey={handleTouchStartKey}
            onTouchEndKey={handleTouchEndKey}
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

      {/* Redesigned Victory Birthday Ending Page (Matching Start Screen aesthetic + Akari victory pose!) */}
      {gameState === 'VICTORY' && (
        <VictoryScreen
          score={Math.max(carriedScore, hud.score)}
          alliesCount={alliesFreedCount}
          isMuted={isMuted}
          onToggleAudio={toggleAudio}
          onPlayAgain={() => startStage(0, { atCheckpoint: false, keepScore: 0 })}
          onTitle={() => setGameState('START')}
        />
      )}
    </div>
  );
}

export default App;
