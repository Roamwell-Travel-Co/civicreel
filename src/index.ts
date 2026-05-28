#!/usr/bin/env node
import { readFileSync } from "fs";
import path from "path";
import { Command } from "commander";
import type { ProgramInput, Language } from "./types";
import { runPipeline } from "./pipeline";
import { renderFinalSummary } from "./ledger";

const program = new Command();

program
  .name("civicreel")
  .description("Government program flyers → vertical short-form videos")
  .version("1.0.0");

program
  .command("generate <input>")
  .description("Generate vertical videos from a program JSON file")
  .option(
    "--languages <langs>",
    "Comma-separated language codes: en,es,zh",
    "en"
  )
  .option("--output <dir>", "Output directory", "./outputs")
  .option("--pexels-key <key>", "Pexels API key for stock footage")
  .action(async (inputFile: string, opts: { languages: string; output: string; pexelsKey?: string }) => {
    // Load and validate input
    let programInput: ProgramInput;
    try {
      const raw = readFileSync(path.resolve(inputFile), "utf-8");
      programInput = JSON.parse(raw) as ProgramInput;
    } catch (err) {
      console.error(`Error loading ${inputFile}: ${String(err)}`);
      process.exit(1);
    }

    const languages = opts.languages
      .split(",")
      .map((l) => l.trim().toLowerCase()) as Language[];
    const validLangs: Language[] = ["en", "es", "zh"];
    for (const lang of languages) {
      if (!validLangs.includes(lang)) {
        console.error(`Invalid language: ${lang}. Must be one of: en, es, zh`);
        process.exit(1);
      }
    }

    const pexelsApiKey =
      opts.pexelsKey ?? process.env.PEXELS_API_KEY ?? undefined;

    // Cost estimate
    const voiceCost = languages.length * 0.01;
    const scriptCost = 0.02;
    const translateCost = languages.filter((l) => l !== "en").length * 0.01;
    const estimatedTotal = voiceCost + scriptCost + translateCost;

    console.log(`\n\x1b[1mCivicReel\x1b[0m — ${programInput.program_name}`);
    console.log(`Generating ${languages.length} video(s): ${languages.join(", ").toUpperCase()}`);
    console.log(`Estimated cost: $${estimatedTotal.toFixed(2)} USDC`);
    console.log(`Output: ${path.resolve(opts.output)}\n`);

    try {
      const summary = await runPipeline({
        program: programInput,
        languages,
        outputDir: path.resolve(opts.output),
        pexelsApiKey,
      });

      renderFinalSummary(summary.videos, summary.totalCostUSDC, summary.totalDurationMs);

      console.log(`Run summary saved to: ${path.join(path.resolve(opts.output), "run_summary.json")}`);
    } catch (err) {
      console.error(`\nPipeline failed: ${String(err)}`);
      process.exit(1);
    }
  });

program.parse(process.argv);
