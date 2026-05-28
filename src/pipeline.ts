import { mkdirSync, writeFileSync } from "fs";
import path from "path";
import type {
  ProgramInput,
  Language,
  CostEntry,
  RunSummary,
  Script,
  StockClip,
} from "./types";
import { generateScript, translateScript } from "./script";
import { generateVoiceover, reviewVoice } from "./voice";
import { deriveCaption } from "./captions";
import { assembleVideo } from "./assemble";
import { fetchStockClips } from "./visuals";
import { renderLedger } from "./ledger";

interface PipelineOptions {
  program: ProgramInput;
  languages: Language[];
  outputDir: string;
  pexelsApiKey?: string;
}

async function processLanguage(
  program: ProgramInput,
  language: Language,
  englishScript: Script,
  idx: number,
  total: number,
  outputDir: string,
  sharedClips: StockClip[],
  costEntries: CostEntry[]
): Promise<{ language: Language; path: string; costBefore: number; costAfter: number }> {
  const tag = `[${idx}/${total}] ${language.toUpperCase()}`;
  const costBefore = costEntries.reduce((s, e) => s + e.costUSDC, 0);

  console.log(`\n${tag}: Starting...`);

  // Script (translate if not English)
  let script: Script;
  if (language === "en") {
    script = englishScript;
    console.log(`  ${tag}: Script ready (${script.wordCount} words)`);
  } else {
    process.stdout.write(`  ${tag}: Translating script... `);
    script = await translateScript(englishScript, language as "es" | "zh", program);
    costEntries.push({ step: "translation", language, costUSDC: 0.01 });
    console.log(`done (${script.wordCount} words)`);
  }

  // Voice
  process.stdout.write(`  ${tag}: Generating voiceover... `);
  const { path: voicePath, runId } = await generateVoiceover(
    script.fullText,
    language,
    outputDir,
    costEntries
  );
  console.log(`done`);

  // Captions
  const captionWords = deriveCaption(script, voicePath);
  console.log(`  ${tag}: Captions derived (${captionWords.length} words)`);

  // Assemble — all languages share the same scene images (generated once for EN)
  process.stdout.write(`  ${tag}: Assembling video... `);
  const outputPath = path.join(outputDir, `civicreel_${language}.mp4`);
  const audioDurationMs = captionWords.length > 0
    ? captionWords[captionWords.length - 1].endMs
    : 20000;

  assembleVideo({
    voicePath,
    captionWords,
    outputPath,
    program,
    stockClips: sharedClips,
    audioDurationMs,
  });
  console.log(`done`);
  console.log(`  ${tag}: → ${outputPath}`);

  if (runId) {
    await reviewVoice(
      runId,
      true,
      `20-second social media video voiceover in ${language}. Natural pace, clean output. Used for gov program outreach video.`
    );
  }

  const costAfter = costEntries.reduce((s, e) => s + e.costUSDC, 0);
  return { language, path: outputPath, costBefore, costAfter };
}

export async function runPipeline(options: PipelineOptions): Promise<RunSummary> {
  const { program, languages, outputDir, pexelsApiKey } = options;

  mkdirSync(outputDir, { recursive: true });

  const costEntries: CostEntry[] = [];
  const startMs = Date.now();

  // Script generation
  console.log(`\nGenerating script for ${program.program_name}...`);
  const englishScript = await generateScript(program, "en");
  costEntries.push({ step: "script", language: "en", costUSDC: 0.02 });
  console.log(`Script ready: ${englishScript.wordCount} words`);
  console.log(`\n--- Script Preview ---`);
  for (const beat of englishScript.beats) {
    console.log(`[${beat.label}] ${beat.lines.join(" | ")}`);
  }
  console.log(`----------------------\n`);

  renderLedger(costEntries, languages);

  // Generate scene images once (FLUX via Zero), reused across all language variants
  console.log(`Generating scene images via Zero...`);
  const sharedClips = await fetchStockClips(englishScript, pexelsApiKey, outputDir);
  if (sharedClips.length > 0) {
    const imageCost = sharedClips.length * 0.035;
    costEntries.push({ step: "images (FLUX)", language: "en", costUSDC: imageCost });
  }
  renderLedger(costEntries, languages);

  const results: RunSummary["videos"] = [];
  const total = languages.length;

  // English first
  if (languages.includes("en")) {
    const r = await processLanguage(
      program, "en", englishScript, 1, total, outputDir, sharedClips, costEntries
    );
    results.push({ language: r.language, path: r.path, costUSDC: r.costAfter - r.costBefore });
    renderLedger(costEntries, languages);
  }

  // Other languages in parallel, reusing the same images
  const others = languages.filter((l) => l !== "en");
  if (others.length > 0) {
    const parallelResults = await Promise.all(
      others.map((lang, i) =>
        processLanguage(
          program,
          lang,
          englishScript,
          (languages.includes("en") ? 1 : 0) + i + 1,
          total,
          outputDir,
          sharedClips,
          costEntries
        )
      )
    );

    for (const r of parallelResults) {
      results.push({ language: r.language, path: r.path, costUSDC: r.costAfter - r.costBefore });
    }
    renderLedger(costEntries, languages);
  }

  const totalDurationMs = Date.now() - startMs;
  const totalCostUSDC = costEntries.reduce((s, e) => s + e.costUSDC, 0);

  const summary: RunSummary = {
    program: program.program_name,
    languages,
    videos: results,
    totalCostUSDC,
    totalDurationMs,
    costBreakdown: costEntries,
  };

  writeFileSync(
    path.join(outputDir, "run_summary.json"),
    JSON.stringify(summary, null, 2)
  );

  return summary;
}
