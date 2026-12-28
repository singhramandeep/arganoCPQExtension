// The two parts of a developer document about libraries: "Libraries used" explains the libraries a script calls, and
// "How to use it" shows how a library is called. The model writes only the explanations; parameters, return types and
// the real calls come from the files, and the real calls are never sent to a model. Pure.

import { counted } from "./counted.ts";
import { countLines } from "./library-directory.ts";
import type { ScriptMeta } from "./meta.ts";
import { extractJson, isObject, isText } from "./script-review.ts";

export const LIBRARIES_USED = "Libraries used";
export const HOW_TO_USE = "How to use it";

const MAX_EXAMPLES = 5;
/** Lines shown before and after a call. */
const AROUND = 2;

/** A library the script calls. */
export interface CalledLibrary {
  /** For example `util.round2`. */
  name: string;
  /** False when it is not on this computer. */
  isHere: boolean;
  meta: Pick<ScriptMeta, "description" | "parameters" | "returnType"> | null;
  /** The saved summary from the library directory. */
  summary: string | null;
  /** Null when the user does not send it. */
  code: string | null;
  /** The libraries it calls itself; they are only named. */
  calls: readonly string[];
  /** Its own developer document, relative to the one that is made; null when there is none. */
  documentHref: string | null;
}

export interface LibraryNote {
  whatItDoes: string;
  howItIsUsed: string;
  /** What each parameter means, by its name. */
  parameters: Map<string, string>;
}

/** A call of the library in a script of the user. */
export interface RealCall {
  name: string;
  location: string;
  href: string;
  /** Lines of the script, from `from`, 1-based. */
  lines: string[];
  from: number;
}

export interface MadeUpExample {
  code: string;
  explanation: string;
}

export interface LibraryNotes {
  libraries: Map<string, LibraryNote>;
  example: MadeUpExample | null;
}

export interface LibraryQuestion {
  /** The libraries to explain; those that are not on this computer are only named. */
  libraries: readonly CalledLibrary[];
  /** True for a library that nothing on this computer calls. */
  wantsExample: boolean;
}

export const NO_QUESTION: LibraryQuestion = { libraries: [], wantsExample: false };

const explained = ({ libraries }: LibraryQuestion): CalledLibrary[] => libraries.filter((library) => library.isHere);

export function questionRules(question: LibraryQuestion): string[] {
  return [
    ...(explained(question).length === 0 ? [] : [`- Explain each library under "Libraries the script calls" once, for a developer who does not know it: what it does in 1 to 3 sentences, what each parameter means, and how this script uses it and what it does with the result. Say so when its code is not given and something is not certain.`]),
    ...(question.wantsExample ? [`- This script is a library that no other script calls yet. Write one short BML example of a call with made-up values, and explain it in 1 or 2 sentences.`] : []),
  ];
}

/** Lines of the JSON shape, for before its closing brace. */
export function questionShape(question: LibraryQuestion): string[] {
  return [
    ...(explained(question).length === 0 ? [] : ['  "libraries": [{ "name": "util.name", "whatItDoes": "...", "howItIsUsed": "...", "parameters": [{ "name": "...", "meaning": "..." }] }],']),
    ...(question.wantsExample ? ['  "example": { "code": "BML lines", "explanation": "..." },'] : []),
  ];
}

const typed = (meta: CalledLibrary["meta"]): string => (meta === null || meta.parameters.length === 0 ? "none" : meta.parameters.map((p) => `${p.name} (${p.type})`).join(", "));

export function questionSections(question: LibraryQuestion): string[] {
  const libraries = explained(question);
  if (libraries.length === 0) return [];
  const texts = libraries.map(({ name, meta, summary, code }) =>
    [`### ${name}`, `Description: ${meta?.description.trim() || "none"}`, `Parameters: ${typed(meta)}`, `Returns: ${meta?.returnType ?? "not known"}`, ...(summary === null ? [] : [`Summary: ${summary}`]), code === null ? "Its code is not given." : `Code:\n${code}`].join("\n"),
  );
  return [`## Libraries the script calls\n${texts.join("\n\n")}`];
}

