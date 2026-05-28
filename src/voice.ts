import { execSync } from "child_process";
import { writeFileSync, mkdirSync, unlinkSync } from "fs";
import path from "path";
import os from "os";
import type { Language, VoiceCapability, CostEntry } from "./types";

// Discovered via: zero search "text to speech voiceover natural voice social media"
// Verified working 2026-05-27. Body field is "text" (NOT "input"). Response: body.audio (base64 MP3)
const PRIMARY: VoiceCapability = {
  slug: "x402-gateway-production-up-railway-app-80fe4e88",
  fetchUrl: "https://x402-gateway-production.up.railway.app/api/tts/openai",
};

// "nova" is warm and conversational — closest to millennial podcast host per PRD
const VOICE = "nova";

interface ZeroResult {
  runId: string | null;
  ok: boolean;
  status: number;
  payment: { amount: string } | null;
  body: { audio?: string; [k: string]: unknown };
}

function zeroFetch(
  capability: VoiceCapability,
  text: string,
  outputDir: string,
  lang: Language
): { path: string; runId: string | null; costUSDC: number } {
  // Write body to temp file to avoid ENOBUFS on long scripts
  const bodyObj = { model: "tts-1", text, voice: VOICE, response_format: "mp3" };
  const tmpBody = path.join(os.tmpdir(), `civicreel_tts_${lang}_${Date.now()}.json`);
  writeFileSync(tmpBody, JSON.stringify(bodyObj));

  let result: ZeroResult;
  try {
    const cmd = [
      "zero fetch",
      `--capability ${capability.slug}`,
      `'${capability.fetchUrl}'`,
      `-d @${tmpBody}`,
      `-H "Content-Type:application/json"`,
      `--max-pay 0.25`,
      `--json`,
    ].join(" ");

    const raw = execSync(cmd, { encoding: "utf-8", stdio: ["pipe", "pipe", "pipe"], maxBuffer: 20 * 1024 * 1024 });
    result = JSON.parse(raw);
  } finally {
    unlinkSync(tmpBody);
  }

  if (!result.ok) {
    throw new Error(`Voice API returned status ${result.status}: ${JSON.stringify(result.body)}`);
  }

  const audioB64 = result.body?.audio;
  if (!audioB64 || typeof audioB64 !== "string") {
    throw new Error(`No audio in response body: ${JSON.stringify(result.body)}`);
  }

  mkdirSync(outputDir, { recursive: true });
  const outPath = path.join(outputDir, `voice_${lang}.mp3`);
  writeFileSync(outPath, Buffer.from(audioB64, "base64"));

  const costUSDC = result.payment ? parseFloat(result.payment.amount) : 0.01;
  return { path: outPath, runId: result.runId, costUSDC };
}

export async function generateVoiceover(
  text: string,
  language: Language,
  outputDir: string,
  costEntries: CostEntry[]
): Promise<{ path: string; runId: string | null }> {
  let lastError: Error | null = null;

  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const result = zeroFetch(PRIMARY, text, outputDir, language);
      costEntries.push({
        step: "voiceover",
        language,
        costUSDC: result.costUSDC,
        provider: PRIMARY.slug,
      });
      return { path: result.path, runId: result.runId };
    } catch (err) {
      lastError = err instanceof Error ? err : new Error(String(err));
      console.error(`  Voice attempt ${attempt} failed: ${lastError.message}`);
    }
  }

  throw new Error(`Voice generation failed: ${lastError?.message}`);
}

export async function reviewVoice(
  runId: string,
  success: boolean,
  notes?: string
): Promise<void> {
  if (!runId) return;
  const flag = success ? "--success" : "--no-success";
  const contentFlag = notes ? `--content "${notes.replace(/"/g, '\\"')}"` : "";
  const cmd = `zero review ${runId} ${flag} --accuracy 5 --value 5 --reliability 4 ${contentFlag}`;
  try {
    execSync(cmd, { stdio: "pipe" });
  } catch {
    // non-fatal
  }
}
