// Build-time parser for Oracle CPQ's public BML function documentation pages.
// Used only by scripts/catalog/build.ts; never shipped inside the extension.

export interface CatalogParameter {
  name: string;
  type: string;
  description: string;
}

export interface CatalogEntry {
  name: string;
  category: string;
  sourceUrl: string;
  description: string;
  syntaxes: string[];
  parameters: CatalogParameter[];
  returnType: string | null;
  remarks: string[];
  examples: string[];
  hasImageExamples: boolean;
  /** Set when the same name documents two forms, e.g. "for bmql" for the record-set version of getdate. */
  variant?: string;
  /** Limits, edge cases and defaults from CPQ's function API. */
  rules?: string[];
  /** Where Oracle's documentation may be wrong, and why. */
  cautions?: string[];
}

export interface IndexRow {
  name: string;
  category: string;
  page: string;
  description: string;
}

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ",
};

export function decodeEntities(text: string): string {
  return text
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex: string) => codePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_m, dec: string) => codePoint(parseInt(dec, 10)))
    .replace(/&([a-z]+);/gi, (m, name: string) => NAMED_ENTITIES[name.toLowerCase()] ?? m);
}

function codePoint(value: number): string {
  if (value === 160) return " ";
  return String.fromCodePoint(value);
}

export function htmlToText(html: string): string {
  return decodeEntities(html.replace(/<br\s*\/?>/gi, " ").replace(/<[^>]+>/g, ""))
    .replace(/\s+/g, " ")
    .trim();
}

function preToText(html: string): string {
  const text = decodeEntities(html.replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, ""));
  return text
    .split(/\r?\n/)
    .map((line) => line.trimEnd())
    .join("\n")
    .trim();
}

export function parseIndexPage(html: string): IndexRow[] {
  const rows: IndexRow[] = [];
  for (const rowMatch of html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const cells = [...rowMatch[1].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map((m) => m[1]);
    if (cells.length < 3) continue;
    const href = /href="([^"#]+)/i.exec(cells[1])?.[1] ?? "";
    rows.push({
      name: htmlToText(cells[0]),
      category: htmlToText(cells[1]),
      page: href,
      description: htmlToText(cells[2]),
    });
  }
  return rows;
}

const BLOCK_RE = /<(p|table|pre|ul|ol)\b[^>]*>[\s\S]*?<\/\1>/gi;

function emptyEntry(name: string, category: string, pageUrl: string): CatalogEntry {
  return {
    name,
    category,
    sourceUrl: `${pageUrl}#${name}`,
    description: "",
    syntaxes: [],
    parameters: [],
    returnType: null,
    remarks: [],
    examples: [],
    hasImageExamples: false,
  };
}

function parseParameterTable(tableHtml: string): CatalogParameter[] {
  const params: CatalogParameter[] = [];
  for (const row of tableHtml.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const cells = [...row[1].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map((m) => htmlToText(m[1]));
    if (cells.length < 2) continue;
    params.push({ name: cells[0], type: cells[1], description: cells[2] ?? "" });
  }
  return params;
}

type Expect = "params" | "syntax" | "return" | null;

interface SegmentState {
  expect: Expect;
}

function applyParagraph(entry: CatalogEntry, block: string, state: SegmentState): void {
  const text = htmlToText(block);
  if (/<b>\s*Syntax/i.test(block)) {
    const codes = [...block.matchAll(/<code>([\s\S]*?)<\/code>/gi)].map((m) => htmlToText(m[1]));
    entry.syntaxes.push(...(codes.length > 0 ? codes : [text.replace(/^Syntax\s*:?\s*/i, "")]));
  } else if (/^Parameters\s*:?$/i.test(text)) {
    state.expect = "params";
  } else if (/^Syntax\s*:?$/i.test(text)) {
    state.expect = "syntax";
  } else if (/^Return\s*(Type|Value)?s?\s*:?$/i.test(text)) {
    state.expect = "return";
  } else if (/<b>\s*Return\s*(Type|Value)s?/i.test(block)) {
    entry.returnType = text.replace(/^Return\s*(Type|Value)s?\s*:?\s*/i, "") || null;
  } else if (state.expect === "syntax" && text !== "") {
    entry.syntaxes.push(text);
    state.expect = null;
  } else if (state.expect === "return" && text !== "") {
    entry.returnType = text;
    state.expect = null;
  } else if (/<p\b[^>]*class="bold"/i.test(block)) {
    // Section headings such as "Example:" carry no information of their own.
  } else if (text === "" && /<img\b/i.test(block)) {
    entry.hasImageExamples = true;
  } else if (text !== "") {
    if (entry.description === "") entry.description = text;
    else entry.remarks.push(text);
  }
}

function parseSegment(entry: CatalogEntry, segment: string): void {
  const state: SegmentState = { expect: null };
  for (const match of segment.matchAll(BLOCK_RE)) {
    const tag = match[1].toLowerCase();
    const block = match[0];
    if (tag === "p") {
      applyParagraph(entry, block, state);
    } else if (tag === "pre") {
      entry.examples.push(preToText(block));
    } else if (tag === "table") {
      if (state.expect === "params" && entry.parameters.length === 0) {
        entry.parameters = parseParameterTable(block);
        state.expect = null;
      } else {
        const text = htmlToText(block.replace(/<\/t[dh]>/gi, " | "));
        if (text !== "") entry.remarks.push(text);
      }
    } else {
      const text = htmlToText(block.replace(/<\/li>/gi, " ; "));
      if (text !== "") entry.remarks.push(text);
    }
  }
  if (/<img\b/i.test(segment)) entry.hasImageExamples = true;
}

/** Lower-cases and strips accents, parenthetical qualifiers and stray brackets so differently spelled names compare equal. */
export function normalizeName(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s*\([^)]*\)/g, "")
    .replace(/\)+$/, "")
    .trim()
    .toLowerCase();
}

/**
 * Each function is a toggler link `<a data-mc-targets="id1;id2">name</a>`; the ids point at detail
 * blocks that follow it, so everything up to the next toggler belongs to this function.
 *
 * When `knownNames` (normalized name -> canonical name) is given, togglers that are not functions
 * (section headings such as "Response Handling Example") are merged into the preceding function.
 */
export function parseCategoryPage(
  html: string,
  category: string,
  pageUrl: string,
  knownNames?: ReadonlyMap<string, string>,
): CatalogEntry[] {
  const anchors = [...html.matchAll(/<a\b[^>]*data-mc-targets="[^"]+"[^>]*>([\s\S]*?)<\/a>/g)];
  const entries: CatalogEntry[] = [];
  anchors.forEach((anchor, index) => {
    const rawName = htmlToText(anchor[1]);
    if (rawName === "") {
      console.warn(`catalog: toggler without a name in ${pageUrl}`);
      return;
    }
    const start = anchor.index + anchor[0].length;
    const end = anchors[index + 1]?.index ?? html.length;
    const segment = html.slice(start, end);
    const canonical = knownNames === undefined ? rawName : knownNames.get(normalizeName(rawName));
    if (canonical === undefined) {
      const previous = entries[entries.length - 1];
      if (previous !== undefined) parseSegment(previous, segment);
      return;
    }
    const entry = emptyEntry(canonical, category, pageUrl);
    parseSegment(entry, segment);
    entries.push(entry);
  });
  return entries;
}