/** Reads the parts about libraries from the model's reply; throws with what to fix. */
export function parseLibraryNotes(reply: string, question: LibraryQuestion): LibraryNotes {
  const raw = extractJson(reply);
  const given = isObject(raw) && Array.isArray(raw.libraries) ? raw.libraries.filter(isObject) : [];
  const libraries = new Map(
    explained(question).map(({ name }) => {
      const note = given.find((entry) => isText(entry.name) && entry.name.toLowerCase() === name.toLowerCase());
      if (note === undefined || !isText(note.whatItDoes) || !isText(note.howItIsUsed)) throw new Error(`"libraries" must have an entry for ${name} with "whatItDoes" and "howItIsUsed".`);
      const parameters = Array.isArray(note.parameters) ? note.parameters.filter(isObject) : [];
      const meanings = parameters.flatMap((p): [string, string][] => (isText(p.name) && isText(p.meaning) ? [[p.name, p.meaning]] : []));
      return [name, { whatItDoes: note.whatItDoes, howItIsUsed: note.howItIsUsed, parameters: new Map(meanings) }] as const;
    }),
  );
  if (!question.wantsExample) return { libraries, example: null };
  const example = isObject(raw) ? raw.example : undefined;
  if (!isObject(example) || !isText(example.code) || !isText(example.explanation)) throw new Error('"example" must have "code" and "explanation".');
  return { libraries, example: { code: example.code, explanation: example.explanation } };
}

/** Up to five calls: first one of each script, then more of the same scripts. */
export function chooseCalls<T extends { lines: readonly number[] }>(users: readonly T[]): { user: T; line: number }[] {
  const longest = Math.max(0, ...users.map((user) => user.lines.length));
  const rounds = Array.from({ length: longest }, (_, round) => users.flatMap((user) => (user.lines[round] === undefined ? [] : [{ user, line: user.lines[round] }])));
  return rounds.flat().slice(0, MAX_EXAMPLES);
}

/** The lines around a call, without blank lines at the ends; null when the file no longer has the line. */
export function linesAround(code: string, line: number): Pick<RealCall, "lines" | "from"> | null {
  const all = code.split(/\r?\n/);
  if (line > all.length) return null;
  let from = Math.max(1, line - AROUND);
  let to = Math.min(all.length, line + AROUND);
  while (from < line && all[from - 1].trim() === "") from++;
  while (to > line && all[to - 1].trim() === "") to--;
  return { from, lines: all.slice(from - 1, to) };
}

