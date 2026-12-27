# Akari's Birthday Rescue Mission — 2D Anime Action RPG

A mobile-first, notch-safe, full-screen 2D action platformer RPG built with **React 19**, **Vite 8**, **HTML5 Canvas**, and **Web Audio API**.

Live site (GitHub Pages `main:/docs`): **https://trinno112.github.io/anime-rescue/**

---

## Highlights (M15–M20 Upgrade)

- **43× Faster Asset Loading (~0.44 MB total game data)**
  - Offline Python packer ([`scripts/pack_assets.py`](scripts/pack_assets.py)) flood-fill keys backgrounds, tightly alpha-crops every frame, resizes oversized sprites, and shelf-packs all characters, monsters, bosses, FX, and gems into **4 WebP sprite-sheet atlases** (`akari.webp`, `companions.webp`, `enemies.webp`, `fx.webp`) plus **19 lossless WebP environment layers** under `public/game/`.
  - All URLs are space-free and preloaded upfront with retry + `img.decode()` via [`src/game/atlasLoader.js`](src/game/atlasLoader.js).
  - Eliminated runtime CPU `getImageData()` pixel scanning and lazy-loads `Twelve_Candles_Burning.mp3` **only** when entering the Victory screen (with instant Web Audio fallback).
- **True Full-Screen Smartphone Support & Notch Safety**
  - `viewport-fit=cover`, `user-scalable=no`, web-app fullscreen meta tags, and [`public/manifest.webmanifest`](public/manifest.webmanifest) (`display: fullscreen`, `orientation: landscape`).
  - Edge-to-edge `100dvw × 100dvh` fixed layout with CSS `env(safe-area-inset-*)` so corner HUD and touch buttons stay clear of notches, Dynamic Island, and gesture bars.
  - Dynamic virtual canvas width (`VIEW_H = 500`, `viewW` scaled to phone aspect ratio `1.36–2.38`, e.g., `1110×500` on 20:9 phones) — zero black bars, zero scrollbars, crisp DPR scaling, and `ResizeObserver`-backed redraws.
  - Multi-touch pointer-capture gamepad (`◀`, `▶`, `SP` with radial cooldown ring, `HIT`, `JUMP`) that never sticks when thumbs slide off.
- **Classic Character-Select Carousel Front Page**
  - Live animated WebP atlas previews of **Akari**, **Muichiro**, **Chuuya**, **Yuta**, and **Giyu** with tap-to-slash attack preview, kanji badges, stat bars, Best Score pill, Fullscreen toggle, and 4-stage selector with stars & unlock persistence.
- **4 Distinct Stages, 9 Monster Types, 3 Mini-Bosses & 2-Phase Final Boss**
  - Decoupled fixed-timestep (`60 Hz`) physics engine ([`src/game/gameEngine.js`](src/game/gameEngine.js)) with coyote time, combo multiplier, floating combat text, collectible gems, HP potions, shrine checkpoints, active Companion Special bursts, and `localStorage` saves.
- **Preserved Birthday Victory Screen**
  - Keeps Trinno's personal birthday message, ally wishes, signature font pairings (`Cinzel Decorative`, `Press Start 2P`, `Yuji Syuku`, `Caveat`, `Bebas Neue`), lazy-loaded `Twelve_Candles_Burning.mp3`, and the **`V`** developer shortcut.

---

## Stages, Companions & Bosses

| Stage | Theme | Companion Rescued | Regular Enemies | Guardian / Boss |
| :--- | :--- | :--- | :--- | :--- |
| **01 — Night Town** | Midnight rooftops & gothic stone | **Muichiro Tokito** (Double Jump + Mist Cyclone) | Hellhound, Crow, Fire Skull | **Terrible Knight** (Mini-Boss) |
| **02 — Haunted Forest** | Misty pines & mossy bridges | **Chuuya Nakahara** (Gravity Float + Gravity Crush) | Mutant Toad, Werewolf, Ghost | **Ancient Ogre** (Mini-Boss) |
| **03 — Old Dark Castle** | Stained-glass cathedral halls | **Yuta Okkotsu** (Piercing Cursed Wave Slash) | Ghost, Nightmare, Flying Eye Demon | **Grim Reaper / Death** (Mini-Boss) |
| **04 — Lava Depths** | Molten caverns & volcano core | **Giyu Tomioka** (Water Shield / Dead Calm) | Hellhound, Fire Skull, Hell Beast, Nightmare, Eye Demon | **Shadow Demon Overlord** (2-Phase + **Fire Dragon** summon) |

