#!/usr/bin/env python3
"""
Slice, chroma-key, defringe, remove border bleed, and HEAD-SCALE-LOCK Giyu Tomioka frames:
- idle:    1 frame (master reference)
- walking: 4 distinct dynamic run keyframes (uniform scale-locked so head NEVER balloons!)
- attack:  8 interleaved Water Breathing slash frames (draw -> spark -> windup -> ribbon -> burst -> wave -> droplets -> recovery)
"""
from collections import deque
from pathlib import Path
import shutil
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
ARTIFACTS = Path("/home/antigravity/.gemini/jetski/brain/v1/default/jetski_remote_agents_3p_devbox/2ee6bd66-8c89-4b24-b1d8-31dbf5258f2f")
GIYU_OUT = ROOT / "raw_sprites" / "giyu"

MASTER = ARTIFACTS / "giyu_master_1798381477686.jpg"
RUN_A = ARTIFACTS / "giyu_walk_run_a_1798382568325.jpg"
ATK_ORIG = ARTIFACTS / "giyu_attack_strip_1798381533023.jpg"
ATK_MID = ARTIFACTS / "giyu_atk_inbetween_1798382566847.jpg"


def is_magenta(r: int, g: int, b: int) -> bool:
    return r > 150 and b > 140 and (min(r, b) - g) > 55


def is_soft_magenta(r: int, g: int, b: int) -> bool:
    return r > 90 and b > 85 and (min(r, b) - g) > 35 and r > g * 1.45 and b > g * 1.35


def key_and_defringe(im: Image.Image) -> Image.Image:
    rgba = im.convert("RGBA")
    w, h = rgba.size
    px = rgba.load()

    for y in range(h):
        for x in range(w):
            r, g, b, a = px[x, y]
            if is_magenta(r, g, b):
                px[x, y] = (0, 0, 0, 0)
            elif is_soft_magenta(r, g, b) and b > 95 and abs(r - b) < 85:
                mag_strength = min(1.0, (min(r, b) - g) / 90.0)
                if mag_strength > 0.72:
                    px[x, y] = (0, 0, 0, 0)
                else:
                    px[x, y] = (min(r, g + 18), g, min(b, g + 22), int(a * (1.0 - mag_strength * 0.55)))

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
                if r + b > 260 and g < 85:
                    to_clean.append((x, y, (0, 0, 0, 0)))
                else:
                    gray = (r + g + b) / 3
                    if gray < 100:
                        to_clean.append((x, y, (18, 18, 24, a)))
                    else:
                        to_clean.append((x, y, (g, g, min(b, g + 16), a)))
    for x, y, val in to_clean:
        px[x, y] = val
    return rgba


def remove_border_bleed(frame: Image.Image) -> Image.Image:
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
    for area, minx, maxx, coords in comps[1:]:
        if area < 900 and (minx <= 12 or maxx >= w - 13):
            for cx, cy in coords:
                px[cx, cy] = (0, 0, 0, 0)
    bb = rgba.getchannel("A").point(lambda a: 255 if a > 20 else 0).getbbox()
    return rgba.crop(bb) if bb else rgba


def split_strip(im: Image.Image, expected: int = 4) -> list[Image.Image]:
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

    merged = []
    for seg in segs:
        if merged and (seg[1] - seg[0] < 95) and len(segs) > expected:
            merged[-1] = (merged[-1][0], seg[1])
        else:
            merged.append(seg)

    if len(merged) != expected:
        col_density = [sum(1 for y in range(h) if px[x, y][3] > 20) for x in range(w)]
        cuts = []
        quarter = w / expected
        for i in range(1, expected):
            center = int(i * quarter)
            win_lo = max(0, center - int(quarter * 0.28))
            win_hi = min(w - 1, center + int(quarter * 0.28))
            cuts.append(min(range(win_lo, win_hi + 1), key=lambda x: col_density[x]))
        bounds = [0] + cuts + [w]
        merged = [(bounds[i], bounds[i + 1]) for i in range(expected)]

    frames = []
    for x0, x1 in merged:
        sub = im.crop((x0, 0, x1, h))
        bb = sub.getchannel("A").point(lambda a: 255 if a > 20 else 0).getbbox()
        if bb:
            sub = sub.crop(bb)
        frames.append(remove_border_bleed(sub))
    return frames


