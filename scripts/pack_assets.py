#!/usr/bin/env python3
"""
Offline asset optimization & sprite-sheet atlas packer for Anime Rescue RPG.

Packs Akari, companions, all enemies/bosses, gems, and FX into tightly cropped,
padded WebP atlases with JSON frame manifests under public/game/, and converts
all 4 stage environment backgrounds/tilesets into lossless WebP files with
URL-safe names (zero spaces).
"""
from __future__ import annotations

import json
import os
import re
from collections import deque
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
PUBLIC = ROOT / "public"
OUT = PUBLIC / "game"
ENV_OUT = OUT / "env"
LEGACY = ROOT / "Legacy Collection" / "Assets"
LEGACY_GV = LEGACY / "Gothicvania"
PUBLIC_LEGACY = PUBLIC / "assets" / "legacy" / "Legacy Collection" / "Assets" / "Gothicvania"

PAD = 2  # pixel gutter between packed sprites to avoid linear-filter bleed


def nat_key(path: Path):
    return [int(t) if t.isdigit() else t.lower() for t in re.split(r"(\d+)", path.name)]


def list_frames(directory: Path, prefix: str = "") -> list[Path]:
    if not directory.exists():
        raise FileNotFoundError(f"Missing frame dir: {directory}")
    files = sorted(
        (p for p in directory.iterdir() if p.is_file() and p.suffix.lower() == ".png" and p.name.startswith(prefix)),
        key=nat_key,
    )
    if not files:
        raise FileNotFoundError(f"No PNG frames in {directory} (prefix={prefix!r})")
    return files


def key_border_background(im: Image.Image) -> Image.Image:
    """Flood-fill remove solid white or green screen backgrounds touching edges."""
    rgba = im.convert("RGBA")
    w, h = rgba.size
    px = rgba.load()

    r0, g0, b0, a0 = px[0, 0]
    is_white = a0 > 200 and r0 > 225 and g0 > 225 and b0 > 225
    is_green = a0 > 200 and g0 > 60 and r0 < 70 and b0 < 70
    if not (is_white or is_green):
        return rgba

    def matches(r, g, b, a):
        if a == 0:
            return False
        if is_white:
            return r > 215 and g > 215 and b > 215
        return g > 60 and r < 70 and b < 70

    visited = bytearray(w * h)
    q = deque()
    for x in range(w):
        for y in (0, h - 1):
            if matches(*px[x, y]):
                q.append((x, y))
                visited[y * w + x] = 1
    for y in range(h):
        for x in (0, w - 1):
            idx = y * w + x
            if not visited[idx] and matches(*px[x, y]):
                q.append((x, y))
                visited[idx] = 1

    while q:
        x, y = q.popleft()
        px[x, y] = (0, 0, 0, 0)
        for nx, ny in ((x - 1, y), (x + 1, y), (x, y - 1), (x, y + 1)):
            if 0 <= nx < w and 0 <= ny < h:
                idx = ny * w + nx
                if not visited[idx] and matches(*px[nx, ny]):
                    visited[idx] = 1
                    q.append((nx, ny))
    return rgba


def crop_and_resize(im: Image.Image, max_h: int | None = None, pixel_art: bool = False) -> Image.Image:
    im = key_border_background(im)
    # Remove near-invisible dust pixels (alpha <= 15) before bbox crop
    rgba = im.copy()
    alpha = rgba.getchannel("A")
    mask = alpha.point(lambda a: 255 if a > 15 else 0)
    bbox = mask.getbbox()
    if bbox:
        rgba = rgba.crop(bbox)
    if max_h and rgba.height > max_h:
        ratio = max_h / rgba.height
        new_w = max(1, round(rgba.width * ratio))
        resample = Image.Resampling.NEAREST if pixel_art else Image.Resampling.LANCZOS
        rgba = rgba.resize((new_w, max_h), resample)
    return rgba


def dedupe_frames(frames: list[Image.Image], max_frames: int | None = None) -> list[Image.Image]:
    if not max_frames or len(frames) <= max_frames:
        return frames
    # Evenly sample frames to keep smooth motion while dramatically shrinking atlas size
    return [frames[round(i * (len(frames) - 1) / (max_frames - 1))] for i in range(max_frames)]


