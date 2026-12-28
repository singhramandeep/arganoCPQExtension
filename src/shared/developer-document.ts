// The developer document of one script: a knowledge transfer text with the code split into explained segments. Pure.
// The model only says where each segment starts and what it does. The code, the links and the dependencies table are made here,
// so no line of code can be changed, left out or shown twice.

import { assignedNames, directCalls, libraryCalls, readIdentifiers, variablesInText, walk } from "./analysis.ts";
import { isSystemAttribute } from "./attribute-lists.ts";
import type { KnownCommerceAttributes } from "./attribute-lists.ts";
import { analyzeBmqlSql, extractBmqlQueries } from "./data-table-usage.ts";
import { HOW_TO_USE, howToUseSection, LIBRARIES_USED, librariesUsedSection, NO_QUESTION, parseLibraryNotes, prose, questionRules, questionSections, questionShape } from "./document-libraries.ts";
import type { CalledLibrary, LibraryNotes, LibraryQuestion, UsageFacts } from "./document-libraries.ts";
import { attributeReads } from "./meta-actions.ts";
import { NON_PARAMETER_NAMES } from "./meta.ts";
import type { ScriptMeta } from "./meta.ts";
import { parse } from "./parser.ts";
import { DOCUMENT_FOLDER } from "./pathing.ts";
import { extractJson, isObject, isText, oneOf, textList } from "./script-review.ts";
import { diagnosticsSection, numbered } from "./script-review-prompt.ts";

export const DOCUMENT_CATEGORIES = [
  "Initializations & State Flags",
  "Non-Standard / Custom Field Mappings",
  "Data Table Lookups (BMQL)",
  "Header / Pre-Loop Validations",
  "Loop & Line-Item Processing",
  "Payload Construction & External Calls",
  "Utility / Sub-Function Calls",
  "Commented / Legacy Code Blocks",
  "Output Assembly & Return Formatting",
] as const;

const MAX_BULLETS = 6;

export interface DocumentSegment {
  /** 1-based; the segment runs to the line before the next one starts. */
  startLine: number;
  category: (typeof DOCUMENT_CATEGORIES)[number];
  title: string;
  whatItDoes: string[];
  intent: string[];
  edgeCases: string[];
  /** 1-based numbers of other segments. */
  dependsOn: number[];
  feedsInto: number[];
}

export interface DeveloperDocument {
  overview: string;
  returnFormat: string;
  segments: DocumentSegment[];
  watchOuts: string[];
  /** What the model wrote about the libraries. */
  notes?: LibraryNotes;
}

export type DocumentParse = { ok: true; value: DeveloperDocument } | { ok: false; error: string };

const linesOf = (code: string): string[] => code.split(/\r?\n/);

function parseSegment(raw: unknown, index: number, count: number): DocumentSegment {
  const label = `Segment ${index + 1}`;
  if (!isObject(raw) || !isText(raw.title)) throw new Error(`${label} needs a title.`);
  if (typeof raw.startLine !== "number" || !Number.isInteger(raw.startLine) || raw.startLine < 1) throw new Error(`${label} needs a "startLine", a positive whole number.`);
  const list = (name: "whatItDoes" | "intent" | "edgeCases"): string[] => textList(raw[name] ?? [], `${label} ${name}`);
  const [whatItDoes, intent, edgeCases] = [list("whatItDoes"), list("intent"), list("edgeCases")];
  if (whatItDoes.length === 0) throw new Error(`${label} "whatItDoes" is empty.`);
  if (whatItDoes.length + intent.length + edgeCases.length > MAX_BULLETS) throw new Error(`${label} has too many bullets; use at most ${MAX_BULLETS} in total.`);
  const links = (value: unknown): number[] => (Array.isArray(value) ? [...new Set(value as number[])].filter((n) => Number.isInteger(n) && n >= 1 && n <= count && n !== index + 1) : []);
  const category = oneOf(raw.category, DOCUMENT_CATEGORIES, "category");
  return { startLine: raw.startLine, category, title: raw.title, whatItDoes, intent, edgeCases, dependsOn: links(raw.dependsOn), feedsInto: links(raw.feedsInto) };
}

