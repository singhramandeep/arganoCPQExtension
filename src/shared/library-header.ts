// The library header at the top of a Script (name, author, date, description) and its Change log. Text comes from people, so none of it may end the comment.

import { lex } from "./lexer.ts";

export interface LibraryHeaderInput {
  name: string;
  varName: string;
  author: string;
  description: string;
  now: Date;
}

export interface LogEntry {
  author: string;
  change: string;
  now: Date;
}

const STARS = "*".repeat(108);
const CLOSING = ` ${"*".repeat(107)}/`;
const LABEL_WIDTH = 13;

function oneLine(value: string): string {
  return value.replace(/\s+/g, " ").trim().replace(/\*(?=\/)/g, "* ");
}

const field = (label: string, value: string): string => `${label}:`.padEnd(LABEL_WIDTH) + oneLine(value);

/** `en-US` knows the short names of American zones only; the others are tried until one gives letters, such as IST. */
function zoneName(now: Date, timeZone?: string): string {
  let name = "";
  for (const locale of ["en-US", "en-IN", "en-GB", "en-AU"]) {
    name = new Intl.DateTimeFormat(locale, { timeZone, timeZoneName: "short" }).formatToParts(now).find((p) => p.type === "timeZoneName")?.value ?? "";
    if (/^[A-Z]{2,5}$/.test(name)) return name;
  }
  return name;
}

/** `25/12/2026` in the computer's own time zone. */
export function headerDate(now: Date, timeZone?: string): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone, day: "2-digit", month: "2-digit", year: "numeric" }).format(now);
}

/** `25/12/2026 21:34 IST` */
export function headerDateTime(now: Date, timeZone?: string): string {
  const time = new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(now);
  return `${headerDate(now, timeZone)} ${time} ${zoneName(now, timeZone)}`;
}

const logText = ({ author, change, now }: LogEntry): string => [headerDate(now), oneLine(author), oneLine(change)].filter((part) => part !== "").join("    ");

export function libraryHeader({ name, varName, author, description, now }: LibraryHeaderInput): string {
  return [
    `/${STARS}`,
    field("Library", `${name} (${varName})`),
    field("Author", author),
    field("Date", headerDateTime(now)),
    field("Description", description),
    "Log:".padEnd(LABEL_WIDTH) + logText({ author, change: "Initial creation", now }),
    CLOSING,
    "",
    "",
  ].join("\n");
}

/** The library header among the comments above the first line of code. */
function findHeader(source: string): { start: number; end: number; text: string } | null {

  const firstCode = lex(source).tokens.find((t) => t.kind !== "eof")?.start ?? source.length;
  for (const match of source.slice(0, firstCode).matchAll(/\/\*[\s\S]*?\*\//g)) {
    if (/^\s*Library:/m.test(match[0]) && /^\s*Log:/m.test(match[0])) return { start: match.index, end: match.index + match[0].length, text: match[0] };
  }
  return null;
}

export const hasLibraryHeader = (source: string): boolean => findHeader(source) !== null;

function replaceHeader(source: string, change: (text: string, newline: string) => string): string {
  const header = findHeader(source);
  if (header === null) return source;
  return source.slice(0, header.start) + change(header.text, header.text.includes("\r\n") ? "\r\n" : "\n") + source.slice(header.end);
}

/** Adds a line below the last one of the Change log. A script without a library header stays as it is. */
export function addLogLine(source: string, entry: LogEntry): string {
  return replaceHeader(source, (text, newline) => {
    const closing = /[ \t]*\*+\/$/.exec(text)?.[0] ?? CLOSING;
    const body = text.slice(0, text.length - closing.length).trimEnd();
    return [body, " ".repeat(LABEL_WIDTH) + logText(entry), closing.startsWith(" ") ? closing : ` ${closing}`].join(newline);
  });
}

export function setHeaderDescription(source: string, description: string): string {
  return replaceHeader(source, (text, newline) => text.replace(/^[ \t]*Description:[\s\S]*?(?=^[ \t]*Log:)/m, () => field("Description", description) + newline));
}

/** Puts the header above a script that starts without any comment. */
export function withLibraryHeader(source: string, input: LibraryHeaderInput): string {
  return /^\s*\/[/*]/.test(source) ? source : libraryHeader(input) + source.replace(/^\s*\n/, "");
}
