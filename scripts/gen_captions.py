#!/usr/bin/env python3
"""
Generate a caption overlay video (RGBA PNG frames piped to ffmpeg).
Usage: python3 gen_captions.py <captions.json> <output.mp4> <width> <height> <duration_sec>
"""
import json
import sys
import os
import subprocess
import struct
import zlib
from PIL import Image, ImageDraw, ImageFont

FPS = 30

def load_font(size: int):
    candidates = [
        "/System/Library/Fonts/HelveticaNeue.ttc",
        "/System/Library/Fonts/Helvetica.ttc",
        "/System/Library/Fonts/Arial.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
    ]
    for path in candidates:
        try:
            return ImageFont.truetype(path, size)
        except Exception:
            continue
    return ImageFont.load_default()

def draw_word_frame(word: str, width: int, height: int, font) -> Image.Image:
    img = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    bbox = draw.textbbox((0, 0), word, font=font)
    text_w = bbox[2] - bbox[0]
    text_h = bbox[3] - bbox[1]
    x = (width - text_w) // 2
    y = int(height * 0.72) - text_h // 2
    # Outline
    for dx, dy in [(-3,-3),(3,-3),(-3,3),(3,3),(0,-3),(0,3),(-3,0),(3,0)]:
        draw.text((x + dx, y + dy), word, font=font, fill=(0, 0, 0, 210))
    draw.text((x, y), word, font=font, fill=(255, 255, 255, 255))
    return img

def main():
    captions_json = sys.argv[1]
    output_mp4 = sys.argv[2]
    width = int(sys.argv[3])
    height = int(sys.argv[4])
    duration_sec = float(sys.argv[5])

    with open(captions_json) as f:
        words = json.load(f)

    font = load_font(80)
    total_frames = int(duration_sec * FPS) + 2
    blank = Image.new("RGBA", (width, height), (0, 0, 0, 0))

    # Pipe raw RGBA frames to ffmpeg to produce a video with alpha
    ffmpeg_cmd = [
        "ffmpeg", "-y",
        "-f", "rawvideo",
        "-vcodec", "rawvideo",
        "-s", f"{width}x{height}",
        "-pix_fmt", "rgba",
        "-r", str(FPS),
        "-i", "pipe:0",
        "-c:v", "libx264",
        "-pix_fmt", "yuv420p",
        "-preset", "fast",
        "-crf", "23",
        output_mp4
    ]

    proc = subprocess.Popen(ffmpeg_cmd, stdin=subprocess.PIPE, stderr=subprocess.DEVNULL)

    word_cache = {}

    for frame_num in range(total_frames):
        t_ms = (frame_num / FPS) * 1000
        active = next((w for w in words if w["startMs"] <= t_ms < w["endMs"]), None)
        if active is None:
            frame = blank
        else:
            key = active["word"]
            if key not in word_cache:
                word_cache[key] = draw_word_frame(key, width, height, font)
            frame = word_cache[key]
        proc.stdin.write(frame.tobytes())

    proc.stdin.close()
    proc.wait()
    if proc.returncode != 0:
        sys.exit(proc.returncode)

    print(f"Caption video written to {output_mp4} ({total_frames} frames)")

if __name__ == "__main__":
    main()