def akari_boot_anchor(im: Image.Image) -> float:
    """Measure horizontal center of Akari's indigo/violet boots so her crimson/silver sword tip never pulls the ring off-center."""
    rgba = im.convert("RGBA")
    w, h = rgba.size
    px = rgba.load()
    xs_boot = [
        x
        for y in range(int(h * 0.68), h)
        for x in range(w)
        if px[x, y][3] > 25 and px[x, y][2] > px[x, y][0] + 6 and px[x, y][2] > px[x, y][1] + 12 and px[x, y][2] > 45
    ]
    if len(xs_boot) >= 16:
        return round(max(0.14, min(0.86, (sum(xs_boot) / len(xs_boot)) / max(1, w))), 3)
    y_lo = int(h * 0.82)
    xs = [x for y in range(y_lo, h) for x in range(w) if px[x, y][3] > 25]
    return round(max(0.14, min(0.86, (sum(xs) / len(xs)) / max(1, w))), 3) if xs else 0.5


def pack_atlas(
    named_groups: dict[str, list[Image.Image]],
    out_image: Path,
    out_json: Path,
    max_width: int = 1536,
    lossless: bool = True,
    quality: int = 88,
    meta_extra: dict | None = None,
    anchor_fn=None,
) -> dict:
    """Shelf-pack all named frame lists into a single padded WebP sprite sheet."""
    items = []
    for group_name, imgs in named_groups.items():
        for idx, im in enumerate(imgs):
            items.append((group_name, idx, im))

    # Sort tallest first for compact shelf packing
    items.sort(key=lambda t: (-t[2].height, -t[2].width))

    # Try tightening max_width so atlas stays roughly square and mobile GPU-friendly (<2048px)
    placements = []
    x = PAD
    y = PAD
    row_h = 0
    used_w = 0
    for group_name, idx, im in items:
        w, h = im.size
        if x + w + PAD > max_width and x > PAD:
            x = PAD
            y += row_h + PAD
            row_h = 0
        placements.append((group_name, idx, x, y, w, h, im))
        x += w + PAD
        used_w = max(used_w, x)
        row_h = max(row_h, h)
    total_h = y + row_h + PAD
    total_w = max(1, used_w)

    sheet = Image.new("RGBA", (total_w, total_h), (0, 0, 0, 0))
    frames_meta: dict[str, list[dict]] = {k: [None] * len(v) for k, v in named_groups.items()}
    for group_name, idx, px, py, w, h, im in placements:
        sheet.paste(im, (px, py), im)
        if anchor_fn is not None:
            ax = anchor_fn(im)
        else:
            # Measure horizontal centroid of the bottom 18% opaque pixels (actual feet!)
            alpha = im.getchannel("A")
            apx = alpha.load()
            y_lo = int(h * 0.82)
            xs = [x for y in range(y_lo, h) for x in range(w) if apx[x, y] > 25]
            ax = round(max(0.14, min(0.86, (sum(xs) / len(xs)) / max(1, w))), 3) if xs else 0.5
        frames_meta[group_name][idx] = {"x": px, "y": py, "w": w, "h": h, "ax": ax}

    out_image.parent.mkdir(parents=True, exist_ok=True)
    save_kwargs = {"format": "WEBP", "lossless": lossless, "method": 6}
    if not lossless:
        save_kwargs["quality"] = quality
    sheet.save(out_image, **save_kwargs)

    manifest = {
        "image": f"game/{out_image.name}",
        "width": total_w,
        "height": total_h,
        "frames": frames_meta,
    }
    if meta_extra:
        manifest.update(meta_extra)
    out_json.write_text(json.dumps(manifest, separators=(",", ":")))

    kb = out_image.stat().st_size / 1024
    print(f"  PACKED {out_image.name}: {total_w}x{total_h} ({len(items)} frames) -> {kb:.1f} KB")
    return manifest


