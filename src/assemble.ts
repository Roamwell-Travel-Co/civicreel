import { execSync } from "child_process";
import { mkdirSync, writeFileSync } from "fs";
import path from "path";
import os from "os";
import type { CaptionWord, ProgramInput, StockClip } from "./types";
import { captionsToSrt } from "./captions";

const WIDTH = 1080;
const HEIGHT = 1920;
const CAPTION_SCRIPT = path.join(__dirname, "..", "scripts", "gen_captions.py");

export interface AssembleOptions {
  voicePath: string;
  captionWords: CaptionWord[];
  outputPath: string;
  program: ProgramInput;
  stockClips: StockClip[];
  audioDurationMs: number;
}

export function assembleVideo(options: AssembleOptions): void {
  const { voicePath, captionWords, outputPath, audioDurationMs, stockClips } = options;
  const audioDurationSec = audioDurationMs / 1000;
  const ctaStart = Math.max(audioDurationSec - 3, 0).toFixed(2);
  const bgDuration = audioDurationSec + 1;

  // Write SRT for platform closed-caption support
  const srtPath = outputPath.replace(/\.mp4$/, ".srt");
  writeFileSync(srtPath, captionsToSrt(captionWords));

  // Generate caption track as a single video via Python/Pillow
  const tmpDir = path.join(os.tmpdir(), `civicreel_${Date.now()}`);
  mkdirSync(tmpDir, { recursive: true });
  const captionsJsonPath = path.join(tmpDir, "captions.json");
  const captionVideoPath = path.join(tmpDir, "captions.mp4");
  writeFileSync(captionsJsonPath, JSON.stringify(captionWords));
  execSync(
    `python3 "${CAPTION_SCRIPT}" "${captionsJsonPath}" "${captionVideoPath}" ${WIDTH} ${HEIGHT} ${bgDuration}`,
    { stdio: "pipe", maxBuffer: 10 * 1024 * 1024 }
  );

  const ctaY = Math.round(HEIGHT * 0.55);
  const ctaH = HEIGHT - ctaY;

  let bgFilter: string;
  let imageInputs = "";

  if (stockClips.length === 0) {
    // Solid color background fallback
    bgFilter = `color=c=0x1a3a5c:size=${WIDTH}x${HEIGHT}:rate=30:duration=${bgDuration}[raw_bg]`;
  } else {
    // Build slideshow from still images: each image holds for its beat duration
    // Inputs: 0=audio, 1=captionVideo, 2..N=scene images
    const imgInputArgs: string[] = [];
    const concatParts: string[] = [];

    // Calculate actual start times from beat durations to ensure continuity
    const beatTimes: { start: number; dur: number }[] = [];
    let cursor = 0;
    for (const clip of stockClips) {
      beatTimes.push({ start: cursor, dur: clip.durationSec });
      cursor += clip.durationSec;
    }
    // Pad the last clip to fill the full video duration
    if (beatTimes.length > 0) {
      beatTimes[beatTimes.length - 1].dur = bgDuration - beatTimes[beatTimes.length - 1].start;
    }

    stockClips.forEach((clip, i) => {
      const imgIdx = i + 2; // 0=audio, 1=captionVideo, 2..N=images
      imgInputArgs.push(
        `-loop 1 -t ${beatTimes[i].dur.toFixed(3)} -i "${clip.path}"`
      );
      concatParts.push(
        `[${imgIdx}:v]scale=${WIDTH}:${HEIGHT}:force_original_aspect_ratio=increase,crop=${WIDTH}:${HEIGHT},setsar=1,fps=30[img${i}]`
      );
    });

    const concatIn = stockClips.map((_, i) => `[img${i}]`).join("");
    concatParts.push(
      `${concatIn}concat=n=${stockClips.length}:v=1:a=0[raw_bg]`
    );

    imageInputs = imgInputArgs.join(" ");
    bgFilter = concatParts.join(";");
  }

  const filterComplex = [
    bgFilter,
    `[raw_bg]drawbox=x=0:y=${ctaY}:w=${WIDTH}:h=${ctaH}:color=0x000000@0.75:t=fill:enable='gte(t,${ctaStart})'[bg1]`,
    `[bg1]drawbox=x=0:y=0:w=${WIDTH}:h=90:color=0x000000@0.5:t=fill[bg]`,
    `[bg][1:v]overlay=0:0:format=auto[out]`,
  ].join(";");

  const cmd = [
    "ffmpeg -y",
    `-i "${voicePath}"`,
    `-i "${captionVideoPath}"`,
    imageInputs,
    `-filter_complex "${filterComplex}"`,
    `-map "[out]" -map 0:a`,
    `-c:v libx264 -preset fast -crf 23`,
    `-c:a aac -b:a 128k`,
    `-shortest`,
    `-pix_fmt yuv420p`,
    `-s ${WIDTH}x${HEIGHT}`,
    `"${outputPath}"`,
  ]
    .filter(Boolean)
    .join(" ");

  execSync(cmd, { stdio: "pipe", maxBuffer: 50 * 1024 * 1024 });
}
