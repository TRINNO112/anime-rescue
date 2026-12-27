#!/usr/bin/env python3
"""
Extract studio-quality Giyu Tomioka walk (12 frames, seamless 1-cycle loop) and
Water Breathing attack (14 frames, trimmed cleanly around action) from the uploaded
Gemini MP4 videos, removing the bottom-right watermark corner, chroma-keying #FF00FF,
defringing outlines, and uniform head-scale + baseline locking every frame.
Pure Pillow + ffmpeg (no numpy required).
"""
from pathlib import Path
import shutil
import subprocess
from PIL import Image, ImageChops, ImageDraw, ImageStat

ROOT = Path(__file__).resolve().parent.parent
WALK_MP4 = ROOT / "gemini_generated_video_191b2220.mp4"
ATK_MP4 = ROOT / "gemini_generated_video_03cb386c.mp4"
GIYU_OUT = ROOT / "raw_sprites" / "giyu"
SCRATCH = Path("/home/antigravity/.gemini/jetski/brain/v1/default/jetski_remote_agents_3p_devbox/2ee6bd66-8c89-4b24-b1d8-31dbf5258f2f/scratch/vid_out")
SCRATCH.mkdir(parents=True, exist_ok=True)


def extract_all_frames(mp4: Path, dest: Path, fps: int = 24) -> list[Path]:
    if dest.exists():
        shutil.rmtree(dest)
    dest.mkdir(parents=True, exist_ok=True)
    subprocess.run(
        ["ffmpeg", "-y", "-v", "error", "-i", str(mp4), "-vf", f"fps={fps}", str(dest / "f_%04d.png")],
        check=True,
    )
    return sorted(dest.glob("f_*.png"))


def mask_corner_logo_and_key(im: Image.Image) -> Image.Image:
    """Mask empty bottom-right corner logo, chroma-key H.264 #FF00FF background, and defringe."""
    rgba = im.convert("RGBA")
    w, h = rgba.size
    # Clear the tiny bottom-right corner margin (Gemini sparkle sits far outside Giyu)
    clear = Image.new("RGBA", (w - int(w * 0.85), h - int(h * 0.87)), (0, 0, 0, 0))
    rgba.paste(clear, (int(w * 0.85), int(h * 0.87)))

    px = list(rgba.getdata())
    out = []
    for r, g, b, a in px:
        if a == 0:
            out.append((0, 0, 0, 0))
            continue
        mag_diff = (r if r < b else b) - g
        if r > 135 and b > 110 and mag_diff > 45 and abs(r - b) < 115:
            out.append((0, 0, 0, 0))
        elif r > 80 and b > 70 and mag_diff > 28 and r > g * 1.4 and b > g * 1.3 and abs(r - b) < 95:
            strength = (mag_diff - 20.0) / 70.0
            if strength < 0.0:
                strength = 0.0
            elif strength > 1.0:
                strength = 1.0
            nr = r if r < g + 14 else g + 14
            nb = b if b < g + 18 else g + 18
            na = int(a * (1.0 - strength * 0.65))
            out.append((nr, g, nb, 0 if na < 24 else na))
        else:
            out.append((r, g, b, a))

    res = Image.new("RGBA", (w, h))
    res.putdata(out)
    return res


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
    start_idx = 24  # Skip t=0..1s so walk motion is fully settled
    thumbs = [Image.open(p).convert("RGB").resize((64, 114)) for p in raw_paths[start_idx : start_idx + 100]]
    ref = thumbs[0]
    best_i, best_diff = 24, 1e9
    for i in range(18, 48):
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
        draw.line([(x0 + 6, y0 + ch - 10), (x0 + cw - 6, y0 + ch - 10)], fill=(255, 209, 59, 95))
        sheet.paste(fr, (x0 + (cw - fr.width) // 2, y0 + ch - 10 - fr.height), fr)
        draw.text((x0 + 6, y0 + 4), f"{name}_{i:02d}", fill=(144, 224, 239, 255))
    sheet.save(out_path)


def main():
    print("[1/3] Extracting Walk Video (24fps)...")
    walk_paths = extract_all_frames(WALK_MP4, SCRATCH / "walk24", fps=24)
    walk_idxs = detect_walk_loop(walk_paths)
    print(f"  Selected walk indices: {walk_idxs}")
    walk_keyed = [mask_corner_logo_and_key(Image.open(walk_paths[i])) for i in walk_idxs]
    walk_final = lock_uniform_frames(walk_keyed, target_h=128)
    save_frames(walk_final, GIYU_OUT / "walking")
    save_sheet("walk", walk_final, SCRATCH / "giyu_vid_walk.png")

    print("[2/3] Extracting Attack Video (24fps, trimmed cleanly to action)...")
    atk_paths = extract_all_frames(ATK_MP4, SCRATCH / "atk24", fps=24)
    atk_times_sec = [
        1.00, 1.35, 1.85, 2.25, 2.65, 3.05,
        3.33, 3.52, 3.85, 4.30,
        4.95, 5.25, 5.65, 6.25,
    ]
    atk_idxs = [min(len(atk_paths) - 1, round(t * 24)) for t in atk_times_sec]
    print(f"  Selected attack indices: {atk_idxs}")
    atk_keyed = [mask_corner_logo_and_key(Image.open(atk_paths[i])) for i in atk_idxs]
    atk_final = lock_uniform_frames(atk_keyed, target_h=128)
    save_frames(atk_final, GIYU_OUT / "attack")
    save_sheet("atk", atk_final, SCRATCH / "giyu_vid_atk.png")

    print("[3/3] Updating idle to crisp standing frame #4 from attack video...")
    idle_keyed = [mask_corner_logo_and_key(Image.open(atk_paths[4]))]
    idle_final = lock_uniform_frames(idle_keyed, target_h=128)
    save_frames(idle_final, GIYU_OUT / "idle")

    probe_vol = subprocess.run(
        ["ffmpeg", "-i", str(ATK_MP4), "-ss", "2.8", "-t", "2.6", "-af", "volumedetect", "-f", "null", "-"],
        capture_output=True, text=True
    )
    for line in probe_vol.stderr.splitlines():
        if "volume" in line:
            print("  ATK audio:", line.strip())


if __name__ == "__main__":
    main()