---

## Controls

| Action | Mobile Touch | Keyboard |
| :--- | :--- | :--- |
| Move | `◀` / `▶` | `A`/`D` or `←`/`→` |
| Jump / Double Jump | `▲ JUMP` | `Space`, `W`, or `↑` |
| Katana Slash / Break Cage | `⚔ HIT` | `X` or `J` |
| Companion Special Burst | `✦ SP` | `C`, `K`, or `Shift` |
| Pause / Resume | `❚❚` (top-right) | `Esc` or `P` |
| Fullscreen Toggle | `⤢` / `⤡` (top-right) | `F` |
| Mute / Unmute | `♪` / `🔇` (top-right) | — |
| **Dev Shortcut: Victory Screen** | — | **`V`** |
| **Dev Shortcut: Jump to Stage** | — | Append `?stage=1` .. `?stage=4` to URL |

Double-tapping **Akari** during gameplay still triggers her heroic pose easter egg.

---

## Project Structure

```text
anime-rescue/
├── index.html                  # viewport-fit=cover + fullscreen meta + manifest link
├── vite.config.js              # base: '/anime-rescue/', outDir: 'docs'
├── scripts/
│   └── pack_assets.py          # Offline WebP sprite-sheet & environment optimizer
├── raw_sprites/                # Source character PNG frames (not bundled into docs/)
├── Legacy Collection/          # Source Gothicvania monster, FX, gem & env packs
├── public/
│   ├── manifest.webmanifest    # Fullscreen landscape PWA manifest
│   ├── favicon.svg
│   ├── Twelve_Candles_Burning.mp3  # Lazy-loaded on Victory screen only
│   └── game/                   # Optimized 0.44 MB runtime assets
│       ├── akari.webp + .json
│       ├── companions.webp + .json
│       ├── enemies.webp + .json
│       ├── fx.webp + .json
│       ├── env.json
│       └── env/*.webp          # All 4 stage parallax layers & tilesets
├── docs/                       # Production build served by GitHub Pages
└── src/
    ├── App.jsx                 # App state machine, preload, modals, Victory screen
    ├── App.css                 # Full-bleed safe-area-aware responsive styles
    ├── index.css               # Root viewport lock & design tokens
    ├── components/
    │   ├── StartCarousel.jsx   # Animated character-select carousel & stage picker
    │   ├── HUD.jsx             # Minimal floating corner HUD + boss bar
    │   └── MobileControls.jsx  # Pointer-capture multi-touch gamepad + SP ring
    └── game/
        ├── atlasLoader.js      # Retry-enabled WebP atlas loader + UI sprite preview
        ├── levelsConfig.js     # Characters, enemy stats, and all 4 stages
        ├── gameEngine.js       # Fixed-timestep 60Hz loop, AI, bosses, combat, camera
        ├── environmentRenderer.js  # Parallax, stage tilesets, checkpoints, gates, cages
        ├── companionRenderer.js    # Trailing party renderer & lore auras
        ├── cutsceneRenderer.js     # Companion rescue attack showcase & dialogue card
        ├── particleEngine.js       # Capped particles, FX animations, floating texts
        ├── soundSynth.js           # Web Audio SFX, stage BGM, lazy Victory MP3
        └── saveSystem.js           # localStorage best score, stars & stage unlocks
```

---

## Development & Re-Packing Assets

```bash
# Install dependencies
npm ci

# Start local dev server
npm run dev

# Re-pack WebP sprite sheets after adding/updating art in raw_sprites/ or Legacy Collection/
python3 scripts/pack_assets.py

# Build production bundle into docs/ (for GitHub Pages)
npm run build
```

## Deployment

GitHub Pages is configured to serve **`main` → `/docs`**. Running `npm run build` refreshes `docs/`. [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml) is also aligned to deploy `folder: docs`.

## Commit Convention

Commits follow the repository's **M-series** format (`M14`, `M15: ...`, `M16: ...`, etc.) describing what was added, fixed, or removed.