/** Text of a file or a model on one line, where nothing in it becomes Markdown. */
const plain = (text: string): string => text.replace(/\s+/g, " ").trim().replace(/[\\`*_<>[\]|]/g, "\\$&");
const oneLine = (text: string): string => text.replace(/\s+/g, " ").trim();

/** Text of a model on one line. Bold text and `code` stay, but no link, picture or HTML: a picture would be loaded from its address when the document opens. */
export const prose = (text: string): string =>
  oneLine(text)
    .split(/(`[^`]*`)/)
    .map((piece, at) => (at % 2 === 1 ? piece : piece.replace(/[<>[\]]/g, "\\$&")))
    .join("");

/** Marked as an example, so that `isDocumentOf` does not take it for a part of the script. */
export function exampleBlock(lines: readonly string[]): string {
  const text = lines.join("\n");
  const fence = "`".repeat(Math.max(2, ...[...text.matchAll(/`+/g)].map((m) => m[0].length)) + 1);
  return `${fence}bml example\n${text}\n${fence}`;
}

function parameterTable(meta: CalledLibrary["meta"], meanings: ReadonlyMap<string, string>): string {
  if (meta === null) return "";
  if (meta.parameters.length === 0) return "**Parameters:** none";
  const row = ({ name, type }: ScriptMeta["parameters"][number]): string => `| ${plain(name)} | ${plain(type)} | ${prose(meanings.get(name) ?? "").replace(/\|/g, "\\|")} |`;
  return ["| Parameter | Type | Meaning |", "|---|---|---|", ...meta.parameters.map(row)].join("\n");
}

function librarySection({ name, isHere, meta, code, calls, documentHref }: CalledLibrary, note: LibraryNote | undefined): string {
  if (!isHere || note === undefined) return `### ${plain(name)}\n\nThis library is not on this computer, so it is not explained.`;
  return [
    `### ${plain(name)}`,
    prose(note.whatItDoes),
    parameterTable(meta, note.parameters),
    meta === null ? "" : `**Returns:** ${plain(meta.returnType)}`,
    `**How this script uses it:** ${prose(note.howItIsUsed)}`,
    calls.length === 0 ? "" : `**It calls:** ${calls.map((call) => `\`${call}\``).join(", ")}`,
    code === null ? "_Written without the code of the library: only from its description, parameters and saved summary._" : "",
    documentHref === null ? "" : `[Its own developer document](${documentHref})`,
  ].filter((text) => text !== "").join("\n\n");
}

/** Null when the script calls no library or the user leaves the libraries out. */
export function librariesUsedSection(libraries: readonly CalledLibrary[], notes: LibraryNotes): string | null {
  return libraries.length === 0 ? null : libraries.map((library) => librarySection(library, notes.libraries.get(library.name))).join("\n\n");
}

export interface UsageFacts {
  /** For example `util.round2`. */
  name: string;
  meta: Pick<ScriptMeta, "parameters"> | null;
  calls: readonly RealCall[];
  /** How many scripts call it. */
  users: number;
  /** How many more call it, in processes that are not selected. */
  hidden: number;
  /** Rules and actions are not in the list. */
  areRulesMissing: boolean;
}

export function howToUseSection({ name, meta, calls, users, hidden, areRulesMissing }: UsageFacts, example: MadeUpExample | null): string {
  // Without a Meta file the parameters are not known, and "()" would say that there are none.
  const call = `${name}(${meta === null ? "..." : meta.parameters.map((p) => p.name).join(", ")})`;
  const missing = [
    ...(hidden === 0 ? [] : [`_${counted(hidden, "script")} of processes that are not selected ${hidden === 1 ? "calls" : "call"} it too and ${hidden === 1 ? "is" : "are"} not shown._`]),
    ...(areRulesMissing ? ["_Rules and actions are not counted here, because All Code is not on this computer or is not counted._"] : []),
  ];
  if (users === 0) {
    const made = example === null ? [] : ["**Example, not from your code**", exampleBlock(example.code.split(/\r?\n/)), prose(example.explanation)];
    return [exampleBlock([call]), hidden === 0 ? "No other script on this computer calls this library." : "No script of the selected processes calls this library.", ...made, ...missing].join("\n\n");
  }
  const real = calls.map(({ name: script, location, href, lines, from }) => {
    const to = from + lines.length - 1;
    return `**[${plain(script)}](${href})**, ${plain(location)}, ${from === to ? `line ${from}` : `lines ${from} to ${to}`}\n\n${exampleBlock(lines)}`;
  });
  return [exampleBlock([call]), `${counted(users, "script")} on this computer ${users === 1 ? "calls" : "call"} this library.${calls.length === 0 ? "" : " Examples from your code:"}`, ...real, ...missing].join("\n\n");
}

/** What the question before a document says about the code that would go to the model. */
export function libraryCodeText(libraries: readonly CalledLibrary[], tokens: number): string {
  const here = libraries.filter((library) => library.code !== null);
  return `${here.map(({ name, code }) => `${name} (${counted(countLines(code ?? ""), "line")})`).join(", ")}; about ${tokens.toLocaleString("en-US")} tokens more`;
}
