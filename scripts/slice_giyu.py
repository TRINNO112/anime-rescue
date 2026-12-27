#!/usr/bin/env python3
"""Slice magenta-screen Giyu Tomioka sprite strips into clean, defringed RGBA PNG frames."""
from pathlib import Path
from PIL import Image, ImageDraw
import shutil

ROOT = Path(__file__).resolve().parent.parent
ARTIFACTS = Path("/home/antigravity/.gemini/jetski/brain/v1/default/jetski_remote_agents_3p_devbox/2ee6bd66-8c89-4b24-b1d8-31dbf5258f2f")
GIYU_OUT = ROOT / "raw_sprites" / "giyu"

MASTER = ARTIFACTS / "giyu_master_1798381477686.jpg"
WALK = ARTIFACTS / "giyu_walk_strip_1798381530479.jpg"
ATTACK = ARTIFACTS / "giyu_attack_strip_1798381533023.jpg"


def is_magenta(r: int, g: int, b: int) -> bool:
    """Detect pure chroma magenta background (and JPEG-compressed magenta edge tint)."""
    return r > 150 and b > 140 and (min(r, b) - g) > 55


def is_soft_magenta(r: int, g: int, b: int) -> bool:
    """Catch softer JPEG edge bleed around black outlines & cyan water swirls."""
    return r > 90 and b > 85 and (min(r, b) - g) > 35 and r > g * 1.45 and b > g * 1.35


def key_and_defringe(im: Image.Image) -> Image.Image:
    rgba = im.convert("RGBA")
    w, h = rgba.size
    px = rgba.load()

    # Pass 1: Remove magenta background everywhere (safe: Giyu has zero magenta on outfit)
    # Note: slight exception for maroon haori (maroon has low blue < 100 and r >> b)
    for y in range(h):
        for x in range(w):
            r, g, b, a = px[x, y]
            if is_magenta(r, g, b):
                px[x, y] = (0, 0, 0, 0)
            elif is_soft_magenta(r, g, b) and b > 95 and abs(r - b) < 85:
                # Feather alpha slightly if very close to magenta, else despill
                mag_strength = min(1.0, (min(r, b) - g) / 90.0)
                if mag_strength > 0.72:
                    px[x, y] = (0, 0, 0, 0)
                else:
                    # Clamp r and b down toward green/neutral to kill pink fringe
                    ng = g
                    px[x, y] = (min(r, ng + 18), ng, min(b, ng + 22), int(a * (1.0 - mag_strength * 0.55)))

    # Pass 2: One-pixel halo cleanup on opaque pixels touching transparency with reddish-purple tint
    to_clean = []
    for y in range(1, h - 1):
        for x in range(1, w - 1):
            r, g, b, a = px[x, y]
            if a == 0:
                continue
            touches_trans = (
                px[x - 1, y][3] == 0
                or px[x + 1, y][3] == 0
                or px[x, y - 1][3] == 0
                or px[x, y + 1][3] == 0
            )
            if touches_trans and (b - g) > 18 and (r - g) > 18 and b > 65:
                # Kill purple/magenta fringe pixel
                if r + b > 260 and g < 85:
                    to_clean.append((x, y, (0, 0, 0, 0)))
                else:
                    gray = int((r + g + b) / 3)
                    # Darken toward outline black if dark edge
                    if gray < 100:
                        to_clean.append((x, y, (18, 18, 24, a)))
                    else:
                        to_clean.append((x, y, (g, g, min(b, g + 16), a)))
    for x, y, val in to_clean:
        px[x, y] = val

    return rgba


def split_strip(im: Image.Image, expected: int = 4) -> list[Image.Image]:
    """Split a horizontal RGBA strip into individual frame crops via blank vertical gaps."""
    w, h = im.size
    px = im.load()
    col_has = [any(px[x, y][3] > 20 for y in range(h)) for x in range(w)]

    segs = []
    in_seg = False
    start = 0
    for x, has in enumerate(col_has):
        if has and not in_seg:
            in_seg = True
            start = x
        elif not has and in_seg:
            in_seg = False
            if x - start > 18:
                segs.append((start, x))
    if in_seg and w - start > 18:
        segs.append((start, w))

    # Merge only tiny stray sparks (< 95px) with closest neighbor
    merged = []
    for seg in segs:
        if merged and (seg[1] - seg[0] < 95) and len(segs) > expected:
            merged[-1] = (merged[-1][0], seg[1])
        else:
            merged.append(seg)

    # Fallback: if two adjacent figures barely touched by a few pixels, slice at the 3 sparsest valleys
    if len(merged) != expected:
        print(f"  Using valley fallback (raw={len(segs)}, merged={len(merged)})")
        col_density = [sum(1 for y in range(h) if px[x, y][3] > 20) for x in range(w)]
        cuts = []
        quarter = w / expected
        for i in range(1, expected):
            center = int(i * quarter)
            win_lo = max(0, center - int(quarter * 0.28))
            win_hi = min(w - 1, center + int(quarter * 0.28))
            cut_x = min(range(win_lo, win_hi + 1), key=lambda x: col_density[x])
            cuts.append(cut_x)
        bounds = [0] + cuts + [w]
        merged = [(bounds[i], bounds[i + 1]) for i in range(expected)]

    print(f"  Detected {len(merged)} frame segments (raw {len(segs)}): {merged}")
    frames = []
    for x0, x1 in merged:
        sub = im.crop((x0, 0, x1, h))
        alpha_mask = sub.getchannel("A").point(lambda a: 255 if a > 20 else 0)
        bb = alpha_mask.getbbox()
        if bb:
            sub = sub.crop(bb)
        frames.append(sub)
    return frames


