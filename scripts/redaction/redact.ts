// Structure-preserving redaction of customer material in BML code and -meta.json files.
// Identifiers and string literals are replaced by stable placeholders; comments are blanked;
// whitespace, numbers, operators and the Oracle vocabulary (functions, keywords, system variables)
// are left untouched so the result still parses and exercises the same syntax.

const KEYWORDS = new Set([
  "if", "elif", "else", "for", "in", "return", "break", "continue",
  "and", "or", "not", "true", "false", "null", "print", "util", "commerce",
]);

/** String literals that carry no customer information and are kept verbatim. */
const NEUTRAL_STRINGS = new Set([
  "string", "integer", "float", "boolean", "json", "jsonarray", "date", "get", "post", "put", "patch", "delete",
  "content-type", "authorization", "application/json", "basic ", "bearer ", "true", "false", "null", "y", "n",
]);

const IDENT_START = /[A-Za-z_]/;
const IDENT_PART = /[A-Za-z0-9_]/;
const HEADER_RE = /^\/\/ (NAME|VARNAME|PARAM|IMPORT|RETURN): ?(.*)$/;
const MIN_LEAK_LENGTH = 5;

export interface RedactorOptions {
  /** Lower-case names that must be kept (Oracle functions, types, base scripts). */
  keepNames: ReadonlySet<string>;
}

export interface MetaLike {
  [key: string]: unknown;
}

export interface Redactor {
  redactBml(source: string): string;
  redactMeta(meta: MetaLike): MetaLike;
  /** Original identifiers/words (>= 5 chars) that are still present in `text`. */
  findLeaks(text: string): string[];
  mapIdentifier(name: string): string;
  mappings(): { identifiers: Record<string, string>; strings: Record<string, string> };
}

function pad(n: number): string {
  return String(n).padStart(3, "0");
}

export function createRedactor(options: RedactorOptions): Redactor {
  const identifiers = new Map<string, string>();
  const strings = new Map<string, string>();
  const originals = new Set<string>();

  const isKept = (name: string): boolean =>
    name.startsWith("_") || KEYWORDS.has(name.toLowerCase()) || options.keepNames.has(name.toLowerCase());

  function noteOriginal(text: string): void {
    for (const word of text.split(/[^A-Za-z0-9_]+/)) {
      if (word.length >= MIN_LEAK_LENGTH) originals.add(word);
    }
  }

  function mapIdentifier(name: string): string {
    if (isKept(name)) return name;
    let mapped = identifiers.get(name);
    if (mapped === undefined) {
      mapped = `id_${pad(identifiers.size + 1)}`;
      identifiers.set(name, mapped);
      noteOriginal(name);
    }
    return mapped;
  }

  function mapString(content: string): string {
    if (!/[A-Za-z]/.test(content) || NEUTRAL_STRINGS.has(content.toLowerCase())) return content;
    let mapped = strings.get(content);
    if (mapped === undefined) {
      mapped = `str_${pad(strings.size + 1)}`;
      strings.set(content, mapped);
      noteOriginal(content);
    }
    return mapped;
  }

  function redactLineComment(text: string): string {
    const header = HEADER_RE.exec(text);
    if (header === null) {
      noteOriginal(text);
      return "// redacted";
    }
    const [, key, value] = header;
    if (key === "RETURN") return text;
    if (key === "NAME") return `// NAME: ${mapString(value)}`;
    if (key === "VARNAME") return `// VARNAME: ${mapIdentifier(value.trim())}`;
    const typed = /^(.*?)\s*(\([^)]*\))\s*$/.exec(value);
    const name = typed === null ? value.trim() : typed[1];
    const suffix = typed === null ? "" : ` ${typed[2]}`;
    return `// ${key}: ${mapIdentifier(name)}${suffix}`;
  }

  function redactBlockComment(inner: string): string {
    noteOriginal(inner);
    const lines = inner.split("\n").map((line) => {
      const match = /^(\s*\*?\s*)(.*)$/.exec(line);
      const prefix = match?.[1] ?? "";
      const rest = (match?.[2] ?? "").trimEnd();
      return rest === "" ? line : `${prefix}redacted`;
    });
    return `/*${lines.join("\n")}*/`;
  }

  function redactBml(source: string): string {
    let out = "";
    let i = 0;
    while (i < source.length) {
      const ch = source[i];
      const next = source[i + 1];
      if (ch === "/" && next === "/") {
        let end = source.indexOf("\n", i);
        if (end === -1) end = source.length;
        const lineEnd = source[end - 1] === "\r" ? end - 1 : end;
        out += redactLineComment(source.slice(i, lineEnd));
        i = lineEnd;
      } else if (ch === "/" && next === "*") {
        let end = source.indexOf("*/", i + 2);
        if (end === -1) end = source.length;
        out += redactBlockComment(source.slice(i + 2, end));
        i = Math.min(end + 2, source.length);
      } else if (ch === '"') {
        let j = i + 1;
        while (j < source.length && source[j] !== '"') j += source[j] === "\\" ? 2 : 1;
        out += `"${mapString(source.slice(i + 1, j))}"`;
        i = j + 1;
      } else if (IDENT_START.test(ch)) {
        let j = i + 1;
        while (j < source.length && IDENT_PART.test(source[j])) j++;
        out += mapIdentifier(source.slice(i, j));
        i = j;
      } else {
        out += ch;
        i++;
      }
    }
    return out;
  }

  function mapLibraryRef(ref: string): string {
    const dot = ref.indexOf(".");
    return dot === -1 ? mapIdentifier(ref) : `${ref.slice(0, dot + 1)}${mapIdentifier(ref.slice(dot + 1))}`;
  }

  function redactMeta(meta: MetaLike): MetaLike {
    const result: MetaLike = { ...meta };
    if (typeof meta.variableName === "string") result.variableName = mapIdentifier(meta.variableName);
    if (typeof meta.name === "string") result.name = mapString(meta.name);
    if (typeof meta.description === "string") result.description = meta.description === "" ? "" : mapString(meta.description);
    if (Array.isArray(meta.libraryFunctions)) result.libraryFunctions = meta.libraryFunctions.map((f) => mapLibraryRef(String(f)));
    if (Array.isArray(meta.parameters)) {
      result.parameters = meta.parameters.map((p: { name: string; type: string }) => ({ ...p, name: mapIdentifier(p.name) }));
    }
    for (const key of ["attributes", "mainDocAttributes", "subDocAttributes", "systemAttributes"]) {
      const value = meta[key];
      if (Array.isArray(value)) result[key] = value.map((a) => mapIdentifier(String(a)));
    }
    return result;
  }

  function findLeaks(text: string): string[] {
    const lower = text.toLowerCase();
    return [...originals].filter((word) => lower.includes(word.toLowerCase()));
  }

  function mappings(): { identifiers: Record<string, string>; strings: Record<string, string> } {
    return { identifiers: Object.fromEntries(identifiers), strings: Object.fromEntries(strings) };
  }

  return { redactBml, redactMeta, findLeaks, mapIdentifier, mappings };
}
