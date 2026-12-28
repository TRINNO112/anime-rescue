#!/usr/bin/env python3
"""
Extract studio-quality Yuta Okkotsu walk (12 frames, seamless 1-cycle loop) and
Cursed Energy Katana Slash attack (14 frames, charge -> lightning surge -> slash wave -> sheath glint)
from the uploaded Gemini green-screen MP4 videos, removing the bottom-right watermark corner,
chroma-keying #00FF00 + green floor bounce/halo (while preserving white shirt, grey shoes,
dark hair, and violet/black cursed energy!), and union-bbox baseline locking every frame.
Pure Pillow + ffmpeg (no numpy required).
"""
from collections import deque
from pathlib import Path
import shutil
import subprocess
from PIL import Image, ImageChops, ImageDraw, ImageStat

ROOT = Path(__file__).resolve().parent.parent
WALK_MP4 = ROOT / "gemini_generated_video_7e73d2f4.mp4"
ATK_MP4 = ROOT / "gemini_generated_video_650f4ab7.mp4"
YUTA_OUT = ROOT / "raw_sprites" / "yuta"
SCRATCH = Path(
    "/home/antigravity/.gemini/jetski/brain/v1/default/jetski_remote_agents_3p_devbox"
    "/2ee6bd66-8c89-4b24-b1d8-31dbf5258f2f/scratch/yuta_out"
)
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


def mask_corner_logo_and_key_green(im: Image.Image) -> Image.Image:
    """Mask bottom-right Gemini sparkle and cleanly key #00FF00 green screen + H.264 green halo/shadow."""
    rgba = im.convert("RGBA")
    w, h = rgba.size
    # Clear Gemini sparkle in bottom-right corner without touching attack wave
    mx0, my0 = int(w * 0.90), int(h * 0.85)
    clear = Image.new("RGBA", (w - mx0, h - my0), (0, 0, 0, 0))
    rgba.paste(clear, (mx0, my0))

    px = rgba.load()

    def is_green_bg(r: int, g: int, b: int, a: int) -> bool:
        if a == 0:
            return False
        mx = r if r > b else b
        diff = g - mx
        # Solid green screen (~14,198,34) or muted floor-shadow green (~10,130,22)
        if g > 55 and diff > 16:
            return True
        # Pale green-tinted anti-aliased white/dust glow against chroma backdrop
        if g > 130 and diff > 11 and g > r + 11 and g > b + 11:
            return True
        return False

    # 1) Flood-fill remove all border-connected green backdrop & green shadow
    visited = bytearray(w * h)
    q = deque()
    for x in range(w):
        for y in (0, h - 1):
            if is_green_bg(*px[x, y]):
                visited[y * w + x] = 1
                q.append((x, y))
    for y in range(h):
        for x in (0, w - 1):
            idx = y * w + x
            if not visited[idx] and is_green_bg(*px[x, y]):
                visited[idx] = 1
                q.append((x, y))

    while q:
        x, y = q.popleft()
        px[x, y] = (0, 0, 0, 0)
        for nx, ny in ((x - 1, y), (x + 1, y), (x, y - 1), (x, y + 1)):
            if 0 <= nx < w and 0 <= ny < h:
                idx = ny * w + nx
                if not visited[idx] and is_green_bg(*px[nx, ny]):
                    visited[idx] = 1
                    q.append((nx, ny))

    # 2) Clear enclosed green pockets (inside lightning rings, between legs/arms/sword) & despill 1px green fringe
    for y in range(h):
        for x in range(w):
            r, g, b, a = px[x, y]
            if a == 0:
                continue
            mx = r if r > b else b
            diff = g - mx
            if g > 65 and diff > 20:
                px[x, y] = (0, 0, 0, 0)
            elif g > 48 and diff > 14 and g > r + 14 and g > b + 14:
                px[x, y] = (0, 0, 0, 0)
            elif diff > 4:
                # Despill green bounce light on dark hair/shoes/violet lightning edges -> neutral/clean!
                ng = mx
                na = max(0, int(a * max(0.0, 1.0 - diff / 42.0)))
                px[x, y] = (r, ng, b, 0 if na < 28 else na)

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


def find_body_metrics(frame: Image.Image) -> tuple[int, int, int, int] | None:
    """Measure opaque bounding box of a clean standing frame."""
    return frame.getchannel("A").point(lambda a: 255 if a > 120 else 0).getbbox()