def remove_border_bleed(frame: Image.Image) -> Image.Image:
    """Remove tiny disconnected neighbor-frame specks sitting near left/right crop edges."""
    from collections import deque
    rgba = frame.copy()
    w, h = rgba.size
    px = rgba.load()
    visited = bytearray(w * h)
    comps = []
    for y in range(h):
        for x in range(w):
            if px[x, y][3] <= 20 or visited[y * w + x]:
                continue
            q = deque([(x, y)])
            visited[y * w + x] = 1
            coords = []
            minx = maxx = x
            while q:
                cx, cy = q.popleft()
                coords.append((cx, cy))
                if cx < minx: minx = cx
                if cx > maxx: maxx = cx
                for nx, ny in ((cx - 1, cy), (cx + 1, cy), (cx, cy - 1), (cx, cy + 1)):
                    if 0 <= nx < w and 0 <= ny < h and not visited[ny * w + nx] and px[nx, ny][3] > 20:
                        visited[ny * w + nx] = 1
                        q.append((nx, ny))
            comps.append((len(coords), minx, maxx, coords))
    if not comps:
        return rgba
    comps.sort(key=lambda c: -c[0])
    # Remove any small island (< 900px) that touches the left/right 12px margin (neighbor bleed)
    for area, minx, maxx, coords in comps[1:]:
        if area < 900 and (minx <= 12 or maxx >= w - 13):
            for cx, cy in coords:
                px[cx, cy] = (0, 0, 0, 0)
    bb = rgba.getchannel("A").point(lambda a: 255 if a > 20 else 0).getbbox()
    return rgba.crop(bb) if bb else rgba


def save_frames(frames: list[Image.Image], folder: Path):
    if folder.exists():
        shutil.rmtree(folder)
    folder.mkdir(parents=True, exist_ok=True)
    for i, f in enumerate(frames):
        f.save(folder / f"frame_{i:03d}.png")
    print(f"  Saved {len(frames)} frames -> {folder}")


def main():
    print("Slicing Giyu Master (idle)...")
    master_rgba = key_and_defringe(Image.open(MASTER))
    mb = master_rgba.getchannel("A").point(lambda a: 255 if a > 20 else 0).getbbox()
    idle_frame = master_rgba.crop(mb) if mb else master_rgba
    save_frames([idle_frame], GIYU_OUT / "idle")

    print("Slicing Giyu Walk strip...")
    walk_frames = [remove_border_bleed(f) for f in split_strip(key_and_defringe(Image.open(WALK)), expected=4)]
    save_frames(walk_frames, GIYU_OUT / "walking")

    print("Slicing Giyu Attack strip...")
    atk_frames = [remove_border_bleed(f) for f in split_strip(key_and_defringe(Image.open(ATTACK)), expected=4)]
    save_frames(atk_frames, GIYU_OUT / "attack")

    # Remove old obsolete low-res jump folder so repo stays clean
    old_jump = GIYU_OUT / "jump"
    if old_jump.exists():
        shutil.rmtree(old_jump)

    # Generate dark-background QA contact sheet to inspect edges/halos
    all_f = [("idle", idle_frame)] + [(f"walk_{i}", f) for i, f in enumerate(walk_frames)] + [(f"atk_{i}", f) for i, f in enumerate(atk_frames)]
    cw, ch = 170, 175
    cols = 5
    rows = (len(all_f) + cols - 1) // cols
    sheet = Image.new("RGBA", (cols * cw, rows * ch), (11, 7, 24, 255))
    draw = ImageDraw.Draw(sheet)
    for idx, (label, fr) in enumerate(all_f):
        x0 = (idx % cols) * cw
        y0 = (idx // cols) * ch
        draw.rectangle([x0 + 2, y0 + 2, x0 + cw - 2, y0 + ch - 2], outline=(60, 50, 95, 255))
        copy = fr.copy()
        copy.thumbnail((cw - 16, ch - 30), Image.Resampling.LANCZOS)
        sheet.paste(copy, (x0 + (cw - copy.width) // 2, y0 + ch - 8 - copy.height), copy)
        draw.text((x0 + 6, y0 + 5), f"{label} ({fr.width}x{fr.height})", fill=(144, 224, 239, 255))

    scratch = ARTIFACTS / "scratch"
    scratch.mkdir(parents=True, exist_ok=True)
    sheet.save(scratch / "giyu_defringe_check.png")
    print("Saved giyu_defringe_check.png")


if __name__ == "__main__":
    main()
