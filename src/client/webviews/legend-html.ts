// The legend: what the colours, marks and icons of the Argano CPQ Explorer mean. All rows come from the modules that decide them.

import { LARGE_TABLE_ICON, TABLE_LOOKS } from "../../shared/data-tables-explorer.ts";
import { LARGE_TABLE_RECORDS } from "../../shared/index-rules.ts";
import { INDEX_STATES } from "../../shared/index-states.ts";
import { markLegend, STATUS_THEME_COLORS, statusLegend } from "../../shared/script-status.ts";
import { escapeHtml, page, part, swatch, table } from "./html.ts";

const ICON_WORDS: Readonly<Record<(typeof TABLE_LOOKS)["none"]["icon"] | typeof LARGE_TABLE_ICON, string>> = {
  warning: "Triangle with an exclamation mark",
  "symbol-ruler": "Ruler",
  database: "Database, a stack of discs",
};

const row = (cells: readonly string[]): string => `<tr>${cells.map((c) => `<td>${c}</td>`).join("")}</tr>`;
const codes = (marks: readonly string[]): string => marks.map((m) => `<code>${escapeHtml(m)}</code>`).join(", ");

export function legendHtml(input: { nonce: string; cspSource: string }): string {
  const scripts = statusLegend().map((s) => row([codes(s.marks), swatch(STATUS_THEME_COLORS[s.color]), escapeHtml(s.words.join(" / ")), escapeHtml(s.meaning)]));
  const marks = markLegend().map((m) => row([codes([m.mark]), escapeHtml(m.meaning)]));
  const indexes = Object.values(INDEX_STATES).map((s) => row([swatch(s.color), escapeHtml(s.word), escapeHtml(s.meaning)]));
  const tables = Object.values(TABLE_LOOKS).map((l) => row([ICON_WORDS[l.icon], swatch(l.color), escapeHtml(l.meaning)]));
  const large = row([ICON_WORDS[LARGE_TABLE_ICON], "As above", `Large table: more than ${LARGE_TABLE_RECORDS.toLocaleString("en-US")} records. Always filter on an index.`]);
  const body = `${part("Scripts", `<p>The Argano CPQ Explorer shows the status in words with a coloured icon. The File Explorer and the editor tabs show the mark.</p>${table(["Mark", "Colour", "Status", "What it means"], scripts)}`)}
${part("Letters and signs of a mark", table(["Mark", "What it means"], marks))}
${part("Indexes of a data table", table(["Colour", "State", "What it means"], indexes))}
${part("Data tables", table(["Icon", "Colour", "What it means"], [...tables, large]))}`;
  return page({ band: { title: "Legend", note: "Colours, marks and icons of the Argano CPQ Explorer." }, body, script: "", nonce: input.nonce, cspSource: input.cspSource });
}