/** Parts of the code that must not be cut: block comments, simple statements, and the head of an `if`, `for` or `while`. */
function uncuttable(code: string): { start: number; end: number }[] {
  const { program, comments } = parse(code);
  const spans: { start: number; end: number }[] = comments.filter((c) => c.block);
  walk(program, (node) => {
    if (node.kind === "Assign" || node.kind === "ExpressionStatement" || node.kind === "Print" || node.kind === "Return") spans.push(node);
    else if (node.kind === "For" || node.kind === "While") spans.push({ start: node.start, end: node.body.start });
    else if (node.kind === "If") node.branches.forEach((b, i) => spans.push({ start: i === 0 ? node.start : b.condition.start, end: b.body.start }));
  });
  return spans;
}

/** Moves a segment that starts inside a statement or block comment up to the line where that statement or comment starts. */
function wholeStatements(segments: readonly DocumentSegment[], code: string): DocumentSegment[] {
  const spans = uncuttable(code);
  const starts = [0, ...[...code.matchAll(/\n/g)].map((m) => m.index + 1)];
  const lineOf = (offset: number): number => starts.filter((start) => start <= offset).length - 1;
  return segments.map((segment) => {
    let line = segment.startLine - 1;
    for (;;) {
      const text = code.slice(starts[line], starts[line + 1] ?? code.length);
      const first = starts[line] + (text.length - text.trimStart().length);
      const cut = spans.find((s) => s.start < first && first < s.end && lineOf(s.start) < line);
      if (cut === undefined) return { ...segment, startLine: line + 1 };
      line = lineOf(cut.start);
    }
  });
}

