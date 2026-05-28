import type { CostEntry, Language } from "./types";

// Simple terminal table without external deps that might break ESM
function pad(s: string, n: number): string {
  return s.length >= n ? s.slice(0, n) : s + " ".repeat(n - s.length);
}

function rpad(s: string, n: number): string {
  return s.length >= n ? s.slice(0, n) : " ".repeat(n - s.length) + s;
}

export function renderLedger(entries: CostEntry[], languages: Language[]): void {
  const total = entries.reduce((s, e) => s + e.costUSDC, 0);

  const cols = ["Step", "Lang", "Cost (USDC)"];
  const widths = [18, 6, 12];

  const hr = "+" + widths.map((w) => "-".repeat(w + 2)).join("+") + "+";
  const header =
    "| " +
    cols.map((c, i) => pad(c, widths[i])).join(" | ") +
    " |";

  const rows = entries.map(
    (e) =>
      "| " +
      [pad(e.step, widths[0]), pad(e.language, widths[1]), rpad(`$${e.costUSDC.toFixed(4)}`, widths[2])].join(
        " | "
      ) +
      " |"
  );

  const totalRow =
    "| " +
    [pad("TOTAL", widths[0]), pad("", widths[1]), rpad(`$${total.toFixed(4)}`, widths[2])].join(
      " | "
    ) +
    " |";

  console.log("\n\x1b[36m── Cost Ledger ──────────────────────\x1b[0m");
  console.log(hr);
  console.log(header);
  console.log(hr);
  rows.forEach((r) => console.log(r));
  console.log(hr);
  console.log(totalRow);
  console.log(hr);
  console.log();
}

export function renderFinalSummary(
  videos: { language: Language; path: string; costUSDC: number }[],
  totalCostUSDC: number,
  totalDurationMs: number
): void {
  const sec = (totalDurationMs / 1000).toFixed(1);
  console.log("\n\x1b[32m✓ Generation complete\x1b[0m");
  console.log(`  Total cost:  $${totalCostUSDC.toFixed(4)} USDC`);
  console.log(`  Total time:  ${sec}s\n`);
  for (const v of videos) {
    console.log(`  [${v.language.toUpperCase()}] ${v.path}  ($${v.costUSDC.toFixed(4)})`);
  }
  console.log();
}
