// Anonymises the BML example corpus that ships as resources/examples.json (REVIEW.md B4).
//
// Every user-chosen name is replaced by a made-up one: variables, parameters, attributes, util/commerce library
// names, data tables and columns. Words inside string literals are replaced one by one, so bmql queries, return
// strings ("1~attr~value|") and REST paths keep their shape. Comments are removed. Oracle vocabulary (built-in
// functions, keywords, types, system variables starting with "_", SQL and HTTP words) is kept.
//
// A leak check then fails the build when any replaced original word, or any customer term from the scan report,
// is still in the output. Pure functions: no file access, so the rules can be unit-tested with made-up code.

export interface Example {
  kind: string;
  returnType: string;
  params: string[];
  tags: string[];
  code: string;
}

export interface AnonymizeOptions {
  /** Lower-case names kept as is: catalog functions and other Oracle vocabulary. */
  keepNames: ReadonlySet<string>;
  /** Lower-case words that may stay inside strings and are never leaks (Oracle docs, SQL, HTTP, the shipped guides). */
  publicWords: ReadonlySet<string>;
  /** Customer terms that must never appear in the output (host names, e-mail parts from the scan report). */
  bannedTerms: readonly string[];
}

export interface AnonymizeResult {
  examples: Example[];
  leaks: { term: string; reason: "original" | "banned"; example: number }[];
  stats: { identifiers: number; words: number; comments: number };
}

