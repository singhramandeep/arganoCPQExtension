// The Change request document: the results of a search with a call to action, as Markdown and as PDF, for a developer.
// It holds customer code, so it goes only where the user saves it. Pure.

import type { BmlSearchQuery, BmlSearchResult } from "./bml-search.ts";
import { counted } from "./counted.ts";
import { buildStyledPdfDocument } from "./pdf-writer.ts";
import type { PdfBlock, Rgb } from "./pdf-writer.ts";
import type { ReplacePair } from "./saved-searches.ts";
import { categoryText, LEVEL_NOT_GIVEN } from "./search-table.ts";
import type { ResultFilters, ResultRow } from "./search-table.ts";
import { matcherOf, patternOf } from "./search-terms.ts";
import type { SearchOptions } from "./search-terms.ts";

/** Lines before and after a line that matters. */
const AROUND = 2;

export interface ChangeLine {
  number: number;
  text: string;
  /** A keyword or a text to replace is in it. */
  isMatch: boolean;
  /** After the replacements; only when they change the line. */
  suggested?: string;
  /** It has a new text already, so a replacement could do it twice. */
  isUnsure?: boolean;
}

export interface ChangeScript {
  name: string;
  location: string;
  path: string;
  place: string;
  type: string;
  level: string;
  added: string;
  modified: string;
  occurrences: number;
  notes: string[];
  /** Lines that are next to each other, in order. */
  groups: ChangeLine[][];
}

export interface ChangeRequest {
  title: string;
  customer: string;
  environment: string;
  author: string;
  /** When the document was made and when CPQ was asked, as the user reads it. */
  createdAt: string;
  searchedAt: string;
  description: string;
  callToAction: string;
  pairs: readonly ReplacePair[];
  /** The conditions in words, one per line. */
  conditions: string[];
  scripts: ChangeScript[];
}

/** Where the script is in CPQ, from what CPQ sends. An experiment: a commerce rule does not say its level. */
export function locationOf({ area, place, level, group, type }: ResultRow): string {
  const kind = [group, type].filter((part, at, all) => part !== "" && part !== all[at - 1]);
  if (area === "Configuration") return [area, level === "" ? place : `${place} (${level})`, ...kind].filter((part) => part !== "").join(" > ");
  return [area, level === LEVEL_NOT_GIVEN ? "" : level, ...kind].filter((part) => part !== "").join(" > ");
}

/** Whether the new text is there already. Not when it is only a piece of the old text, as with `/cpq/rest` that becomes `/cpq/`. */
function hasNewText(text: string, { from, to }: ReplacePair, options: SearchOptions): boolean {
  if (to.trim() === "") return false;
  const old = [...text.matchAll(patternOf(from, options))].map((match) => [match.index, match.index + match[0].length] as const);
  return [...text.matchAll(patternOf(to, options))].some(({ index, 0: found }) => !old.some(([start, end]) => start <= index && index + found.length <= end));
}

/** Every pair in its order, on one line. */
function suggestionFor(text: string, pairs: readonly ReplacePair[], options: SearchOptions): Pick<ChangeLine, "suggested" | "isUnsure"> {
  const has = (term: string): boolean => patternOf(term, options).test(text);
  const used = pairs.filter(({ from }) => has(from));
  if (used.length === 0) return {};
  if (used.some((pair) => hasNewText(text, pair, options))) return { isUnsure: true };
  const suggested = pairs.reduce((line, { from, to }) => line.replace(patternOf(from, options), () => to), text);
  return suggested === text ? {} : { suggested };
}

/** Every line with a keyword or a text to replace, with the lines around it. */
export function linesOfScript(code: string, query: BmlSearchQuery, pairs: readonly ReplacePair[]): ChangeLine[][] {
  const matcher = matcherOf(query);
  const ranges = matcher.ranges(code);
  const lines: ChangeLine[] = [];
  let start = 0;
  for (const text of code.split("\n")) {
    const end = start + text.length;
    const clean = text.replace(/\r$/, "");
    const suggestion = suggestionFor(clean, pairs, query);
    const isMatch = ranges.some(([from, to]) => from <= end && to > start) || suggestion.suggested !== undefined || suggestion.isUnsure === true;
    lines.push({ number: lines.length + 1, text: clean, isMatch, ...suggestion });
    start = end + 1;
  }
  const groups: ChangeLine[][] = [];
  const near = new Set(lines.flatMap(({ isMatch }, at) => (isMatch ? Array.from({ length: AROUND * 2 + 1 }, (_, i) => at - AROUND + i) : [])));
  lines.forEach((line, at) => {
    if (!near.has(at)) return;
    if (near.has(at - 1) && groups.length > 0) groups[groups.length - 1].push(line);
    else groups.push([line]);
  });
  return groups;
}

