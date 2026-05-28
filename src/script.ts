import { execSync } from "child_process";
import { writeFileSync, unlinkSync } from "fs";
import path from "path";
import os from "os";
import type { ProgramInput, Script, ScriptBeat } from "./types";

// Discovered via: zero search "anthropic api key claude API access"
// Verified working 2026-05-27. OpenAI-compatible format. No upstream API key needed.
// Actual cost ~$0.001/call (listed $0.01025/call ceiling). Response: choices[0].message.content
const LLM_CAPABILITY = "anthropic-completions-3be6ac9d";
const LLM_URL = "https://anthropic.mpp.tempo.xyz/v1/chat/completions";
const LLM_MODEL = "claude-sonnet-4-6";

const SCRIPT_SYSTEM = `You are a script writer for 20-second vertical social media videos about government benefit programs. Your job is to write scripts that help real people discover programs they qualify for.

You must follow this EXACT five-beat structure with timing markers. Every script must have all five beats. Never omit or reorder them.

RULES (non-negotiable):
1. Word count: 45-55 words TOTAL across all beats. Count carefully.
2. Hook (0:00–0:02): ONE declarative sentence naming a surprising consequence the viewer is currently suffering. No greetings. No "Did you know". No questions.
3. Stakes (0:02–0:06): Name the eligibility criteria with CONCRETE numbers (dollar amounts, ages). Never say "low-income" or "significant savings" — say the actual number.
4. Benefit (0:06–0:12): State what they get with CONCRETE numbers. Dollar amounts, percentages, savings.
5. Trust Barrier (0:12–0:17): Explicitly correct the most likely false belief about ineligibility. Usually immigration status, age, employment, or "I make too much." Start with "It doesn't matter" or similar direct correction.
6. CTA (0:17–0:20): ONE URL or phone number. No "learn more." URLs spoken phonetically (dots and slashes spoken aloud). Phone numbers with hyphens.
7. Reading level: 8th grade or simpler. Say "you." Never say "eligible recipients" or bureaucratic phrases.
8. SOURCED ONLY FROM INPUT: Every fact, number, dollar amount, age, URL must appear in the input JSON. If a fact is not in the input, do not include it. Do not improvise.

SCENE TAGS: For each beat, include a SCENE_TAG line with a 2-4 word snake_case description of the ideal stock footage for that beat.

OUTPUT FORMAT (follow exactly, no deviations):
[0:00–0:02 — HOOK]
SCENE_TAG: <snake_case_tag>
<hook sentence>

[0:02–0:06 — STAKES]
SCENE_TAG: <snake_case_tag>
<stakes lines>

[0:06–0:12 — BENEFIT]
SCENE_TAG: <snake_case_tag>
<benefit lines>

[0:12–0:17 — TRUST BARRIER]
SCENE_TAG: <snake_case_tag>
<trust barrier lines>

[0:17–0:20 — CTA]
SCENE_TAG: cta_card
<cta line(s)>

After the script, on a new line write:
WORD_COUNT: <number>

Do not include any other text, preamble, or explanation.`;

const TRANSLATE_SYSTEM = `You are a professional translator for short-form social media video scripts about government benefit programs.

RULES:
1. Preserve the exact five-beat structure and all timing markers ([0:00–0:02 — HOOK], etc.)
2. Preserve all SCENE_TAG lines unchanged
3. Translate idioms natively — not literally. Find the natural equivalent in the target language.
4. Keep all dollar amounts, URLs, and phone numbers exactly as-is
5. Stay within 90-110% of the English word count (some natural variance is fine — voice pace can compensate)
6. URLs remain in English and spoken phonetically in the target language
7. The translation must sound like a native speaker talking to a neighbor, not a bureaucratic document
8. Preserve the WORD_COUNT line at the end (update it to reflect the translated word count)
9. Output ONLY the translated script in the exact same format as the input. No preamble, no explanation.`;

