#!/usr/bin/env python3
"""
Extract studio-quality Chuuya Nakahara walk (12 frames, seamless 1-cycle loop) and
Gravity Crush kick attack (14 frames, trimmed cleanly around t=11.25..14.75s of the 20s video)
from the uploaded Gemini MP4 videos, removing the bottom-right watermark corner,
chroma-keying #FF00FF + pale magenta floor haze (while preserving orange/crimson/amber fire!),
and union-bbox baseline locking every frame. Pure Pillow + ffmpeg (no numpy required).
"""
from pathlib import Path
import shutil
import subprocess
from PIL import Image, ImageChops, ImageDraw, ImageStat

ROOT = Path(__file__).resolve().parent.parent
WALK_MP4 = ROOT / "gemini_generated_video_7a675d07.mp4"
ATK_MP4 = ROOT / "gemini_generated_video_abf81820.mp4"
CHUUYA_OUT = ROOT / "raw_sprites" / "chuuya"
SCRATCH = Path("/home/antigravity/.gemini/jetski/brain/v1/default/jetski_remote_agents_3p_devbox/2ee6bd66-8c89-4b24-b1d8-31dbf5258f2f/scratch/chu_out")
SCRATCH.mkdir(parents=True, exist_ok=True)


def extract_range(mp4: Path, dest: Path, ss: float = 0.0, duration: float | None = None, fps: int = 24) -> list[Path]:
    if dest.exists():
        shutil.rmtree(dest)
    dest.mkdir(parents=True, exist_ok=True)
    cmd = ["ffmpeg", "-y", "-v", "error"]
    if ss > 0:
        cmd += ["-ss", f"{ss:.3f}"]
    cmd += ["-i", str(mp4)]
    if duration is not None:
        cmd += ["-t", f"{duration:.3f}"]
    cmd += ["-vf", f"fps={fps}", str(dest / "f_%04d.png")]
    subprocess.run(cmd, check=True)
    return sorted(dest.glob("f_*.png"))


def mask_corner_logo_and_key(im: Image.Image) -> Image.Image:
    """Mask bottom-right Gemini sparkle, remove #FF00FF + pink-crimson blend halo, and preserve pure orange/amber/crimson fire."""
    from collections import deque
    rgba = im.convert("RGBA")
    w, h = rgba.size
    clear = Image.new("RGBA", (w - int(w * 0.87), h - int(h * 0.84)), (0, 0, 0, 0))
    rgba.paste(clear, (int(w * 0.87), int(h * 0.84)))

    px = rgba.load()

    def is_bg_or_halo(r, g, b, a):
        if a == 0:
            return False
        # Pure magenta background or desaturated pale-magenta dust haze
        mag_diff = min(r, b) - g
        if r > 125 and b > 105 and mag_diff > 32 and abs(r - b) < 115:
            return True
        if r > 160 and b > 150 and mag_diff > 14 and b > g + 14 and abs(r - b) < 72:
            return True
        # Outer H.264 magenta blended with crimson/dark-red shockwave edges:
        # real orange/amber/crimson fire has b <= g + 18, whereas magenta blend has b >> g!
        if r > 100 and b > g + 26 and r > g + 40 and b > 75:
            return True
        return False

    # Flood-fill remove all border-connected magenta/blend regions
    visited = bytearray(w * h)
    q = deque()
    for x in range(w):
        for y in (0, h - 1):
            if is_bg_or_halo(*px[x, y]):
                visited[y * w + x] = 1
                q.append((x, y))
    for y in range(h):
        for x in (0, w - 1):
            idx = y * w + x
            if not visited[idx] and is_bg_or_halo(*px[x, y]):
                visited[idx] = 1
                q.append((x, y))

    while q:
        x, y = q.popleft()
        px[x, y] = (0, 0, 0, 0)
        for nx, ny in ((x - 1, y), (x + 1, y), (x, y - 1), (x, y + 1)):
            if 0 <= nx < w and 0 <= ny < h:
                idx = ny * w + nx
                if not visited[idx] and is_bg_or_halo(*px[nx, ny]):
                    visited[idx] = 1
                    q.append((nx, ny))

    # Clear enclosed magenta pockets inside the shockwave ring / coat gaps & despill remaining pink fringe
    for y in range(h):
        for x in range(w):
            r, g, b, a = px[x, y]
            if a == 0:
                continue
            if r > 140 and b > 110 and min(r, b) - g > 42 and abs(r - b) < 105:
                px[x, y] = (0, 0, 0, 0)
            elif r > 115 and b > g + 28 and r > g + 45 and b > 82:
                # Softly remove trapped pink-blended halo pockets inside ring embers
                px[x, y] = (0, 0, 0, 0)
            elif b > g + 16 and r > g + 25 and b > 58:
                # Despill thin 1px anti-aliased edge to rich crimson-amber (zero pink!)
                excess = b - (g + 8)
                nb = max(0, min(b, g + 8))
                na = max(0, int(a * max(0.0, 1.0 - excess / 95.0)))
                px[x, y] = (r, g, nb, 0 if na < 28 else na)

    return rgba