export function changeScript(row: ResultRow, result: BmlSearchResult, query: BmlSearchQuery, pairs: readonly ReplacePair[]): ChangeScript {
  const groups = linesOfScript(result.code, query, pairs);
  const notes: string[] = [];
  if (result.onlyLocal !== undefined) notes.push("Only on this computer: CPQ did not return this script, so the code is that of the local file.");
  else if (row.isDifferent) notes.push("Different on this computer: the code below is the version on the CPQ server.");
  if (groups.length === 0) notes.push("No line to show: the script was found by its name, or CPQ found it in another way.");
  const { name, place, level, modified, occurrences } = row;
  return { name, location: locationOf(row), path: result.location, place, type: categoryText(row), level, added: result.added, modified, occurrences, notes, groups };
}

const FILTER_WORDS = { area: "Area", place: "Process or product", level: "Level", group: "Rule group", type: "Script type" } as const;

/** The search in plain words, one condition per line. */
export function conditionsOf({ all, any, none, names, matchCase, wholeWord, ignoreComments }: BmlSearchQuery, filters: ResultFilters): string[] {
  const terms = (words: string, values: readonly string[] | undefined): string[] => (values === undefined || values.length === 0 ? [] : [`${words}: ${values.join(" | ")}`]);
  const options = [matchCase === true ? "match case" : "", wholeWord === true ? "whole word" : "", ignoreComments === true ? "ignore comments" : ""].filter((text) => text !== "");
  const listed = (Object.keys(FILTER_WORDS) as (keyof typeof FILTER_WORDS)[]).flatMap((key) => (filters[key] === "" ? [] : [`${FILTER_WORDS[key]}: ${filters[key]}`]));
  return [
    ...terms("Code contains all of", all),
    ...terms("Code contains any of", any),
    ...terms("Code does not contain", none),
    ...terms("Name contains all of", names?.all),
    ...terms("Name contains any of", names?.any),
    ...terms("Name does not contain", names?.none),
    ...(options.length === 0 ? [] : [`Options: ${options.join(", ")}`]),
    ...listed,
    ...(filters.since === "" ? [] : [`Modified on or after: ${filters.since}`]),
    ...(filters.onlyDifferent ? ["Only scripts that are different on the computer of the author"] : []),
  ];
}

const LOCATION_NOTE = "Locations are experimental: they come from the path that CPQ sends, which does not say the level of a commerce rule. The CPQ path is exact.";
const CHECK = "Check by hand: the line has the new text already.";

const pairText = ({ from, to }: ReplacePair): string => (to === "" ? `Remove "${from}"` : `Replace "${from}" with "${to}"`);
const changesOf = (script: ChangeScript): ChangeLine[] => script.groups.flat().filter((line) => line.suggested !== undefined || line.isUnsure === true);

/** `>` marks the lines that matter. */
function codeLines(group: readonly ChangeLine[]): string[] {
  const width = String(group[group.length - 1].number).length;
  return group.map(({ number, text, isMatch }) => `${isMatch ? ">" : " "} ${String(number).padStart(width)} | ${text}`);
}

