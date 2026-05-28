import axios from "axios";
import { execSync } from "child_process";
import { existsSync, mkdirSync } from "fs";
import path from "path";
import type { Script, StockClip } from "./types";

const PEXELS_API = "https://api.pexels.com/videos/search";
const CLIP_DIR = "/tmp/civicreel_clips";

// Scene tags → Pexels search query mappings for better hit rates
const TAG_QUERIES: Record<string, string> = {
  subway_turnstile_closeup: "subway turnstile new york",
  nyc_street_diverse_commuters: "new york city street pedestrians",
  hand_swiping_metrocard: "subway metro card payment",
  nyc_neighborhood_walk: "new york city neighborhood walk",
  cta_card: "", // handled by assembler overlay
  city_walk: "city street walking",
  people_commuting: "commuters public transport",
  nyc_skyline: "new york skyline",
  document_signing: "signing documents",
  id_card: "identity card",
  community_people: "diverse community people",
  family_home: "family home indoor",
  phone_call: "person phone call",
};

async function searchPexels(
  query: string,
  apiKey: string,
  targetDurationSec = 5
): Promise<string | null> {
  if (!query) return null;

  try {
    const response = await axios.get(PEXELS_API, {
      headers: { Authorization: apiKey },
      params: { query, per_page: 5, size: "medium", orientation: "portrait" },
    });

    const videos = response.data?.videos ?? [];
    for (const video of videos) {
      const files = video.video_files ?? [];
      // Prefer HD portrait videos
      const portrait = files.find(
        (f: { width: number; height: number }) =>
          f.height > f.width && f.width >= 720
      );
      const file = portrait ?? files[0];
      if (file?.link) return file.link;
    }
  } catch (err) {
    // Fallback to landscape search
    try {
      const r2 = await axios.get(PEXELS_API, {
        headers: { Authorization: apiKey },
        params: { query, per_page: 5 },
      });
      const videos = r2.data?.videos ?? [];
      const file = videos[0]?.video_files?.[0];
      if (file?.link) return file.link;
    } catch {
      // ignore
    }
  }

  return null;
}

async function downloadClip(url: string, destPath: string): Promise<void> {
  execSync(`curl -fsSL "${url}" -o "${destPath}"`, { stdio: "pipe" });
}

export async function fetchStockClips(
  script: Script,
  pexelsApiKey: string | undefined,
  outputDir: string
): Promise<StockClip[]> {
  if (!pexelsApiKey) {
    console.error("  PEXELS_API_KEY not set — using solid background");
    return [];
  }

  mkdirSync(CLIP_DIR, { recursive: true });

  const clips: StockClip[] = [];
  const beatDurations: Record<string, number> = {
    "0:00–0:02": 2,
    "0:02–0:06": 4,
    "0:06–0:12": 6,
    "0:12–0:17": 5,
    "0:17–0:20": 3,
  };

  for (const beat of script.beats) {
    if (beat.sceneTag === "cta_card") continue;

    const query = TAG_QUERIES[beat.sceneTag] ?? beat.sceneTag.replace(/_/g, " ");
    const durationSec = beatDurations[beat.timeRange] ?? 4;

    process.stdout.write(`    Fetching clip: ${beat.sceneTag}... `);
    const url = await searchPexels(query, pexelsApiKey, durationSec);

    if (!url) {
      console.log("not found");
      continue;
    }

    const clipPath = path.join(CLIP_DIR, `${beat.sceneTag}.mp4`);
    if (!existsSync(clipPath)) {
      await downloadClip(url, clipPath);
    }

    clips.push({
      path: clipPath,
      sceneTag: beat.sceneTag,
      startSec: 0,
      durationSec,
    });
    console.log("ok");
  }

  return clips;
}