/** Reads the model's reply. On failure the error says what to fix, so it can go back to the model. */
export function parseDocumentReply(reply: string, code: string, question: LibraryQuestion = NO_QUESTION): DocumentParse {
  try {
    const raw = extractJson(reply);
    if (!isObject(raw)) throw new Error("The reply is not a JSON object.");
    if (!isText(raw.overview) || !isText(raw.returnFormat)) throw new Error('"overview" and "returnFormat" must be non-empty text.');
    const list = raw.segments;
    if (!Array.isArray(list) || list.length === 0) throw new Error('"segments" must be a list with at least one segment.');
    const given = list.map((segment, i) => parseSegment(segment, i, list.length));
    const lines = linesOf(code);
    given.forEach((segment, i) => {
      if (segment.startLine > lines.length) throw new Error(`Segment ${i + 1} starts at line ${segment.startLine}, but the script has ${lines.length} lines.`);
    });
    const segments = wholeStatements(given, code);
    segments.forEach((segment, i) => {
      if (i > 0 && segment.startLine <= segments[i - 1].startLine) throw new Error(`Segment ${i + 1} must start after the start of the one before it, at the start of a statement or comment.`);
    });
    segments.forEach((_segment, i) => {
      if (lines.slice(i === 0 ? 0 : segments[i].startLine - 1, (segments[i + 1]?.startLine ?? lines.length + 1) - 1).every((line) => line.trim() === "")) throw new Error(`Segment ${i + 1} holds only blank lines.`);
    });
    return { ok: true, value: { overview: raw.overview, returnFormat: raw.returnFormat, segments, watchOuts: textList(raw.watchOuts ?? [], "watchOuts"), notes: parseLibraryNotes(reply, question) } };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}

export interface SegmentCode {
  /** First and last line that is not blank, 1-based. */
  from: number;
  to: number;
  /** All lines of the segment, blank ones at the ends included. */
  lines: string[];
}

/** The script cut at the segment starts. The first segment also gets anything before it. */
export function codeOfSegments(document: DeveloperDocument, code: string): SegmentCode[] {
  const all = linesOf(code);
  return document.segments.map((segment, i) => {
    const start = i === 0 ? 0 : segment.startLine - 1;
    const lines = all.slice(start, document.segments[i + 1] === undefined ? all.length : document.segments[i + 1].startLine - 1);
    const filled = lines.flatMap((line, n) => (line.trim() === "" ? [] : [n]));
    return { from: start + (filled[0] ?? 0) + 1, to: start + (filled.at(-1) ?? lines.length - 1) + 1, lines };
  });
}

/** What the script reads and calls, taken from the code and its Meta file, never from the model. */
export interface ScriptFacts {
  parameters: string[];
  header: string[];
  line: string[];
  system: string[];
  tables: string[];
  libraries: string[];
  external: string[];
  returnType: string | null;
}

const EXTERNAL_CALL = /^(urldata|urlmultipart|sendemail|sendmail|invoke$)/i;

const sorted = (values: Iterable<string>): string[] => [...new Set(values)].sort();

/** With `known` loaded, a name that is neither known nor declared in the Meta file is not listed: it is no attribute. */
export function scriptFacts(input: { code: string; meta: ScriptMeta | null; known?: KnownCommerceAttributes }): ScriptFacts {
  const { code, meta, known } = input;
  const { program } = parse(code);
  const parameters = meta?.parameters ?? [];
  const assigned = assignedNames(program);
  const own = new Set(parameters.map((p) => p.name));
  const queries = extractBmqlQueries(program, code).map((q) => q.sql);
  const read = [...readIdentifiers(program).map((id) => id.name), ...queries.flatMap((sql) => variablesInText(sql))];
  const declared = new Set([...(meta?.mainDocAttributes ?? []), ...(meta?.systemAttributes ?? []), ...(meta?.attributes ?? [])]);
  const isSystem = (name: string): boolean => isSystemAttribute(name, known);
  // NON_PARAMETER_NAMES holds lower-case names, such as `transactionline`.
  const isAttribute = (name: string): boolean => !own.has(name) && !NON_PARAMETER_NAMES.has(name.toLowerCase()) && (declared.has(name) || (!assigned.has(name) && (known === undefined || known.mainDoc.has(name) || isSystem(name))));
  const bare = [...read, ...assigned].filter(isAttribute);
  const onLine = [...attributeReads(program, parameters).onLine];
  const tables = queries.flatMap((sql) => {
    const analyzed = analyzeBmqlSql(sql);
    return analyzed === null ? ["A query built while the script runs"] : analyzed.tables.map((t) => `${t.name} (${analyzed.verb})`);
  });
  return {
    parameters: parameters.map((p) => `${p.name} (${p.type})`),
    header: sorted(bare.filter((name) => !isSystem(name))),
    line: sorted(onLine.filter((name) => !isSystem(name))),
    system: sorted([...bare, ...onLine].filter(isSystem)),
    tables: sorted(tables),
    libraries: sorted(libraryCalls(program).map((c) => `${c.kind}.${c.name}`)),
    external: sorted(directCalls(program).map((c) => c.name).filter((name) => EXTERNAL_CALL.test(name))),
    returnType: meta?.returnType ?? null,
  };
}

export interface DocumentPromptInput {
  scriptName: string;
  code: string;
  /** The `-meta.json` text, or null when the script has none. */
  meta: string | null;
  /** What the editor's own rules report, for the watch-outs. */
  diagnostics: readonly { line: number; message: string }[];
  /** The libraries to explain, and whether an example is wanted. */
  question?: LibraryQuestion;
}

export function buildDocumentPrompt(input: DocumentPromptInput): string {
  const { question = NO_QUESTION } = input;
  return [
    `You are a senior Oracle CPQ architect. Explain the BML script \`${input.scriptName}\` to a new developer who has to take it over, segment by segment.`,
    [
      "## Rules",
      "- Split the whole script, in order, into logical blocks that can be understood on their own. Group closely related queries; split large blocks. A category can be used more than once; use only categories that appear in the script.",
      "- Give only the line where each segment starts. It runs to the line before the next one, so the segments cover every line. Start a segment at a statement or at the comment above it, never in the middle of a statement.",
      "- Do not repeat code: the document shows the exact code above your explanation.",
      `- Explain each segment in 3 to ${MAX_BULLETS} short bullets in total: what it does, the business rule or intent, and the key edge cases.`,
      "- Link segments by data flow: dependsOn lists the segments that fill its inputs, feedsInto the ones that use its results.",
      "- Do not invent business context that the code does not show. When the meaning of a custom field is not clear, say so plainly.",
      "- watchOuts: concrete bugs, dead or commented code, hardcoded credentials, unindexed or inefficient BMQL and CPQ behaviour that is not obvious, each with its line. Use [] when there are none. For a credential name only its line and kind; never write its value.",
      ...questionRules(question),
      "- Write plain English in short sentences.",
    ].join("\n"),
    [
      "## Output",
      "Reply with only a JSON object and nothing else (no markdown fence, no prose), in this shape:",
      "{",
      '  "overview": "2 or 3 sentences: the purpose of the script and when it runs, as far as the code shows",',
      '  "returnFormat": "what it returns and how that text is built",',
      `  "segments": [{ "startLine": 1, "category": "${DOCUMENT_CATEGORIES.join(" | ")}", "title": "short name",`,
      '                 "whatItDoes": ["..."], "intent": ["..."], "edgeCases": ["..."], "dependsOn": [1], "feedsInto": [3] }],',
      ...questionShape(question),
      '  "watchOuts": ["..."]',
      "}",
      '"startLine" is the 1-based line in the numbered code below. "dependsOn" and "feedsInto" hold segment numbers, counted from 1.',
    ].join("\n"),
    `## Reported by the editor\n${diagnosticsSection(input.diagnostics)}`,
    `## Meta file\n${input.meta ?? "No meta file."}`,
    ...questionSections(question),
    `## Script (line numbers added for reference)\n${numbered(input.code)}`,
  ].join("\n\n");
}

/** The question at the top of the model picker: what goes to the model, and how much. */
export function documentConsentText(scriptName: string, lines: number, tokens: number, libraries: readonly CalledLibrary[] = []): string {
  const names = (list: readonly CalledLibrary[]): string => list.map(({ name }) => name).join(", ");
  const sent = libraries.filter(({ code }) => code !== null);
  const described = libraries.filter(({ code, isHere }) => isHere && code === null);
  const also = [sent.length === 0 ? "" : ` and the code of ${names(sent)}`, described.length === 0 ? "" : ` and the description, parameters and summary of ${names(described)}`].join("");
  return `Send ${scriptName} (${lines} ${lines === 1 ? "line" : "lines"}, about ${tokens.toLocaleString("en-US")} tokens with the instructions) and its -meta.json${also} to an AI model to write a developer document?`;
}

/** The anchor that GitHub and the VS Code Markdown preview give a heading. */
export function headingSlug(heading: string): string {
  return heading.trim().toLowerCase().replace(/[^\p{L}\p{N}_\s-]/gu, "").replace(/\s/g, "-");
}

/** Shows text as it is: a name such as `_x_` in a heading would become italic, and its anchor would lose the underscores. */
const plain = (text: string): string => text.replace(/[\\`*_<>[\]]/g, "\\$&");
const link = (heading: string): string => `[${plain(heading)}](#${headingSlug(heading)})`;
const oneLine = (text: string): string => text.replace(/\s+/g, " ").trim();

function codeBlock({ lines, from, to }: SegmentCode, offset: number): string {
  const text = lines.slice(from - 1 - offset, to - offset).join("\n");
  const longest = Math.max(2, ...[...text.matchAll(/`+/g)].map((m) => m[0].length));
  const fence = "`".repeat(longest + 1);
  return `${fence}bml\n${text}\n${fence}`;
}

/** Whether the document was made from this code: its code blocks hold the whole script. Blank lines between the parts are not in it. */
export function isDocumentOf(markdown: string, code: string): boolean {
  const filled = (text: string): string[] => linesOf(text).filter((line) => line.trim() !== "").map((line) => line.trimEnd());
  const blocks = [...markdown.replace(/\r\n/g, "\n").matchAll(/^(`{3,})bml\n([\s\S]*?)\n\1$/gm)].flatMap((m) => filled(m[2]));
  return blocks.join("\n") === filled(code).join("\n");
}

function dependenciesTable(facts: ScriptFacts, returnFormat: string): string {
  const cell = (text: string): string => oneLine(text).replace(/\|/g, "\\|");
  const names = (values: readonly string[]): string => (values.length === 0 ? "None" : values.map((v) => `\`${cell(v)}\``).join(", "));
  const rows: [string, string][] = [
    ["Parameters", names(facts.parameters)],
    ["Header attributes", names(facts.header)],
    ["Line attributes", names(facts.line)],
    ["System attributes", names(facts.system)],
    ["Data tables queried", names(facts.tables)],
    ["Util and Commerce libraries called", names(facts.libraries)],
    ["External calls", names(facts.external)],
    ["Return", `${facts.returnType === null ? "" : `\`${facts.returnType}\`: `}${cell(returnFormat)}`],
  ];
  return ["| Touchpoint | Used here |", "|---|---|", ...rows.map(([label, value]) => `| ${label} | ${value} |`)].join("\n");
}

export interface RenderInput {
  scriptName: string;
  document: DeveloperDocument;
  code: string;
  facts: ScriptFacts;
  model: string;
  /** `2026-12-24` */
  date: string;
  /** The libraries to explain; empty when the user leaves them out. */
  libraries?: readonly CalledLibrary[];
  /** Null for a script that is no library. */
  usage?: UsageFacts | null;
}

const [OVERVIEW, DEPENDENCIES, SEGMENTS, WATCH_OUTS] = ["Executive overview", "Dependencies and touchpoints", "Segments", "Watch-outs and gotchas"];

export function renderDeveloperDocument({ scriptName, document, code, facts, model, date, libraries = [], usage = null }: RenderInput): string {
  const { notes = { libraries: new Map(), example: null } } = document;
  const extra: [string, string | null][] = [
    [HOW_TO_USE, usage === null ? null : howToUseSection(usage, notes.example)],
    [LIBRARIES_USED, librariesUsedSection(libraries, notes)],
  ];
  const shown = extra.filter((part): part is [string, string] => part[1] !== null);
  const { segments } = document;
  const headings = segments.map((s, i) => `${i + 1}. ${s.category}: ${oneLine(s.title)}`);
  const blocks = codeOfSegments(document, code);
  const flow = (numbers: readonly number[]): string => (numbers.length === 0 ? "None" : numbers.map((n) => link(headings[n - 1])).join(", "));
  const bullets = (label: string, texts: readonly string[]): string[] => texts.map((text) => `- **${label}:** ${prose(text)}`);
  const sections = segments.map((s, i) => {
    const block = blocks[i];
    return [
      `### ${plain(headings[i])}`,
      block.from === block.to ? `Line ${block.from}` : `Lines ${block.from} to ${block.to}`,
      codeBlock(block, i === 0 ? 0 : s.startLine - 1),
      [...bullets("What it does", s.whatItDoes), ...bullets("Intent", s.intent), ...bullets("Edge case", s.edgeCases)].join("\n"),
      `**Depends on:** ${flow(s.dependsOn)}  \n**Feeds into:** ${flow(s.feedsInto)}`,
    ].join("\n\n");
  });
  return `${[
    `# Developer document: ${scriptName}`,
    `_Written by ${model} on ${date} from the script as it was then. The code and the dependencies table come from the script itself; check the explanations before you rely on them. This file holds customer code._`,
    "## Contents",
    [`- ${link(OVERVIEW)}`, `- ${link(DEPENDENCIES)}`, `- ${link(SEGMENTS)}`, ...headings.map((h) => `  - ${link(h)}`), ...shown.map(([title]) => `- ${link(title)}`), `- ${link(WATCH_OUTS)}`].join("\n"),
    `## ${OVERVIEW}`,
    prose(document.overview).replace(/^(?=[#>]|[-+*] )/, "\\"),
    `## ${DEPENDENCIES}`,
    dependenciesTable(facts, document.returnFormat),
    `## ${SEGMENTS}`,
    ...sections,
    ...shown.flatMap(([title, text]) => [`## ${title}`, text]),
    `## ${WATCH_OUTS}`,
    document.watchOuts.length === 0 ? "None identified." : document.watchOuts.map((w) => `- ${prose(w)}`).join("\n"),
  ].join("\n\n")}\n`;
}

/** True for the file of a document itself. The menus in package.json use the same pattern. */
export const isDocumentPath = (path: string): boolean => /[\\/]bml-developer-docs[\\/].+\.md$/i.test(path);

export function developerDocumentPath(envRoot: string, script: { process: string | null; varName: string }): string {
  return [envRoot, DOCUMENT_FOLDER, ...(script.process === null ? [] : [script.process]), `${script.varName}.md`].join("/");
}