def extract_gems_row(sheet_path: Path) -> dict[str, list[Image.Image]]:
    """Slice the 6 colored gem animation strips from gems-spritesheet.png."""
    im = Image.open(sheet_path).convert("RGBA")
    # Inspect non-empty bounding columns/rows on the top strip (first 64px height)
    strip = im.crop((0, 0, im.width, 64))
    w, h = strip.size
    px = strip.load()
    # Find horizontal segments separated by blank transparent columns
    col_has_px = [any(px[x, y][3] > 20 for y in range(h)) for x in range(w)]
    colors = ["emerald", "amber", "ruby", "topaz", "amethyst", "sapphire"]
    groups = []
    in_seg = False
    start = 0
    for x, has in enumerate(col_has_px):
        if has and not in_seg:
            in_seg = True
            start = x
        elif not has and in_seg:
            in_seg = False
            groups.append((start, x))
    if in_seg:
        groups.append((start, w))

    # Group contiguous gems spaced < 12px apart into 6 color clusters
    clusters = []
    for seg in groups:
        if not clusters or seg[0] - clusters[-1][-1][1] > 10:
            clusters.append([seg])
        else:
            clusters[-1].append(seg)

    out = {}
    for c_idx, name in enumerate(colors):
        if c_idx >= len(clusters):
            break
        frames = []
        for x0, x1 in clusters[c_idx]:
            sub = strip.crop((x0, 0, x1, h))
            bb = sub.getbbox()
            if bb:
                sub = sub.crop(bb)
            frames.append(sub)
        if frames:
            out[f"gem_{name}"] = frames
    return out


def save_env_webp(src: Path, dest_name: str, trim_alpha: bool = False) -> tuple[str, int, int]:
    im = Image.open(src).convert("RGBA")
    if trim_alpha:
        bb = im.getbbox()
        if bb:
            im = im.crop(bb)
    dest = ENV_OUT / dest_name
    dest.parent.mkdir(parents=True, exist_ok=True)
    im.save(dest, format="WEBP", lossless=True, method=6)
    kb = dest.stat().st_size / 1024
    print(f"  ENV {dest_name}: {im.width}x{im.height} -> {kb:.1f} KB")
    return f"game/env/{dest_name}", im.width, im.height


def build_akari():
    print("[1/5] Packing Akari...")
    akari_dir = ROOT / "raw_sprites" / "D Type"
    # Curate cohesive frame sets so no pose flickers into unrelated stances:
    # - idle: 000..008 (consistent standing silhouette; drops abrupt A-stance shift in 009..012)
    # - hurt: 139..140 (clean hit recoil stagger; drops midair flip/backwards-sword recovery frames)
    # - victory: 234.png (standing tall facing forward with face clearly visible and both boots planted; drops face-hidden 240/241 and crouch/sprint/floating frames)
    idle_files = list_frames(akari_dir / "idle")[:9]
    hurt_files = list_frames(akari_dir / "hurt_recovery")[:2]
    victory_files = [p for p in list_frames(akari_dir / "heroic_pose") if p.stem == "234"]
    groups = {
        "idle": [crop_and_resize(Image.open(p), max_h=140, pixel_art=True) for p in idle_files],
        "running": [crop_and_resize(Image.open(p), max_h=140, pixel_art=True) for p in list_frames(akari_dir / "running")],
        "jump": [crop_and_resize(Image.open(p), max_h=140, pixel_art=True) for p in list_frames(akari_dir / "jump")],
        "attack": [crop_and_resize(Image.open(p), max_h=140, pixel_art=True) for p in list_frames(akari_dir / "slash_attack_1")],
        "hurt": [crop_and_resize(Image.open(p), max_h=140, pixel_art=True) for p in hurt_files],
        "victory": [crop_and_resize(Image.open(p), max_h=140, pixel_art=True) for p in victory_files],
    }
    return pack_atlas(
        groups, OUT / "akari.webp", OUT / "akari.json",
        max_width=1536, lossless=True, anchor_fn=akari_boot_anchor
    )