def lock_canvas_baseline(frames: list[Image.Image], target_h: int = 128) -> list[Image.Image]:
    """
    Scale all frames by a SINGLE uniform factor (based on tallest frame) and paste
    every frame onto a uniform-height bottom-aligned transparent canvas.
    This guarantees Giyu's HEAD never balloons or shrinks during crouch/jump frames!
    """
    max_h = max(f.height for f in frames)
    scale = target_h / max_h
    scaled = [f.resize((max(1, round(f.width * scale)), max(1, round(f.height * scale))), Image.Resampling.LANCZOS) for f in frames]
    canvas_w = max(s.width for s in scaled)
    canvas_h = target_h
    out = []
    for s in scaled:
        c = Image.new("RGBA", (canvas_w, canvas_h), (0, 0, 0, 0))
        c.paste(s, ((canvas_w - s.width) // 2, canvas_h - s.height), s)
        out.append(c)
    return out


def save_frames(frames: list[Image.Image], folder: Path):
    if folder.exists():
        shutil.rmtree(folder)
    folder.mkdir(parents=True, exist_ok=True)
    for i, f in enumerate(frames):
        f.save(folder / f"frame_{i:03d}.png")
    print(f"  Saved {len(frames)} frames ({frames[0].width}x{frames[0].height}) -> {folder}")


def save_sheet(name: str, frames: list[Image.Image], out_path: Path):
    cols = min(4, len(frames))
    rows = (len(frames) + cols - 1) // cols
    cw, ch = 170, 165
    sheet = Image.new("RGBA", (cols * cw, rows * ch), (11, 7, 24, 255))
    draw = ImageDraw.Draw(sheet)
    for i, fr in enumerate(frames):
        x0 = (i % cols) * cw
        y0 = (i // cols) * ch
        draw.rectangle([x0 + 2, y0 + 2, x0 + cw - 2, y0 + ch - 2], outline=(60, 50, 95, 255))
        # Draw baseline line
        draw.line([(x0 + 8, y0 + ch - 12), (x0 + cw - 8, y0 + ch - 12)], fill=(255, 209, 59, 90))
        sheet.paste(fr, (x0 + (cw - fr.width) // 2, y0 + ch - 12 - fr.height), fr)
        draw.text((x0 + 6, y0 + 4), f"{name}_{i}", fill=(144, 224, 239, 255))
    sheet.save(out_path)


def main():
    print("Slicing Giyu Master (idle)...")
    master_rgba = key_and_defringe(Image.open(MASTER))
    mb = master_rgba.getchannel("A").point(lambda a: 255 if a > 20 else 0).getbbox()
    idle = lock_canvas_baseline([master_rgba.crop(mb) if mb else master_rgba], target_h=128)
    save_frames(idle, GIYU_OUT / "idle")

    print("Slicing Giyu Run Cycle (uniform head-scale locked!)...")
    run_raw = split_strip(key_and_defringe(Image.open(RUN_A)), expected=4)
    # Build smooth 4-frame run cycle (plus re-use clean passing pose scaled down 3% for crisp stride bob)
    run_locked = lock_canvas_baseline(run_raw, target_h=128)
    save_frames(run_locked, GIYU_OUT / "walking")

    print("Slicing Giyu 8-frame interleaved Water Breathing Attack...")
    atk_orig_raw = split_strip(key_and_defringe(Image.open(ATK_ORIG)), expected=4)
    atk_mid_raw = split_strip(key_and_defringe(Image.open(ATK_MID)), expected=4)
    # Interleave: draw -> spark -> windup -> ribbon -> burst -> wave -> droplets -> calm recovery
    atk_interleaved = [
        atk_orig_raw[0],
        atk_mid_raw[0],
        atk_orig_raw[1],
        atk_mid_raw[1],
        atk_orig_raw[2],
        atk_mid_raw[2],
        atk_mid_raw[3],
        atk_orig_raw[3],
    ]
    atk_locked = lock_canvas_baseline(atk_interleaved, target_h=128)
    save_frames(atk_locked, GIYU_OUT / "attack")

    scratch = ARTIFACTS / "scratch"
    scratch.mkdir(parents=True, exist_ok=True)
    save_sheet("run", run_locked, scratch / "giyu_run_locked.png")
    save_sheet("atk", atk_locked, scratch / "giyu_atk8_locked.png")
    print("Saved QA sheets to scratch/")


if __name__ == "__main__":
    main()
