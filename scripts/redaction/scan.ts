// Read-only scanner that lists candidate customer-specific material in BML code.
// It never modifies anything; its output is reviewed by a human before redaction.

export interface ScanResult {
  urls: string[];
  hosts: string[];
  emails: string[];
  ipAddresses: string[];
  comments: string[];
  strings: Record<string, number>;
  identifiers: Record<string, number>;
}

const KEYWORDS = new Set([
  "if", "elif", "else", "for", "in", "return", "break", "continue",
  "and", "or", "not", "true", "false", "null", "print", "util", "commerce",
]);

const URL_RE = /https?:\/\/[^\s"'<>)]+/gi;
const EMAIL_RE = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g;
const IP_RE = /\b(?:\d{1,3}\.){3}\d{1,3}\b/g;
const IDENT_RE = /[A-Za-z_][A-Za-z0-9_]*/g;

export function emptyScan(): ScanResult {
  return { urls: [], hosts: [], emails: [], ipAddresses: [], comments: [], strings: {}, identifiers: {} };
}

function unique(values: string[]): string[] {
  return [...new Set(values)];
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname;
  } catch (error) {
    console.warn(`scan: could not parse URL "${url}":`, error);
    return "";
  }
}

function cleanBlockComment(raw: string): string {
  return raw
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*\*+\s?/, "").trim())
    .filter((line) => line.length > 0)
    .join(" ");
}

interface Segments {
  comments: string[];
  strings: string[];
  code: string;
}

/** Splits source into comment texts, string literal contents and the remaining code. */
function splitSegments(source: string): Segments {
  const comments: string[] = [];
  const strings: string[] = [];
  let code = "";
  let i = 0;
  while (i < source.length) {
    const ch = source[i];
    const next = source[i + 1];
    if (ch === "/" && next === "/") {
      let end = source.indexOf("\n", i);
      if (end === -1) end = source.length;
      comments.push(source.slice(i + 2, end).trim());
      i = end;
    } else if (ch === "/" && next === "*") {
      let end = source.indexOf("*/", i + 2);
      if (end === -1) end = source.length;
      comments.push(cleanBlockComment(source.slice(i + 2, end)));
      i = Math.min(end + 2, source.length);
      code += " ";
    } else if (ch === '"') {
      let j = i + 1;
      while (j < source.length && source[j] !== '"') {
        j += source[j] === "\\" ? 2 : 1;
      }
      strings.push(source.slice(i + 1, j));
      code += '""';
      i = j + 1;
    } else {
      code += ch;
      i++;
    }
  }
  return { comments: comments.filter((c) => c.length > 0), strings, code };
}

function bump(map: Record<string, number>, key: string): void {
  map[key] = (map[key] ?? 0) + 1;
}

export function scanBml(source: string, knownNames: ReadonlySet<string> = new Set()): ScanResult {
  const { comments, strings, code } = splitSegments(source);
  const result = emptyScan();
  result.comments = comments;
  for (const s of strings) bump(result.strings, s);
  for (const match of code.matchAll(IDENT_RE)) {
    const word = match[0];
    if (KEYWORDS.has(word.toLowerCase()) || knownNames.has(word)) continue;
    bump(result.identifiers, word);
  }
  const urls = source.match(URL_RE) ?? [];
  result.urls = unique(urls);
  result.hosts = unique(result.urls.map(hostOf).filter((h) => h.length > 0));
  result.emails = unique(source.match(EMAIL_RE) ?? []);
  result.ipAddresses = unique(source.match(IP_RE) ?? []);
  return result;
}

export function mergeScans(...scans: ScanResult[]): ScanResult {
  const merged = emptyScan();
  for (const scan of scans) {
    merged.urls.push(...scan.urls);
    merged.hosts.push(...scan.hosts);
    merged.emails.push(...scan.emails);
    merged.ipAddresses.push(...scan.ipAddresses);
    merged.comments.push(...scan.comments);
    for (const [k, v] of Object.entries(scan.strings)) merged.strings[k] = (merged.strings[k] ?? 0) + v;
    for (const [k, v] of Object.entries(scan.identifiers)) merged.identifiers[k] = (merged.identifiers[k] ?? 0) + v;
  }
  merged.urls = unique(merged.urls);
  merged.hosts = unique(merged.hosts);
  merged.emails = unique(merged.emails);
  merged.ipAddresses = unique(merged.ipAddresses);
  merged.comments = unique(merged.comments);
  return merged;
}
