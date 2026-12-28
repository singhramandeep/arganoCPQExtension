// The preview of a search result: the lines with a keyword and those around them, on the page and in the tooltip of its row
// in the Explorer. Pure.

export interface PreviewLine {
  /** Counted from 1, as in the editor. */
  number: number;
  /** Where the line is in the code, without its line end. */
  start: number;
  end: number;
}

export interface Preview {
  /** Null stands for lines that are left out. */
  lines: (PreviewLine | null)[];
  /** The preview does not have all of the code. */
  isShort: boolean;
}

/** Lines before and after a line with a keyword. */
const AROUND = 2;
export const PREVIEW_LINES = 40;
/** A tooltip has less space than the page. */
export const TOOLTIP_LINES = 12;
const TOOLTIP_WIDTH = 120;
/** What stays before a keyword that is further along the line than the tooltip is wide. */
const BEFORE_KEYWORD = 40;

function linesOf(code: string): PreviewLine[] {
  const lines: PreviewLine[] = [];
  let start = 0;
  for (const match of code.matchAll(/\r?\n|$/g)) {
    lines.push({ number: lines.length + 1, start, end: match.index });
    start = match.index + match[0].length;
  }
  // Blank lines at the end say nothing.
  while (lines.length > 1 && code.slice(lines[lines.length - 1].start, lines[lines.length - 1].end).trim() === "") lines.pop();
  return lines;
}

/** `ranges`: where the keywords are, in order. Without one, for example when only CPQ sees the match, the start of the code. */
export function previewOf(code: string, ranges: readonly (readonly [start: number, end: number])[], limit = PREVIEW_LINES): Preview {
  const all = linesOf(code);
  const near = new Set<number>();
  let at = 0;
  for (const [start] of ranges) {
    while (at < all.length - 1 && all[at + 1].start <= start) at++;
    for (let i = Math.max(0, at - AROUND); i <= Math.min(all.length - 1, at + AROUND); i++) near.add(i);
  }
  const shown = (all.length <= limit || near.size === 0 ? all : all.filter((_, i) => near.has(i))).slice(0, limit);
  const lines = shown.flatMap((line, i): (PreviewLine | null)[] => (line.number === (shown[i - 1]?.number ?? 0) + 1 ? [line] : [null, line]));
  if (shown[shown.length - 1].number < all.length) lines.push(null);
  return { lines, isShort: shown.length < all.length };
}

/** The preview as plain text, for the tooltip. */
export function previewText(code: string, ranges: readonly (readonly [start: number, end: number])[]): string {
  const textOf = ({ start, end }: PreviewLine): string => {
    const [first, last] = ranges.find(([from]) => from >= start && from < end) ?? [start, start];
    const from = last - start <= TOOLTIP_WIDTH ? start : Math.max(start, first - BEFORE_KEYWORD);
    const to = Math.min(end, from + TOOLTIP_WIDTH);
    return `${from > start ? "..." : ""}${code.slice(from, to)}${to < end ? "..." : ""}`;
  };
  return previewOf(code, ranges, TOOLTIP_LINES).lines.map((line) => (line === null ? "..." : textOf(line))).join("\n");
}
