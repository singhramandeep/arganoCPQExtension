// Shared pieces for the extension's webview pages. Build pages from these; the look is in theme.ts (see docs/UI-GUIDE.md).

import { placeTitle } from "../../shared/environment-tags.ts";
import type { EnvironmentPlace } from "../../shared/environments.ts";
import { guidePageCommand } from "../../shared/guides.ts";
import { withMode } from "../../shared/read-only.ts";
import { THEME } from "./theme.ts";

export function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

/** The band at the top of every page. It is red for a production environment. */
export interface Band {
  /** Plain text. */
  title: string;
  place?: EnvironmentPlace | null;
  /** Plain text under the title, used instead of the text made from `place`. */
  note?: string;
  /** HTML on the right, for example a picker. */
  controls?: string;
}

export interface PageInput {
  /** The page title; the band's title when left out. */
  title?: string;
  band: Band;
  body: string;
  script: string;
  nonce: string;
  cspSource: string;
  /** For a table with many columns: the page uses the whole window. */
  wide?: boolean;
  /** Draws the page blocked: it takes no clicks or typing. */
  inert?: boolean;
  /** The guide page about this page, for the Help link in the band. Null only for the guides and the Welcome page, which link to every guide. */
  help: string | null;
  /** The page shows pictures that ship with the extension. */
  hasImages?: boolean;
}

/** What kind of environment it is, as a sentence start. */
export const PLACE_KIND: Record<EnvironmentPlace["type"], string> = { prod: "Production, the live site", "non-prod": "Test environment" };

function placeNote(place: EnvironmentPlace | null | undefined): string {
  if (place === null || place === undefined) return "";
  return `${place.customer} / ${placeTitle(place)}, ${withMode(PLACE_KIND[place.type].toLowerCase(), place)}`;
}

function bandHtml({ title, place, note = placeNote(place), controls: ownControls = "" }: Band, help: string | null): string {
  const controls = `${ownControls}${help === null ? "" : `<a href="${escapeHtml(guidePageCommand(help))}">Help</a>`}`;
  return `<header class="band${place?.type === "prod" ? " prod" : ""}"><div><div><h1>${escapeHtml(title)}</h1>${note === "" ? "" : `<p>${escapeHtml(note)}</p>`}</div>${controls === "" ? "" : `<div class="bar">${controls}</div>`}</div></header>`;
}

/** A section with a heading, and its buttons on the right. All HTML except the title. */
export function part(title: string, body: string, actions = ""): string {
  const heading = `<h2>${escapeHtml(title)}</h2>`;
  return `<section class="part">${actions === "" ? heading : `<div class="head">${heading}<div class="bar">${actions}</div></div>`}${body}</section>`;
}

/** The first line of a page: what it is about on the left, its main buttons on the right. All HTML. */
export function lead(text: string, actions = ""): string {
  return `<div class="head lead"><div>${text}</div><div class="bar">${actions}</div></div>`;
}

/** A message that needs attention; put what matters in `<strong>`. HTML. */
export function note(body: string, kind: "ok" | "warning" | "error" | "" = ""): string {
  return `<div class="note${kind === "" ? "" : ` ${kind}`}">${body}</div>`;
}

/** Label and value pairs; rows without a value are left out. Labels are text, values HTML. */
export function facts(rows: readonly (readonly [label: string, value: string])[]): string {
  return `<dl class="facts">${rows.filter(([, value]) => value !== "").map(([label, value]) => `<dt>${escapeHtml(label)}</dt><dd>${value}</dd>`).join("")}</dl>`;
}

/** Column titles are text, rows are `<tr>` HTML. */
export function table(columns: readonly string[], rows: readonly string[]): string {
  return `<div class="scroll"><table><thead><tr>${columns.map((c) => `<th>${escapeHtml(c)}</th>`).join("")}</tr></thead><tbody>${rows.join("")}</tbody></table></div>`;
}

/** The theme colours a page can show, by VS Code's name: class in theme.ts and word. */
const SWATCHES: Readonly<Record<string, [name: string, word: string]>> = {
  "charts.orange": ["orange", "Orange"],
  "charts.red": ["red", "Red"],
  "charts.blue": ["blue", "Blue"],
  "charts.purple": ["purple", "Purple"],
  "charts.green": ["green", "Green"],
  disabledForeground: ["grey", "Grey"],
  errorForeground: ["alert", "Red"],
  "list.warningForeground": ["caution", "Orange"],
};

/** Only the dot, for text that already says what it means. */
export function colourDot(themeColor: string): string {
  const known = SWATCHES[themeColor];
  return known === undefined ? "" : `<span class="swatch ${known[0]}"></span>`;
}

/** A dot in a theme colour with the name of the colour beside it, so nobody depends on the colour alone. */
export function swatch(themeColor: string | undefined): string {
  const known = themeColor === undefined ? undefined : SWATCHES[themeColor];
  return known === undefined ? "No colour" : `<span class="swatch ${known[0]}"></span> ${known[1]}`;
}

/** Plain text items. */
export function bullets(items: readonly string[]): string {
  return `<ul>${items.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>`;
}

export function page(input: PageInput): string {
  const csp = `default-src 'none'; style-src 'unsafe-inline' ${input.cspSource}; script-src 'nonce-${input.nonce}';${input.hasImages === true ? ` img-src ${input.cspSource};` : ""}`;
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${escapeHtml(input.title ?? input.band.title)}</title><style>${THEME}</style></head>
<body${input.inert === true ? " inert" : ""}>${bandHtml(input.band, input.help)}
<main${input.wide === true ? ` class="wide"` : ""}>${input.body}</main>
<script nonce="${input.nonce}">${input.script}</script></body></html>`;
}
