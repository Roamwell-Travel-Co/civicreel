import { execSync } from "child_process";
import type { Script, CaptionWord } from "./types";

function getAudioDurationMs(audioPath: string): number {
  const out = execSync(
    `ffprobe -v quiet -print_format json -show_format "${audioPath}"`,
    { encoding: "utf-8" }
  );
  const parsed = JSON.parse(out);
  return Math.round(parseFloat(parsed.format.duration) * 1000);
}

function tokenize(text: string): string[] {
  // Split on whitespace, keeping punctuation attached to words for display
  return text.split(/\s+/).filter(Boolean);
}

// Estimate syllables — longer/more-syllabic words take proportionally more time
function syllableWeight(word: string): number {
  const cleaned = word.toLowerCase().replace(/[^a-z]/g, "");
  if (cleaned.length === 0) return 1;
  // Count vowel groups as syllables, minimum 1
  const syllables = (cleaned.match(/[aeiouy]+/g) ?? []).length;
  return Math.max(1, syllables);
}

export function deriveCaption(script: Script, audioPath: string): CaptionWord[] {
  const durationMs = getAudioDurationMs(audioPath);

  const beatTimings: Record<string, [number, number]> = {
    "0:00–0:02": [0, 2000],
    "0:02–0:06": [2000, 6000],
    "0:06–0:12": [6000, 12000],
    "0:12–0:17": [12000, 17000],
    "0:17–0:20": [17000, 20000],
  };

  // Scale the 20-second beat markers to the actual audio duration
  const scale = durationMs / 20000;

  const result: CaptionWord[] = [];

  for (const beat of script.beats) {
    const [rawStart, rawEnd] = beatTimings[beat.timeRange] ?? [0, 20000];
    const beatStartMs = Math.round(rawStart * scale);
    const beatEndMs = Math.round(rawEnd * scale);
    const words = beat.lines.flatMap(tokenize);
    if (words.length === 0) continue;

    // Total weight for this beat
    const weights = words.map(syllableWeight);
    const totalWeight = weights.reduce((s, w) => s + w, 0);
    const beatMs = beatEndMs - beatStartMs;

    let cursor = beatStartMs;
    words.forEach((word, idx) => {
      const wordMs = Math.round((weights[idx] / totalWeight) * beatMs);
      result.push({
        word,
        startMs: cursor,
        endMs: cursor + wordMs,
      });
      cursor += wordMs;
    });
  }

  return result;
}

export function captionsToSrt(words: CaptionWord[]): string {
  // Group into subtitle entries of 3-4 words each
  const chunks: CaptionWord[][] = [];
  const CHUNK_SIZE = 3;

  for (let i = 0; i < words.length; i += CHUNK_SIZE) {
    chunks.push(words.slice(i, i + CHUNK_SIZE));
  }

  return chunks
    .map((chunk, idx) => {
      const start = msToSrtTime(chunk[0].startMs);
      const end = msToSrtTime(chunk[chunk.length - 1].endMs);
      const text = chunk.map((w) => w.word).join(" ");
      return `${idx + 1}\n${start} --> ${end}\n${text}`;
    })
    .join("\n\n");
}

function msToSrtTime(ms: number): string {
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  const msRem = ms % 1000;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")},${String(msRem).padStart(3, "0")}`;
}

// Generate FFmpeg drawtext filter for burned-in word-highlight captions
export function captionsToDrawtext(words: CaptionWord[], videoHeight = 1920): string {
  return words
    .map(({ word, startMs, endMs }) => {
      const startSec = (startMs / 1000).toFixed(3);
      const endSec = (endMs / 1000).toFixed(3);
      const safeWord = word
        .replace(/\\/g, "\\\\")
        .replace(/'/g, "\\'")
        .replace(/:/g, "\\:")
        .replace(/\[/g, "\\[")
        .replace(/\]/g, "\\]");

      return (
        `drawtext=text='${safeWord}':` +
        `fontsize=80:fontcolor=white:` +
        `borderw=4:bordercolor=black:` +
        `font='Arial Bold':` +
        `x=(w-text_w)/2:` +
        `y=${Math.round(videoHeight * 0.72)}-text_h/2:` +
        `enable='between(t,${startSec},${endSec})'`
      );
    })
    .join(",");
}