/** Longer than any row of backticks in the text, so that code cannot end its own block. */
function fence(lines: readonly string[], language = ""): string {
  const longest = Math.max(2, ...lines.flatMap((line) => [...line.matchAll(/`+/g)].map(([ticks]) => ticks.length)));
  const ticks = "`".repeat(longest + 1);
  return [`${ticks}${language}`, ...lines, ticks].join("\n");
}

/** Text from CPQ or from a field, where Markdown must not read it. */
const plain = (text: string): string => text.replace(/\s+/g, " ").replace(/[\\`*_[\]<>#|~]/g, "\\$&");
const code = (text: string): string => {
  const longest = Math.max(0, ...[...text.matchAll(/`+/g)].map(([ticks]) => ticks.length));
  const ticks = "`".repeat(longest + 1);
  return longest === 0 && text.trim() === text && text !== "" ? `\`${text}\`` : `${ticks} ${text} ${ticks}`;
};
const inTable = (text: string): string => plain(text) || " ";

export function changeRequestMarkdown(request: ChangeRequest): string {
  const { title, customer, environment, author, createdAt, searchedAt, description, callToAction, pairs, conditions, scripts } = request;
  const parts: string[] = [
    `# ${plain(title)}`,
    [`- **Environment:** ${plain(`${customer} / ${environment}`)}`, ...(author === "" ? [] : [`- **Author:** ${plain(author)}`]), `- **Created:** ${createdAt}`, `- **Searched on CPQ:** ${searchedAt}`].join("\n"),
  ];
  // The user's own text may use Markdown.
  if (description.trim() !== "") parts.push(description.trim());
  if (callToAction.trim() !== "") parts.push("## Call to action", callToAction.trim());
  if (pairs.length > 0) parts.push("## Text to replace", pairs.map(({ from, to }, at) => `${at + 1}. ${to === "" ? `Remove ${code(from)}` : `Replace ${code(from)} with ${code(to)}`}`).join("\n"), "The suggested lines below come from a plain replacement of text. Check each one before you use it.");
  parts.push("## Search", conditions.map((line) => `- ${plain(line)}`).join("\n"));
  parts.push(
    `## Summary: ${counted(scripts.length, "script")}`,
    ["| # | Script | Type | Process or product | Level | Occurrences |", "| ---: | --- | --- | --- | --- | ---: |", ...scripts.map((s, at) => `| ${at + 1} | ${inTable(s.name)} | ${inTable(s.type)} | ${inTable(s.place)} | ${inTable(s.level)} | ${s.occurrences} |`)].join("\n"),
    "## Scripts",
    LOCATION_NOTE,
  );
  scripts.forEach((script, at) => {
    parts.push(
      `### ${at + 1}. ${plain(script.name)}`,
      "- [ ] Done",
      [
        `- **Location (experimental):** ${plain(script.location)}`,
        `- **CPQ path:** ${code(script.path)}`,
        ...(script.place === "" ? [] : [`- **Process or product:** ${plain(script.place)}`]),
        `- **Added:** ${plain(script.added) || "not known"}, **modified:** ${plain(script.modified) || "not known"}`,
        ...script.notes.map((note) => `- **Note:** ${plain(note)}`),
      ].join("\n"),
      ...script.groups.map((group) => fence(codeLines(group))),
    );
    const changes = changesOf(script);
    if (changes.length > 0) parts.push("**Suggested changes**");
    for (const { number, text, suggested } of changes) {
      parts.push(`Line ${number}, now:`, fence([text.trim()]), ...(suggested === undefined ? [`**${CHECK}**`] : ["Suggested:", fence([suggested.trim()])]));
    }
  });
  return `${parts.join("\n\n")}\n`;
}

/** What the fonts of the PDF have; the writer turns these typographic characters into plain ones. */
const CAN_PRINT = /[\x20-\x7E\t\r\n\u2013\u2014\u2018\u2019\u201C\u201D\u2022\u00D7]/;
const forPdf = (text: string): string => [...text.replace(/\t/g, "  ")].map((char) => (CAN_PRINT.test(char) ? char : "?")).join("");

/** The characters that the PDF would show as "?", each once. */
export const unprintable = (request: ChangeRequest): string[] => [...new Set(changeRequestMarkdown(request))].filter((char) => !CAN_PRINT.test(char));

const NAVY: Rgb = [0.039, 0.133, 0.251];
const BLUE: Rgb = [0, 0.467, 0.784];
const ICE: Rgb = [0.941, 0.961, 0.98];
const BORDER: Rgb = [0.81, 0.85, 0.9];
const TEXT: Rgb = [0.118, 0.161, 0.231];
const MUTED: Rgb = [0.392, 0.455, 0.545];
const AMBER: Rgb = [0.706, 0.325, 0.035];
const GREEN: Rgb = [0.082, 0.502, 0.239];
/** A box of code cannot go over the end of a page. */
const BOX_LINES = 25;
/** The writer breaks a line of code after about this many characters. */
const BOX_WIDTH = 100;

/** Pieces that fit on a page, also when one line is very long. */
function boxes(lines: readonly string[]): string[][] {
  const pieces = lines.flatMap((line) => {
    const text = forPdf(line);
    return text.length <= BOX_WIDTH ? [text] : Array.from({ length: Math.ceil(text.length / BOX_WIDTH) }, (_, i) => text.slice(i * BOX_WIDTH, (i + 1) * BOX_WIDTH));
  });
  return Array.from({ length: Math.ceil(pieces.length / BOX_LINES) }, (_, i) => pieces.slice(i * BOX_LINES, (i + 1) * BOX_LINES));
}

export function changeRequestPdf(request: ChangeRequest): Uint8Array {
  const { customer, environment, createdAt, searchedAt, description, callToAction, pairs, conditions, scripts } = request;
  const title = forPdf(request.title);
  const author = forPdf(request.author);
  const section = (text: string): PdfBlock => ({ kind: "section", title: forPdf(text), color: NAVY, accent: BLUE });
  const text = (words: string, more: Partial<Extract<PdfBlock, { kind: "paragraph" }>> = {}): PdfBlock[] => forPdf(words).split(/\r?\n/).map((line) => ({ kind: "paragraph", text: line, color: TEXT, ...more }));
  const box = (label: string, lines: readonly string[], accent: Rgb): PdfBlock[] =>
    boxes(lines).map((part, at) => ({ kind: "codeBox", label: at === 0 ? label : `${label} (continued)`, lines: part, bg: ICE, accent, labelColor: MUTED, codeColor: TEXT }));
  const blocks: PdfBlock[] = [{ kind: "banner", title, subtitle: forPdf(`${customer} / ${environment}`), meta: [...(author === "" ? [] : [`Author: ${author}`]), `Created: ${createdAt}. Searched on CPQ: ${searchedAt}.`], bg: NAVY, accent: BLUE }];
  if (unprintable(request).length > 0) blocks.push(...text('Some characters cannot be printed in this PDF and are shown as "?". The Markdown version has them.', { color: AMBER }));
  if (description.trim() !== "") blocks.push(...text(description.trim()));
  if (callToAction.trim() !== "") blocks.push(section("Call to action"), ...text(callToAction.trim()));
  if (pairs.length > 0) blocks.push(section("Text to replace"), ...pairs.flatMap((pair, at) => text(`${at + 1}. ${pairText(pair)}`)), ...text("The suggested lines come from a plain replacement of text. Check each one before you use it.", { color: MUTED }));
  blocks.push(section("Search"), ...conditions.flatMap((line) => text(line)), section(`Summary: ${counted(scripts.length, "script")}`), {
    kind: "table",
    columns: [{ header: "#", width: 0.06, align: "right" }, { header: "Script", width: 0.27 }, { header: "Type", width: 0.25 }, { header: "Process or product", width: 0.19 }, { header: "Level", width: 0.13 }, { header: "Found", width: 0.1, align: "right" }],
    rows: scripts.map((s, at) => [String(at + 1), { text: forPdf(s.name), bold: true }, forPdf(s.type), forPdf(s.place), forPdf(s.level), String(s.occurrences)]),
    headerBg: NAVY,
    stripeBg: ICE,
    border: BORDER,
    textColor: TEXT,
  }, section("Scripts"), ...text(LOCATION_NOTE, { color: MUTED }));
  scripts.forEach((script, at) => {
    blocks.push(
      section(`${at + 1}. ${script.name}`),
      ...text("[  ] Done", { font: "F2" }),
      ...text(`Location (experimental): ${script.location}`),
      ...text(`CPQ path: ${script.path}`),
      ...(script.place === "" ? [] : text(`Process or product: ${script.place}`)),
      ...text(`Added: ${script.added || "not known"}, modified: ${script.modified || "not known"}`),
      ...script.notes.flatMap((note) => text(note, { color: AMBER })),
      ...script.groups.flatMap((group) => box(`Lines ${group[0].number} to ${group[group.length - 1].number}`, codeLines(group), BLUE)),
    );
    for (const { number, text: now, suggested } of changesOf(script)) {
      blocks.push(...box(`Line ${number}, now`, [now.trim()], AMBER), ...(suggested === undefined ? text(CHECK, { color: AMBER, font: "F2" }) : box("Suggested", [suggested.trim()], GREEN)));
    }
  });
  return buildStyledPdfDocument(blocks, { title, author: author || undefined, headerText: title, footerLeft: "Oracle CPQ BML Workbench" });
}
