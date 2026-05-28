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

export function deriveCaption(script: Script, audioPath: string): CaptionWord[] {
  const durationMs = getAudioDurationMs(audioPath);

  // Collect all words in order with their beat timing hints
  const allWords: Array<{ word: string; beatStartMs: number; beatEndMs: number }> = [];

  const beatTimings: Record<string, [number, number]> = {
    "0:00–0:02": [0, 2000],
    "0:02–0:06": [2000, 6000],
    "0:06–0:12": [6000, 12000],
    "0:12–0:17": [12000, 17000],
    "0:17–0:20": [17000, 20000],
  };

  for (const beat of script.beats) {
    const [beatStart, beatEnd] = beatTimings[beat.timeRange] ?? [0, durationMs];
    const words = beat.lines.flatMap(tokenize);
    for (const word of words) {
      allWords.push({ word, beatStartMs: beatStart, beatEndMs: beatEnd });
    }
  }

  if (allWords.length === 0) return [];

  // Scale beat timings proportionally to actual audio duration
  const scriptDurationMs = 20000;
  const scale = durationMs / scriptDurationMs;

  // Assign each word a time slot proportional to its position within its beat
  const result: CaptionWord[] = [];

  // Group words by beat
  const beatGroups: Array<{ words: string[]; startMs: number; endMs: number }> = [];
  let i = 0;
  for (const beat of script.beats) {
    const [rawStart, rawEnd] = beatTimings[beat.timeRange] ?? [0, durationMs];
    const startMs = Math.round(rawStart * scale);
    const endMs = Math.round(rawEnd * scale);
    const words = beat.lines.flatMap(tokenize);
    if (words.length > 0) {
      beatGroups.push({ words, startMs, endMs });
    }
    i++;
  }

  for (const group of beatGroups) {
    const { words, startMs, endMs } = group;
    const totalMs = endMs - startMs;
    const msPerWord = totalMs / words.length;

    words.forEach((word, idx) => {
      result.push({
        word,
        startMs: Math.round(startMs + idx * msPerWord),
        endMs: Math.round(startMs + (idx + 1) * msPerWord),
      });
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