def lock_uniform_frames(frames: list[Image.Image], target_h: int = 128, bbox: tuple[int, int, int, int] | None = None) -> list[Image.Image]:
    if bbox is None:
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
    # Dark purple-slate checker background so we catch both dark fringes AND green halos!
    sheet = Image.new("RGBA", (cols * cw, rows * ch), (18, 12, 34, 255))
    draw = ImageDraw.Draw(sheet)
    for i, fr in enumerate(frames):
        x0 = (i % cols) * cw
        y0 = (i // cols) * ch
        draw.rectangle([x0 + 2, y0 + 2, x0 + cw - 2, y0 + ch - 2], outline=(70, 56, 110, 255))
        draw.line([(x0 + 6, y0 + ch - 10), (x0 + cw - 6, y0 + ch - 10)], fill=(224, 177, 203, 145))
        sheet.paste(fr, (x0 + (cw - fr.width) // 2, y0 + ch - 10 - fr.height), fr)
        draw.text((x0 + 6, y0 + 4), f"{name}_{i:02d}", fill=(255, 224, 130, 255))
    sheet.save(out_path)


def main():
    print("[1/2] Extracting Yuta Walk Video (24fps)...")
    walk_paths = extract_range(WALK_MP4, SCRATCH / "walk24", ss=0.0, duration=None, fps=24)
    walk_idxs = detect_walk_loop(walk_paths)
    print(f"  Selected walk indices: {walk_idxs}")
    walk_keyed = [mask_corner_logo_and_key_green(Image.open(walk_paths[i])) for i in walk_idxs]
    walk_bbox = find_global_bbox(walk_keyed, pad=4)
    print(f"  Walk global bbox: {walk_bbox} (w={walk_bbox[2]-walk_bbox[0]}, h={walk_bbox[3]-walk_bbox[1]})")
    walk_final = lock_uniform_frames(walk_keyed, target_h=128, bbox=walk_bbox)
    save_frames(walk_final, YUTA_OUT / "walking")
    save_sheet("walk", walk_final, SCRATCH / "yuta_vid_walk.png")

    print("[2/2] Extracting Yuta Attack Video (t=1.2..6.2s @ 24fps, picking 14 Cursed Slash frames)...")
    atk_paths = extract_range(ATK_MP4, SCRATCH / "atk_win", ss=1.2, duration=5.0, fps=24)
    # Relative timestamps from t=1.2s -> t=[1.60, 1.80, 2.00, 2.20, 2.40, 2.60, 2.80, 3.00, 3.20, 3.40, 3.60, 3.80, 4.00, 5.60]
    atk_rel_sec = [
        0.40, 0.60, 0.80, 1.00, 1.20, 1.40,
        1.60, 1.80, 2.00, 2.20, 2.40,
        2.60, 2.80, 4.40,
    ]
    atk_idxs = [min(len(atk_paths) - 1, round(t * 24)) for t in atk_rel_sec]
    print(f"  Selected attack relative indices: {atk_idxs} (t={[round(1.2+t, 2) for t in atk_rel_sec]})")
    atk_keyed = [mask_corner_logo_and_key_green(Image.open(atk_paths[i])) for i in atk_idxs]
    # Remove isolated white dust flecks far right of Yuta on the sheath-recovery frame (index 13)
    sheath = atk_keyed[13]
    clear_r = Image.new("RGBA", (sheath.width - 620, sheath.height), (0, 0, 0, 0))
    sheath.paste(clear_r, (620, 0))
    # Remove faint disconnected ground dust far behind Yuta's left foot (x < 190) so anchor stays centered
    for f in atk_keyed:
        clear_l = Image.new("RGBA", (190, f.height), (0, 0, 0, 0))
        f.paste(clear_l, (0, 0))
    atk_bbox = find_global_bbox(atk_keyed, pad=4)
    body_bb = find_body_metrics(atk_keyed[0])
    print(f"  Attack global bbox: {atk_bbox} (w={atk_bbox[2]-atk_bbox[0]}, h={atk_bbox[3]-atk_bbox[1]})")
    if body_bb:
        body_cx = (body_bb[0] + body_bb[2]) / 2
        rel_ax = (body_cx - atk_bbox[0]) / (atk_bbox[2] - atk_bbox[0])
        print(f"  Attack standing body bbox: {body_bb} (body_h={body_bb[3]-body_bb[1]}), body anchor ax={rel_ax:.3f}")
    atk_final = lock_uniform_frames(atk_keyed, target_h=128, bbox=atk_bbox)
    save_frames(atk_final, YUTA_OUT / "attack")
    save_sheet("atk", atk_final, SCRATCH / "yuta_vid_atk.png")


if __name__ == "__main__":
    main()
