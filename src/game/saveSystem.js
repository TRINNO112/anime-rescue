// Safe localStorage persistence for high scores, unlocked stages, and stars
const STORAGE_KEY = 'akari_anime_rescue_save_v2';

const DEFAULT_SAVE = {
  bestScore: 0,
  unlockedStage: 0, // 0..3 (Stage 1 unlocked by default)
  stageStars: [0, 0, 0, 0],
  stageBest: [0, 0, 0, 0],
  totalGems: 0,
};

export function loadSave() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SAVE, stageStars: [0, 0, 0, 0], stageBest: [0, 0, 0, 0] };
    const parsed = JSON.parse(raw);
    return {
      bestScore: Number(parsed.bestScore) || 0,
      unlockedStage: Math.max(0, Math.min(3, Number(parsed.unlockedStage) || 0)),
      stageStars: Array.isArray(parsed.stageStars) ? parsed.stageStars.slice(0, 4) : [0, 0, 0, 0],
      stageBest: Array.isArray(parsed.stageBest) ? parsed.stageBest.slice(0, 4) : [0, 0, 0, 0],
      totalGems: Number(parsed.totalGems) || 0,
    };
  } catch {
    return { ...DEFAULT_SAVE, stageStars: [0, 0, 0, 0], stageBest: [0, 0, 0, 0] };
  }
}

export function persistSave(next) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota/privacy-mode errors
  }
  return next;
}

export function recordStageClear(stageIndex, score, stars, gemsCollected) {
  const cur = loadSave();
  const next = {
    ...cur,
    bestScore: Math.max(cur.bestScore, score),
    unlockedStage: Math.max(cur.unlockedStage, Math.min(3, stageIndex + 1)),
    stageStars: [...cur.stageStars],
    stageBest: [...cur.stageBest],
    totalGems: cur.totalGems + gemsCollected,
  };
  next.stageStars[stageIndex] = Math.max(next.stageStars[stageIndex] || 0, stars);
  next.stageBest[stageIndex] = Math.max(next.stageBest[stageIndex] || 0, score);
  return persistSave(next);
}

export function recordHighScore(score) {
  const cur = loadSave();
  if (score > cur.bestScore) {
    return persistSave({ ...cur, bestScore: score });
  }
  return cur;
}