def find_global_bbox(frames: list[Image.Image], pad: int = 4) -> tuple[int, int, int, int]:
    minx, miny, maxx, maxy = 10**9, 10**9, -1, -1
    for f in frames:
        bb = f.getchannel("A").point(lambda a: 255 if a > 28 else 0).getbbox()
        if not bb:
            continue
        minx = min(minx, bb[0])
        miny = min(miny, bb[1])
        maxx = max(maxx, bb[2])
        maxy = max(maxy, bb[3])
    w, h = frames[0].size
    return (max(0, minx - pad), max(0, miny - pad), min(w, maxx + pad), min(h, maxy + pad))


def lock_uniform_frames(frames: list[Image.Image], target_h: int = 128) -> list[Image.Image]:
    bbox = find_global_bbox(frames, pad=4)
    cropped = [f.crop(bbox) for f in frames]
    cw, ch = cropped[0].size
    scale = target_h / ch
    tw = max(1, round(cw * scale))
    return [c.resize((tw, target_h), Image.Resampling.LANCZOS) for c in cropped]


def detect_walk_loop(raw_paths: list[Path]) -> list[int]:
    start_idx = 24  # Skip t=0..1s
    thumbs = [Image.open(p).convert("RGB").resize((80, 45)) for p in raw_paths[start_idx : start_idx + 120]]
    ref = thumbs[0]
    best_i, best_diff = 32, 1e9
    for i in range(18, 60):
        diff = ImageChops.difference(thumbs[i], ref)
        score = sum(ImageStat.Stat(diff).mean)
        if score < best_diff:
            best_diff = score
            best_i = i
    print(f"  Walk loop best period: {best_i} frames ({best_i/24:.2f}s), diff={best_diff:.2f}")
    return [start_idx + round(k * best_i / 12) for k in range(12)]


def save_frames(frames: list[Image.Image], folder: Path):
    if folder.exists():
        shutil.rmtree(folder)
    folder.mkdir(parents=True, exist_ok=True)
    for i, f in enumerate(frames):
        f.save(folder / f"frame_{i:03d}.png")
    print(f"  Saved {len(frames)} frames ({frames[0].width}x{frames[0].height}) -> {folder}")


def save_sheet(name: str, frames: list[Image.Image], out_path: Path):
    cols = min(7, len(frames))
    rows = (len(frames) + cols - 1) // cols
    cw = max(120, frames[0].width + 18)
    ch = frames[0].height + 34
    sheet = Image.new("RGBA", (cols * cw, rows * ch), (11, 7, 24, 255))
    draw = ImageDraw.Draw(sheet)
    for i, fr in enumerate(frames):
        x0 = (i % cols) * cw
        y0 = (i // cols) * ch
        draw.rectangle([x0 + 2, y0 + 2, x0 + cw - 2, y0 + ch - 2], outline=(60, 50, 95, 255))
        draw.line([(x0 + 6, y0 + ch - 10), (x0 + cw - 6, y0 + ch - 10)], fill=(251, 133, 0, 125))
        sheet.paste(fr, (x0 + (cw - fr.width) // 2, y0 + ch - 10 - fr.height), fr)
        draw.text((x0 + 6, y0 + 4), f"{name}_{i:02d}", fill=(251, 183, 3, 255))
    sheet.save(out_path)


def main():
    print("[1/3] Extracting Chuuya Walk Video (24fps)...")
    walk_paths = extract_range(WALK_MP4, SCRATCH / "walk24", ss=0.0, duration=None, fps=24)
    walk_idxs = detect_walk_loop(walk_paths)
    print(f"  Selected walk indices: {walk_idxs}")
    walk_keyed = [mask_corner_logo_and_key(Image.open(walk_paths[i])) for i in walk_idxs]
    walk_final = lock_uniform_frames(walk_keyed, target_h=128)
    save_frames(walk_final, CHUUYA_OUT / "walking")
    save_sheet("walk", walk_final, SCRATCH / "chuuya_vid_walk.png")

    print("[2/3] Extracting Chuuya Attack Video (t=10.5..15.5s @ 24fps, picking 14 Gravity Crush frames)...")
    atk_paths = extract_range(ATK_MP4, SCRATCH / "atk_win", ss=10.5, duration=5.0, fps=24)
    # Relative timestamps from t=10.5s matching chuuya_atk_zoom.png
    atk_rel_sec = [
        0.75, 1.00, 1.25, 1.50, 1.75, 2.00,
        2.25, 2.50, 2.75, 3.00, 3.25,
        3.50, 3.75, 4.25,
    ]
    atk_idxs = [min(len(atk_paths) - 1, round(t * 24)) for t in atk_rel_sec]
    print(f"  Selected attack relative indices: {atk_idxs} (t={ [round(10.5+t,2) for t in atk_rel_sec] })")
    atk_keyed = [mask_corner_logo_and_key(Image.open(atk_paths[i])) for i in atk_idxs]
    atk_final = lock_uniform_frames(atk_keyed, target_h=128)
    save_frames(atk_final, CHUUYA_OUT / "attack")
    save_sheet("atk", atk_final, SCRATCH / "chuuya_vid_atk.png")

    print("[3/3] Extracting crisp standing idle frame (t=10.75s)...")
    idle_keyed = [mask_corner_logo_and_key(Image.open(atk_paths[6]))]
    idle_final = lock_uniform_frames(idle_keyed, target_h=128)
    save_frames(idle_final, CHUUYA_OUT / "idle")


if __name__ == "__main__":
    main()