def build_companions():
    print("[2/5] Packing Companions...")
    raw_root = ROOT / "raw_sprites"
    specs = {
        "muichiro": {"dir": raw_root / "muichiro", "flipDefault": True, "maxWalk": 12, "maxAtk": 10, "maxH": 128, "pixel": False, "preAligned": False},
        "chuuya": {"dir": raw_root / "chuuya", "flipDefault": True, "maxWalk": 12, "maxAtk": 10, "maxH": 128, "pixel": False, "preAligned": False},
        "yuta": {"dir": raw_root / "yuta", "flipDefault": False, "maxWalk": 12, "maxAtk": 12, "maxH": 128, "pixel": False, "preAligned": False},
        "giyu": {"dir": raw_root / "giyu", "flipDefault": False, "maxWalk": 12, "maxAtk": 14, "maxH": 128, "pixel": False, "preAligned": True},
    }
    groups = {}
    flip_map = {}
    for cid, cfg in specs.items():
        flip_map[cid] = cfg["flipDefault"]
        if cfg["preAligned"]:
            walk_raw = [Image.open(p).convert("RGBA") for p in list_frames(cfg["dir"] / "walking")]
            atk_raw = [Image.open(p).convert("RGBA") for p in list_frames(cfg["dir"] / "attack")]
            groups[f"{cid}_walk"] = dedupe_frames(walk_raw, cfg["maxWalk"])
            groups[f"{cid}_attack"] = dedupe_frames(atk_raw, cfg["maxAtk"])
            if (cfg["dir"] / "idle").exists():
                idle_raw = [Image.open(p).convert("RGBA") for p in list_frames(cfg["dir"] / "idle")]
                groups[f"{cid}_idle"] = dedupe_frames(idle_raw, 8)
        else:
            walk_raw = [crop_and_resize(Image.open(p), max_h=cfg["maxH"], pixel_art=cfg["pixel"]) for p in list_frames(cfg["dir"] / "walking")]
            atk_raw = [crop_and_resize(Image.open(p), max_h=cfg["maxH"], pixel_art=cfg["pixel"]) for p in list_frames(cfg["dir"] / "attack")]
            groups[f"{cid}_walk"] = dedupe_frames(walk_raw, cfg["maxWalk"])
            groups[f"{cid}_attack"] = dedupe_frames(atk_raw, cfg["maxAtk"])
            if (cfg["dir"] / "idle").exists():
                idle_raw = [crop_and_resize(Image.open(p), max_h=cfg["maxH"], pixel_art=cfg["pixel"]) for p in list_frames(cfg["dir"] / "idle")]
                groups[f"{cid}_idle"] = dedupe_frames(idle_raw, 8)
    return pack_atlas(
        groups, OUT / "companions.webp", OUT / "companions.json",
        max_width=1536, lossless=False, quality=86,
        meta_extra={"flipDefault": flip_map}
    )


def build_enemies():
    print("[3/5] Packing Enemies & Bosses...")
    gv = LEGACY_GV / "Characters"
    specs = {
        "hellhound": (gv / "Hell-Hound-Files" / "Sprites" / "Walk", "frame", True, 12),
        "werewolf": (gv / "WereWolf" / "Sprites" / "run", "werewolf-run", False, 6),
        "fireskull": (gv / "Fire-Skull-Files" / "Sprites" / "Fire", "frame", True, 8),
        "crow": (gv / "crow" / "Sprites" / "fly", "crow-fly", True, 2),
        "toad_idle": (gv / "mutant-toad" / "Sprites" / "idle", "mutant-toad-idle", False, 4),
        "toad_jump": (gv / "mutant-toad" / "Sprites" / "jump", "mutant-toad-jump", False, 4),
        "ghost": (gv / "Ghost-Files" / "Sprites" / "Chase", "frame", True, 4),
        "eyedemon": (gv / "flying-eye-demon" / "Sprites", "flying-eye-demon", False, 8),
        "nightmare": (gv / "Nightmare-Files" / "Sprites" / "Run", "frame", True, 3),
        "hellbeast": (gv / "Hell-Beast-Files" / "Idle" / "Sprites", "hell-beast-idle", True, 6),
        "hellbeast_breath": (gv / "Hell-Beast-Files" / "Breath" / "Sprites", "hell-beast-breath", True, 4),
        "knight": (gv / "Terrible Knight" / "Sprites" / "Run", "frame", False, 8),
        "knight_slash": (gv / "Terrible Knight" / "Sprites" / "SwordSlash", "frame", False, 6),
        "ogre": (gv / "Ogre" / "Sprites" / "walk", "ogre-walk", True, 6),
        "ogre_attack": (gv / "Ogre" / "Sprites" / "Attack", "ogre-attack", True, 7),
        "death": (gv / "death" / "Sprites" / "walk", "death-lamp-walk", False, 6),
        "dragon": (gv / "Grotto-escape-2-boss-dragon" / "sprites" / "idle", "_000", True, 6),
        "dragon_breath": (gv / "Grotto-escape-2-boss-dragon" / "sprites" / "breath", "_000", True, 7),
        "demonboss": (gv / "demon-Files" / "Sprites" / "DemonAttackBreath", "frame", True, 12),
        "fireball": (gv / "Hell-Beast-Files" / "Fireball" / "Sprites", "frame", True, 3),
    }
    groups = {}
    flip_map = {}
    for eid, (folder, prefix, flip, max_f) in specs.items():
        flip_map[eid] = flip
        raw = [crop_and_resize(Image.open(p), max_h=140, pixel_art=True) for p in list_frames(folder, prefix)]
        groups[eid] = dedupe_frames(raw, max_f)
    return pack_atlas(
        groups, OUT / "enemies.webp", OUT / "enemies.json",
        max_width=1536, lossless=True,
        meta_extra={"flipDefault": flip_map}
    )


