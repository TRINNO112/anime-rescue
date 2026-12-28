// High-performance WebP sprite-sheet atlas loader with retry, decode(), and safe preloading
const BASE = (() => {
  const b = import.meta.env.BASE_URL || './';
  return b.endsWith('/') ? b : b + '/';
})();

function resolveUrl(relPath) {
  const clean = relPath.startsWith('/') ? relPath.slice(1) : relPath;
  return `${BASE}${clean}`;
}

async function fetchJsonWithRetry(url, retries = 3) {
  let lastErr;
  for (let attempt = 0; attempt < retries; attempt++) {
    try {
      const res = await fetch(url, { cache: 'default' });
      if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
      return await res.json();
    } catch (err) {
      lastErr = err;
      await new Promise((r) => setTimeout(r, 250 * (attempt + 1)));
    }
  }
  throw lastErr;
}

function loadImageWithRetry(url, retries = 3) {
  return new Promise((resolve, reject) => {
    let attempt = 0;
    const tryLoad = () => {
      attempt++;
      const img = new Image();
      img.decoding = 'async';
      img.onload = async () => {
        try {
          if (img.decode) await img.decode();
        } catch {
          // decode() can reject on some mobile WebViews even when image is ready
        }
        resolve(img);
      };
      img.onerror = () => {
        if (attempt < retries) {
          setTimeout(tryLoad, 300 * attempt);
        } else {
          reject(new Error(`Failed to load image: ${url}`));
        }
      };
      img.src = attempt === 1 ? url : `${url}?r=${attempt}`;
    };
    tryLoad();
  });
}

// Live registry populated by preloadAllAssets()
export const atlases = {
  akari: null,
  companions: null,
  enemies: null,
  fx: null,
  victory_cast: null,
};

export const envImages = {};
export const loadErrors = [];

export function isReady() {
  return Boolean(atlases.akari && atlases.companions && atlases.enemies && atlases.fx);
}

/**
 * Draw a single frame from a packed WebP atlas anchored by horizontal center and bottom edge.
 * Zero per-pixel CPU scanning at runtime!
 */
export function drawAtlasFrame(
  ctx,
  atlasKey,
  groupName,
  frameIdx,
  centerX,
  bottomY,
  targetHeight,
  facingLeft = false,
  options = {}
) {
  const atlas = atlases[atlasKey];
  if (!atlas || !atlas.img || !atlas.frames) return false;
  const group = atlas.frames[groupName];
  if (!group || group.length === 0) return false;

  const frame = group[((frameIdx % group.length) + group.length) % group.length];
  if (!frame) return false;

  const aspect = frame.w / (frame.h || 1);
  const drawW = Math.round(targetHeight * aspect);
  const drawH = Math.round(targetHeight);
  const anchorX = options.useAnchor !== false && typeof frame.ax === 'number' ? frame.ax : 0.5;
  const rcx = Math.round(centerX);
  const rby = Math.round(bottomY);
  const drawX = Math.round(rcx - drawW * anchorX);
  const drawY = rby - drawH;

  const flipDefault =
    options.flipDefault !== undefined
      ? options.flipDefault
      : Boolean(atlas.flipDefault && atlas.flipDefault[groupName]);
  const shouldFlip = flipDefault ? !facingLeft : facingLeft;
  const wantSmooth = options.smooth !== undefined ? options.smooth : atlasKey === 'companions';
  const hasAlpha = options.alpha !== undefined && options.alpha < 0.999;

  if (!shouldFlip && !hasAlpha) {
    if (ctx.imageSmoothingEnabled !== wantSmooth) ctx.imageSmoothingEnabled = wantSmooth;
    ctx.drawImage(atlas.img, frame.x, frame.y, frame.w, frame.h, drawX, drawY, drawW, drawH);
    return true;
  }

  ctx.save();
  if (hasAlpha) ctx.globalAlpha *= options.alpha;
  if (ctx.imageSmoothingEnabled !== wantSmooth) ctx.imageSmoothingEnabled = wantSmooth;

  if (shouldFlip) {
    ctx.translate(rcx, rby - drawH / 2);
    ctx.scale(-1, 1);
    ctx.drawImage(atlas.img, frame.x, frame.y, frame.w, frame.h, Math.round(-drawW * anchorX), Math.round(-drawH / 2), drawW, drawH);
  } else {
    ctx.drawImage(atlas.img, frame.x, frame.y, frame.w, frame.h, drawX, drawY, drawW, drawH);
  }
  ctx.restore();
  return true;
}

/**
 * Draw an atlas frame centered both horizontally & vertically (ideal for FX / gems / orbs).
 */