const KEYWORDS = new Set(["if", "elif", "else", "for", "in", "return", "break", "continue", "and", "or", "not", "true", "false", "null", "print"]);
const TYPES = new Set(["string", "integer", "float", "boolean", "date", "dict", "json", "jsonarray", "stringbuilder", "anytype"]);
const ALWAYS_KEEP = new Set(["util", "commerce", "transactionline", "oraclecpqo"]);
/** Shortest original word the leak check looks for; shorter words are too common to be telling. */
const MIN_LEAK_LENGTH = 4;
const DATE_FORMAT = /^(?=.*(yyyy|yy|MM|dd|HH|hh|mm|ss))[yMdHhmsSaZTEzXk\s:/\-.,']+$/;

function isKeptName(name: string, keep: ReadonlySet<string>): boolean {
  const lower = name.toLowerCase();
  return name.startsWith("_") || KEYWORDS.has(lower) || TYPES.has(lower) || ALWAYS_KEEP.has(lower) || keep.has(lower);
}

/** Word characters inside strings: letters, digits and "_" (so "$myVar" and "attr_t" are one word each). */
const STRING_WORD = /[A-Za-z_][A-Za-z0-9_]*/g;

export function anonymizeExamples(input: readonly Example[], options: AnonymizeOptions): AnonymizeResult {
  const names = new Map<string, string>();
  const words = new Map<string, string>();
  const originals = new Set<string>();
  let comments = 0;
  const counters = { lib: 0, attr: 0, v: 0, w: 0 };

  const note = (original: string): void => {
    if (original.length < MIN_LEAK_LENGTH || options.publicWords.has(original.toLowerCase()) || isKeptName(original, options.keepNames)) return;
    originals.add(original);
  };

  /** One made-up name per original name, the same in every example, shaped by where it was first seen. */
  function mapName(name: string, afterLibraryDot: boolean): string {
    if (isKeptName(name, options.keepNames)) return name;
    const known = names.get(name);
    if (known !== undefined) return known;
    const suffix = /_([a-z]{1,2})$/.exec(name)?.[1];
    let mapped: string;
    if (afterLibraryDot) mapped = `libFunction${++counters.lib}`;
    else if (suffix !== undefined) mapped = `attr${++counters.attr}_${suffix}`;
    else mapped = `var${++counters.v}`;
    names.set(name, mapped);
    note(name);
    return mapped;
  }

  /** Replaces the words of a string literal, keeping separators, numbers and public words. */
  function mapStringContent(content: string): string {
    if (!/[A-Za-z]/.test(content) || DATE_FORMAT.test(content)) return content;
    return content.replace(STRING_WORD, (word, offset: number) => {
      if (isKeptName(word, options.keepNames)) return word;
      // "$var" in bmql and names reused from code keep their code mapping, so queries still match the variables.
      if (content[offset - 1] === "$") return mapName(word, false);
      const fromCode = names.get(word);
      if (fromCode !== undefined) return fromCode;
      if (options.publicWords.has(word.toLowerCase())) return word;
      let mapped = words.get(word);
      if (mapped === undefined) {
        mapped = `word${++counters.w}`;
        words.set(word, mapped);
        note(word);
      }
      return mapped;
    });
  }

  function anonymizeCode(source: string): string {
    let out = "";
    let i = 0;
    while (i < source.length) {
      const ch = source[i];
      const next = source[i + 1];
      if (ch === "/" && next === "/") {
        let end = source.indexOf("\n", i);
        if (end === -1) end = source.length;
        if (source[end - 1] === "\r") end--;
        for (const w of source.slice(i + 2, end).match(STRING_WORD) ?? []) note(w);
        comments++;
        i = end; // drop the comment, keep the line break
      } else if (ch === "/" && next === "*") {
        let end = source.indexOf("*/", i + 2);
        end = end === -1 ? source.length : end + 2;
        const body = source.slice(i, end);
        for (const w of body.match(STRING_WORD) ?? []) note(w);
        comments++;
        out += "\n".repeat((body.match(/\n/g) ?? []).length); // keep line numbers
        i = end;
      } else if (ch === '"') {
        let j = i + 1;
        while (j < source.length && source[j] !== '"') j += source[j] === "\\" ? 2 : 1;
        out += `"${mapStringContent(source.slice(i + 1, j))}"`;
        i = j + 1;
      } else if (/[A-Za-z_]/.test(ch)) {
        let j = i + 1;
        while (j < source.length && /[A-Za-z0-9_]/.test(source[j])) j++;
        const name = source.slice(i, j);
        const before = out.replace(/\s+$/, "");
        const afterLibraryDot = /\b(util|commerce)\.$/i.test(before);
        out += mapName(name, afterLibraryDot);
        i = j;
      } else if (/[0-9]/.test(ch)) {
        let j = i + 1;
        while (j < source.length && /[0-9.]/.test(source[j])) j++;
        out += source.slice(i, j);
        i = j;
      } else {
        out += ch;
        i++;
      }
    }
    return out.replace(/[ \t]+$/gm, "");
  }

  const examples = input.map((example) => ({
    kind: example.kind,
    returnType: example.returnType,
    params: example.params.map((p) => mapName(String(p), false)),
    tags: example.tags.filter((t) => t.split(/\s+/).every((w) => options.publicWords.has(w.toLowerCase()))),
    code: anonymizeCode(example.code),
  }));

  const leaks: AnonymizeResult["leaks"] = [];
  const originalPatterns = [...originals].map((o) => ({ term: o, re: new RegExp(`(^|[^A-Za-z0-9_])${escapeRegExp(o)}($|[^A-Za-z0-9_])`, "i") }));
  const banned = options.bannedTerms.filter((t) => t.trim() !== "").map((t) => t.toLowerCase());
  examples.forEach((example, index) => {
    const text = [example.kind, example.returnType, ...example.params, ...example.tags, example.code].join("\n");
    const lower = text.toLowerCase();
    for (const { term, re } of originalPatterns) if (re.test(text)) leaks.push({ term, reason: "original", example: index });
    for (const term of banned) if (lower.includes(term)) leaks.push({ term, reason: "banned", example: index });
  });

  return { examples, leaks, stats: { identifiers: names.size, words: words.size, comments } };
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Lower-case words of a text, for building the public vocabulary. */
export function wordsOf(text: string): string[] {
  return (text.match(STRING_WORD) ?? []).map((w) => w.toLowerCase());
}

/** SQL, HTTP and BML words that may stay inside strings. */
export const BASE_PUBLIC_WORDS: readonly string[] = [
  // SQL used in bmql()
  "select", "distinct", "from", "where", "and", "or", "not", "in", "like", "is", "null", "order", "by", "asc", "desc", "as", "count",
  "max", "min", "sum", "avg", "between", "limit", "group", "having", "join", "on", "upper", "lower", "case", "when", "then", "else", "end",
  // HTTP and JSON
  "get", "post", "put", "patch", "delete", "content", "type", "accept", "authorization", "basic", "bearer", "application", "json", "xml",
  "text", "plain", "charset", "utf", "rest", "actions", "items", "links", "href", "limit", "offset", "hasmore", "totalresults", "q", "fields",
  "status", "code", "message", "body", "error", "success", "true", "false", "yes", "no", "y", "n",
  // BML vocabulary
  "string", "integer", "float", "boolean", "date", "dict", "jsonarray", "anytype", "transaction", "transactionline", "oraclecpqo",
  "util", "commerce", "bmql", "line", "lines", "documents", "document",
];
