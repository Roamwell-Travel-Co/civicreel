export interface ProgramInput {
  program_name: string;
  issuing_agency: string;
  one_line_summary: string;
  benefit: {
    what_you_get: string;
    concrete_value: string;
    estimated_annual_savings: string;
  };
  eligibility: {
    age: string;
    residency: string;
    income: string;
    income_examples: {
      household_of_1: string;
      household_of_4: string;
    };
    immigration_status: string;
    exclusions: string;
  };
  how_to_apply: {
    online: string;
    phone_help: string;
  };
  cta_url: string;
  verified_source_url: string;
}

export type Language = "en" | "es" | "zh";

export interface ScriptBeat {
  label: "HOOK" | "STAKES" | "BENEFIT" | "TRUST_BARRIER" | "CTA";
  timeRange: string;
  sceneTag: string;
  lines: string[];
}

export interface Script {
  beats: ScriptBeat[];
  fullText: string;
  wordCount: number;
}

export interface CaptionWord {
  word: string;
  startMs: number;
  endMs: number;
}

export interface VideoJob {
  program: ProgramInput;
  language: Language;
  script: Script;
  voicePath: string;
  captionWords: CaptionWord[];
  stockClips: StockClip[];
  outputPath: string;
}

export interface StockClip {
  path: string;
  sceneTag: string;
  startSec: number;
  durationSec: number;
}

export interface CostEntry {
  step: string;
  language: Language;
  costUSDC: number;
  provider?: string;
}

export interface RunSummary {
  program: string;
  languages: Language[];
  videos: { language: Language; path: string; costUSDC: number }[];
  totalCostUSDC: number;
  totalDurationMs: number;
  costBreakdown: CostEntry[];
}

export interface VoiceCapability {
  slug: string;
  fetchUrl: string;
}