export function drawAtlasCentered(ctx, atlasKey, groupName, frameIdx, cx, cy, size, smooth = false, rotation = 0) {
  const atlas = atlases[atlasKey];
  if (!atlas || !atlas.img || !atlas.frames) return false;
  const group = atlas.frames[groupName];
  if (!group || group.length === 0) return false;

  const frame = group[((frameIdx % group.length) + group.length) % group.length];
  if (!frame) return false;

  const aspect = frame.w / (frame.h || 1);
  const drawH = aspect >= 1 ? size / aspect : size;
  const drawW = aspect >= 1 ? size : size * aspect;
  const rcx = Math.round(cx);
  const rcy = Math.round(cy);

  if (!rotation) {
    if (ctx.imageSmoothingEnabled !== smooth) ctx.imageSmoothingEnabled = smooth;
    ctx.drawImage(atlas.img, frame.x, frame.y, frame.w, frame.h, Math.round(rcx - drawW / 2), Math.round(rcy - drawH / 2), Math.round(drawW), Math.round(drawH));
    return true;
  }

  ctx.save();
  ctx.imageSmoothingEnabled = smooth;
  ctx.translate(rcx, rcy);
  ctx.rotate(rotation);
  ctx.drawImage(atlas.img, frame.x, frame.y, frame.w, frame.h, -drawW / 2, -drawH / 2, drawW, drawH);
  ctx.restore();
  return true;
}

/**
 * Return a CSS-ready sprite sheet background style for previewing animated/static frames in React UI
 * (e.g., Character Select Carousel and Victory portrait!).
 */
export function getAtlasPreviewStyle(atlasKey, groupName, frameIdx = 0, heightPx = 96, maxWidthPx = 0) {
  const atlas = atlases[atlasKey];
  if (!atlas || !atlas.frames || !atlas.frames[groupName]) return null;
  const group = atlas.frames[groupName];
  const f = group[((frameIdx % group.length) + group.length) % group.length];
  if (!f) return null;
  let scale = heightPx / f.h;
  if (maxWidthPx > 0 && f.w * scale > maxWidthPx) {
    scale = maxWidthPx / f.w;
  }
  const flipDefault = Boolean(atlas.flipDefault && atlas.flipDefault[groupName]);
  const baseKey = groupName.replace(/_(walk|attack|idle)$/, '');
  const shouldFlip = flipDefault || Boolean(atlas.flipDefault && atlas.flipDefault[baseKey]);
  return {
    width: `${Math.round(f.w * scale)}px`,
    height: `${Math.round(f.h * scale)}px`,
    backgroundImage: `url(${resolveUrl(atlas.image)})`,
    backgroundRepeat: 'no-repeat',
    backgroundSize: `${(atlas.width * scale).toFixed(2)}px ${(atlas.height * scale).toFixed(2)}px`,
    backgroundPosition: `${(-f.x * scale).toFixed(2)}px ${(-f.y * scale).toFixed(2)}px`,
    imageRendering: atlasKey === 'akari' || atlasKey === 'enemies' ? 'pixelated' : 'auto',
    transform: shouldFlip ? 'scaleX(-1)' : 'none',
    '--ax': typeof f.ax === 'number' ? f.ax : 0.5,
  };
}

/**
 * Preload all sprite-sheet atlases + stage environments upfront (<0.65 MB total).
 */
export async function preloadAllAssets(onProgress) {
  loadErrors.length = 0;
  const atlasNames = ['akari', 'companions', 'enemies', 'fx', 'victory_cast'];

  // Fetch env.json first so we know exact environment file count
  let envManifest = {};
  try {
    envManifest = await fetchJsonWithRetry(resolveUrl('game/env.json'));
  } catch (err) {
    loadErrors.push(err.message);
  }
  const envKeys = Object.keys(envManifest);
  const totalSteps = atlasNames.length * 2 + envKeys.length;
  let done = 0;

  const bump = () => {
    done++;
    if (onProgress) onProgress(Math.min(100, Math.round((done / Math.max(1, totalSteps)) * 100)));
  };

  // Load atlases in parallel
  await Promise.all(
    atlasNames.map(async (name) => {
      try {
        const meta = await fetchJsonWithRetry(resolveUrl(`game/${name}.json`));
        bump();
        const img = await loadImageWithRetry(resolveUrl(meta.image));
        atlases[name] = { ...meta, img };
        bump();
      } catch (err) {
        loadErrors.push(err.message);
        bump();
        bump();
      }
    })
  );

  // Load all stage environments in parallel
  await Promise.all(
    envKeys.map(async (key) => {
      try {
        const img = await loadImageWithRetry(resolveUrl(envManifest[key].src));
        envImages[key] = img;
      } catch (err) {
        loadErrors.push(err.message);
      } finally {
        bump();
      }
    })
  );

  return { errors: [...loadErrors] };
}
