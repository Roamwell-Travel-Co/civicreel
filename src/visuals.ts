import { execSync } from "child_process";
import { writeFileSync, existsSync, mkdirSync } from "fs";
import path from "path";
import os from "os";
import type { Script, StockClip } from "./types";

// Discovered via: zero search "AI image generation photorealistic"
// FLUX1.1 Pro — $0.035/call, rated 4.7/5, verified 2026-05-27
// Returns: body.images[0].url (hosted JPG/PNG)
const FLUX_CAPABILITY = "fal-ai-v1-1-2efacc63";
const FLUX_URL = "https://fal.mpp.tempo.xyz/fal-ai/flux-pro/v1.1";

const IMAGE_CACHE_DIR = path.join(os.tmpdir(), "civicreel_images");

// Scene tag → detailed FLUX prompt for vertical 1080x1920 social video backgrounds
const SCENE_PROMPTS: Record<string, string> = {
  subway_turnstile_closeup:
    "New York City subway turnstile closeup, commuter swiping MetroCard, candid street photography, warm natural lighting, shallow depth of field, vertical portrait",
  nyc_street_diverse_commuters:
    "Diverse New York City street scene, commuters walking on sidewalk, multicultural crowd, golden hour, cinematic vertical portrait photography",
  hand_swiping_metrocard:
    "Close-up of a hand swiping a blue MetroCard at NYC subway turnstile, urban life, warm bokeh background, vertical portrait",
  nyc_neighborhood_walk:
    "New York City neighborhood sidewalk, people of diverse backgrounds walking, residential street, warm afternoon light, vertical portrait documentary photography",
  cta_card: "", // handled by assembler overlay
  city_walk:
    "Diverse people walking on a busy urban sidewalk, city life, cinematic, vertical portrait, warm light",
  people_commuting:
    "Commuters on public transport, diverse group of people, urban transit, documentary style, vertical portrait",
  nyc_skyline:
    "New York City skyline from street level, vertical portrait, golden hour, cinematic photography",
  document_signing:
    "Person signing important documents at a desk, close-up on hands and paper, warm indoor lighting, vertical portrait",
  id_card:
    "Person holding an official government ID card, close-up, clean background, vertical portrait, documentary",
  community_people:
    "Diverse community of people smiling together outdoors, multicultural group, warm natural light, vertical portrait",
  family_home:
    "Warm family scene indoors, diverse family together, natural home lighting, vertical portrait photography",
  phone_call:
    "Person on phone call, urban background, candid, documentary style, vertical portrait photography",
};

function generateSceneImage(sceneTag: string, seed: number): string | null {
  const prompt = SCENE_PROMPTS[sceneTag];
  if (!prompt) return null;

  // Cache by scene tag to avoid regenerating per language
  const cachePath = path.join(IMAGE_CACHE_DIR, `${sceneTag}.jpg`);
  if (existsSync(cachePath)) {
    process.stdout.write(`(cached) `);
    return cachePath;
  }

  const body = {
    seed,
    prompt: `${prompt}. Shot on 35mm, professional photography, no text, no watermarks.`,
    image_size: { width: 1080, height: 1920 },
    num_images: 1,
    guidance_scale: 3.5,
  };

  const tmpBody = path.join(os.tmpdir(), `civicreel_flux_${Date.now()}.json`);
  writeFileSync(tmpBody, JSON.stringify(body));

  try {
    const cmd = [
      "zero fetch",
      `--capability ${FLUX_CAPABILITY}`,
      `'${FLUX_URL}'`,
      `-d @${tmpBody}`,
      `-H "Content-Type:application/json"`,
      `--max-pay 0.10`,
      `--json`,
    ].join(" ");

    const raw = execSync(cmd, {
      encoding: "utf-8",
      stdio: ["pipe", "pipe", "pipe"],
      maxBuffer: 5 * 1024 * 1024,
    });

    const result = JSON.parse(raw);
    if (!result.ok) throw new Error(`FLUX returned ${result.status}`);

    const imageUrl = result.body?.images?.[0]?.url;
    if (!imageUrl) throw new Error("No image URL in response");

    // Download image
    execSync(`curl -fsSL "${imageUrl}" -o "${cachePath}"`, { stdio: "pipe" });
    return cachePath;
  } catch (err) {
    process.stderr.write(`FLUX failed for ${sceneTag}: ${String(err)}\n`);
    return null;
  } finally {
    try { require("fs").unlinkSync(tmpBody); } catch {}
  }
}

export async function fetchStockClips(
  script: Script,
  _pexelsApiKey: string | undefined,
  _outputDir: string
): Promise<StockClip[]> {
  mkdirSync(IMAGE_CACHE_DIR, { recursive: true });

  const clips: StockClip[] = [];
  const beatDurations: Record<string, number> = {
    "0:00–0:02": 2,
    "0:02–0:06": 4,
    "0:06–0:12": 6,
    "0:12–0:17": 5,
    "0:17–0:20": 3,
  };

  let seed = 42;
  for (const beat of script.beats) {
    if (beat.sceneTag === "cta_card") continue;

    const durationSec = beatDurations[beat.timeRange] ?? 4;
    process.stdout.write(`    Generating image: ${beat.sceneTag}... `);

    const imagePath = generateSceneImage(beat.sceneTag, seed++);
    if (!imagePath) {
      console.log("skipped");
      continue;
    }

    clips.push({
      path: imagePath,
      sceneTag: beat.sceneTag,
      startSec: 0,
      durationSec,
    });
    console.log("ok");
  }

  return clips;
}