function callLLM(system: string, user: string): string {
  const bodyObj = {
    model: LLM_MODEL,
    max_tokens: 600,
    messages: [
      { role: "system", content: system },
      { role: "user", content: user },
    ],
  };

  const tmpFile = path.join(os.tmpdir(), `civicreel_llm_${Date.now()}.json`);
  writeFileSync(tmpFile, JSON.stringify(bodyObj));

  const cmd = [
    "zero fetch",
    `--capability ${LLM_CAPABILITY}`,
    `'${LLM_URL}'`,
    `-d @${tmpFile}`,
    `-H "Content-Type:application/json"`,
    `--max-pay 0.05`,
    `--json`,
  ].join(" ");

  let result: string;
  try {
    result = execSync(cmd, { encoding: "utf-8", stdio: ["pipe", "pipe", "pipe"] });
  } finally {
    unlinkSync(tmpFile);
  }
  const parsed = JSON.parse(result);

  if (!parsed.ok) {
    throw new Error(`LLM gateway returned status ${parsed.status}: ${JSON.stringify(parsed.body)}`);
  }

  const content = parsed.body?.choices?.[0]?.message?.content;
  if (!content) {
    throw new Error(`No content in LLM response: ${JSON.stringify(parsed.body)}`);
  }

  return content as string;
}

function parseScript(raw: string): Script {
  const beatPattern =
    /\[(\d+:\d+[–-]\d+:\d+)\s*[—-]\s*(HOOK|STAKES|BENEFIT|TRUST BARRIER|CTA)\]\nSCENE_TAG:\s*(\S+)\n([\s\S]*?)(?=\[\d+:\d+|WORD_COUNT:|$)/g;

  const beats: ScriptBeat[] = [];
  let match;

  while ((match = beatPattern.exec(raw)) !== null) {
    const [, timeRange, label, sceneTag, content] = match;
    const lines = content
      .trim()
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);

    const labelMap: Record<string, ScriptBeat["label"]> = {
      HOOK: "HOOK",
      STAKES: "STAKES",
      BENEFIT: "BENEFIT",
      "TRUST BARRIER": "TRUST_BARRIER",
      CTA: "CTA",
    };

    beats.push({
      label: labelMap[label],
      timeRange,
      sceneTag,
      lines,
    });
  }

  const wordCountMatch = raw.match(/WORD_COUNT:\s*(\d+)/);
  const wordCount = wordCountMatch ? parseInt(wordCountMatch[1]) : 0;

  const fullText = beats
    .map((b) => b.lines.join(" "))
    .join(" ")
    .trim();

  return { beats, fullText, wordCount };
}

function buildScriptPrompt(program: ProgramInput): string {
  return `Write a 20-second script for this government program. Use ONLY the facts below — do not add any information not present here.

PROGRAM INPUT:
${JSON.stringify(program, null, 2)}

GOLDEN EXAMPLE (Fair Fares NYC — use this as your style and structure reference, NOT as content to copy):

[0:00–0:02 — HOOK]
SCENE_TAG: subway_turnstile_closeup
You're paying double for the subway.

[0:02–0:06 — STAKES]
SCENE_TAG: nyc_street_diverse_commuters
If you live in NYC and make under $18,000 a year —
or under $37,000 for a family of four —
you qualify for half-price MetroCard rides.

[0:06–0:12 — BENEFIT]
SCENE_TAG: hand_swiping_metrocard
That's $1.45 a ride instead of $2.90.
About $700 a year back in your pocket.

[0:12–0:17 — TRUST BARRIER]
SCENE_TAG: nyc_neighborhood_walk
It doesn't matter what your immigration status is.
You just need to be 18 to 64 and live in NYC.

[0:17–0:20 — CTA]
SCENE_TAG: cta_card
Apply at nyc dot gov slash fairfares.
Or call 3-1-1.

WORD_COUNT: 52

Now write the script for the program above.`;
}

export async function generateScript(
  program: ProgramInput,
  _language: "en" = "en"
): Promise<Script> {
  const raw = callLLM(SCRIPT_SYSTEM, buildScriptPrompt(program));
  return parseScript(raw);
}

export async function translateScript(
  script: Script,
  targetLanguage: "es" | "zh",
  program: ProgramInput
): Promise<Script> {
  const langNames: Record<string, string> = {
    es: "Spanish (Latin American, conversational — not Castilian)",
    zh: "Mandarin Chinese (Simplified, conversational spoken style for short-form video)",
  };

  const rawScript = script.beats
    .map(
      (b) =>
        `[${b.timeRange} — ${b.label.replace("_", " ")}]\nSCENE_TAG: ${b.sceneTag}\n${b.lines.join("\n")}`
    )
    .join("\n\n");

  const userPrompt = `Translate this English script to ${langNames[targetLanguage]}.

Dollar amounts, URLs (${program.cta_url}), and phone numbers (${program.how_to_apply.phone_help}) stay as-is.

ENGLISH SCRIPT:
${rawScript}

WORD_COUNT: ${script.wordCount}`;

  const raw = callLLM(TRANSLATE_SYSTEM, userPrompt);
  return parseScript(raw);
}