def build_fx():
    print("[4/5] Packing FX & Gems...")
    fx_dir = LEGACY / "Explosions and Magic" / "Grotto-escape-2-FX" / "sprites"
    groups = {
        "enemy_death": [crop_and_resize(Image.open(p), pixel_art=True) for p in list_frames(fx_dir / "enemy-death")],
        "slash_h": [crop_and_resize(Image.open(p), pixel_art=True) for p in list_frames(fx_dir / "slash-horizontal")],
        "slash_c": [crop_and_resize(Image.open(p), pixel_art=True) for p in list_frames(fx_dir / "slash-circular")],
        "energy_field": [crop_and_resize(Image.open(p), pixel_art=True) for p in list_frames(fx_dir / "energy-field")],
        "fire_ball": [crop_and_resize(Image.open(p), pixel_art=True) for p in list_frames(fx_dir / "fire-ball")],
    }
    groups.update(extract_gems_row(LEGACY / "Misc" / "gems" / "spritesheets" / "gems-spritesheet.png"))
    return pack_atlas(groups, OUT / "fx.webp", OUT / "fx.json", max_width=1024, lossless=True)


def build_env():
    print("[5/5] Exporting Stage Environments...")
    env = LEGACY_GV / "Environments"
    assets = {
        # Stage 1: Night Town
        "s1_sky": env / "night-town-background-files" / "layers" / "night-town-background-sky.png",
        "s1_mountains": env / "night-town-background-files" / "layers" / "night-town-background-mountains.png",
        "s1_buildings": env / "night-town-background-files" / "layers" / "night-town-background-far-buildings.png",
        "s1_town": env / "night-town-background-files" / "layers" / "night-town-background-town.png",
        "s1_tiles": env / "Gothic-Castle-Files" / "PNG" / "layers" / "gothic-castle-tileset.png",
        # Stage 2: Haunted Mist Forest
        "s2_back": env / "mist-forest-background" / "layers" / "mist-forest-background-back.png",
        "s2_mid": env / "mist-forest-background" / "layers" / "mist-forest-background-back-trees.png",
        "s2_rocks": env / "mist-forest-background" / "layers" / "mist-forest-background-rocks.png",
        "s2_tree1": env / "HauntedForest" / "Layers" / "Props" / "tree.png",
        "s2_tree2": env / "HauntedForest" / "Layers" / "Props" / "tree-2.png",
        "s2_pillars": env / "HauntedForest" / "Layers" / "Props" / "pillars.png",
        "s2_tiles": env / "mist-forest-background" / "layers" / "mist-forest-background-tiles.png",
        # Stage 3: Old Dark Castle
        "s3_bg": env / "Old-dark-Castle-tileset-Files" / "PNG" / "old-dark-castle-interior-background.png",
        "s3_tiles": env / "Old-dark-Castle-tileset-Files" / "PNG" / "old-dark-castle-interior-tileset.png",
        # Stage 4: Lava Depths & Demon Citadel
        "s4_bg": env / "lava-background" / "PNG" / "background.png",
        "s4_rocks": env / "lava-background" / "PNG" / "middle-rocks.png",
        "s4_lava": env / "lava-background" / "PNG" / "lava-tile.png",
        "s4_caverns_back": env / "caverns-files-web" / "layers" / "back-walls.png",
        "s4_tiles": env / "caverns-files-web" / "layers" / "tiles.png",
    }
    meta = {}
    for key, src in assets.items():
        path_rel, w, h = save_env_webp(src, f"{key}.webp")
        meta[key] = {"src": path_rel, "w": w, "h": h}
    (OUT / "env.json").write_text(json.dumps(meta, separators=(",", ":")))
    return meta


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    build_akari()
    build_companions()
    build_enemies()
    build_fx()
    build_env()

    total_bytes = sum(p.stat().st_size for p in OUT.rglob("*") if p.is_file())
    print(f"\nDONE! Total public/game size: {total_bytes / (1024 * 1024):.2f} MB across {len(list(OUT.rglob('*')))} files/dirs.")


if __name__ == "__main__":
    main()
