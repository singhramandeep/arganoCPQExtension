// Where the changed lines of a script come from. An estimate: VS Code does not say who made a change, only what changed.

import { diffLines } from "./line-diff.ts";

export const LINE_GROUPS = ["typed", "ai", "largeInsert", "downloaded"] as const;
export type LineGroup = (typeof LINE_GROUPS)[number];

/** The same as `contentChanges` of VS Code: the ranges are those before all changes of the event. */
export interface TextChange {
  range: { start: { line: number; character: number }; end: { line: number; character: number } };
  text: string;
}

export type LineCounts = Record<LineGroup, { added: number; deleted: number }>;

interface Line {
  text: string;
  /** Null when the line was there at the last count. */
  group: LineGroup | null;
}

const MAX_TYPED = 40;
const BREAK = /\r\n|\r|\n/;
const withoutSpace = (text: string): string => text.replace(/\s+/g, "");

/** What is inserted at once. Enter with an indent is typing, and so is text that only gets other spaces, as formatting does. */
export function groupOfInsert(inserted: string, replaced = ""): LineGroup {
  const text = inserted.trim();
  if (text.length <= MAX_TYPED && !BREAK.test(text)) return "typed";
  return withoutSpace(inserted) === withoutSpace(replaced) ? "typed" : "largeInsert";
}

export const noLines = (): LineCounts => ({
  typed: { added: 0, deleted: 0 }, ai: { added: 0, deleted: 0 }, largeInsert: { added: 0, deleted: 0 }, downloaded: { added: 0, deleted: 0 },
});

export const hasLines = (counts: LineCounts): boolean => LINE_GROUPS.some((group) => counts[group].added + counts[group].deleted > 0);

/** The difference between two texts of a script that one group wrote. */
export function countsOf(before: string, after: string, group: LineGroup): LineCounts {
  const counts = noLines();
  for (const { kind } of diffLines(before, after)) {
    if (kind === "added") counts[group].added += 1;
    if (kind === "removed") counts[group].deleted += 1;
  }
  return counts;
}

/**
 * Follows one open script. A change only notes the lines it touches, which is quick in a long script. `take` compares the
 * text with that of the last count, so a line that was typed and deleted again, or an undo, counts for nothing.
 */
export class LineTracker {
  private lines: Line[];
  private before: string[];
  private isChanged = false;
  private deletedBy: Record<LineGroup, number> = { typed: 0, ai: 0, largeInsert: 0, downloaded: 0 };
  /** Lines that were taken away since the last count, because an undo can bring them back. */
  private gone = new Map<string, LineGroup>();

  constructor(text: string) {
    this.before = text.split(BREAK);
    this.lines = this.before.map((line) => ({ text: line, group: null }));
  }

  get lineCount(): number {
    return this.lines.length;
  }

  /** `group` is null when the text has to say it. */
  apply(changes: readonly TextChange[], group: LineGroup | "undo" | null): void {
    // From the end of the script, so that the ranges of the other changes stay right.
    const inOrder = [...changes].sort((a, b) => b.range.start.line - a.range.start.line || b.range.start.character - a.range.start.character);
    for (const change of inOrder) this.replace(change, group);
  }

  /** The lines since the last time. */
  take(): LineCounts {
    const counts = noLines();
    if (!this.isChanged) return counts;
    let deleted = 0;
    for (const { kind, newLine } of diffLines(this.before.join("\n"), this.lines.map(({ text }) => text).join("\n"))) {
      if (kind === "added") counts[this.lines[(newLine ?? 1) - 1]?.group ?? "typed"].added += 1;
      if (kind === "removed") deleted += 1;
    }
    for (const group of LINE_GROUPS) {
      const own = Math.min(deleted, this.deletedBy[group]);
      counts[group].deleted = own;
      deleted -= own;
    }
    counts.typed.deleted += deleted;
    this.before = this.lines.map(({ text }) => text);
    for (const line of this.lines) line.group = null;
    this.deletedBy = { typed: 0, ai: 0, largeInsert: 0, downloaded: 0 };
    this.gone.clear();
    this.isChanged = false;
    return counts;
  }

  private replace({ range: { start, end }, text }: TextChange, given: LineGroup | "undo" | null): void {
    this.isChanged = true;
    const old = this.lines.slice(start.line, end.line + 1);
    const first = old[0]?.text ?? "";
    const last = old.at(-1)?.text ?? "";
    const next = `${first.slice(0, start.character)}${text}${last.slice(end.character)}`.split(BREAK);
    const replaced = given === null ? this.textBetween(old, start.character, end.character) : "";
    const group = given ?? groupOfInsert(text, replaced);

    const added: Line[] = [];
    let at = 0;
    for (const { kind, text: line } of this.compare(old, next)) {
      if (kind === "added") added.push({ text: line, group: group === "undo" ? (this.gone.get(line) ?? null) : group });
      else {
        const before = old[at++];
        if (before === undefined) continue;
        if (kind === "same") added.push(before);
        else this.remove(before, group);
      }
    }
    this.lines.splice(start.line, old.length, ...added);
  }

  private remove({ text, group }: Line, by: LineGroup | "undo"): void {
    if (group !== null) this.gone.set(text, group);
    else if (by !== "undo") this.deletedBy[by] += 1;
  }

  /** Line by line, with the empty last line that `diffLines` leaves out. */
  private compare(old: readonly Line[], next: readonly string[]): { kind: "same" | "added" | "removed"; text: string }[] {
    if (old.length === 1 && next.length === 1) {
      const [{ text }] = old as [Line];
      return text === next[0] ? [{ kind: "same", text }] : [{ kind: "removed", text }, { kind: "added", text: next[0] ?? "" }];
    }
    // The mark at the end keeps empty lines there.
    const compared = diffLines([...old.map(({ text }) => text), "."].join("\n"), [...next, "."].join("\n"));
    return compared.slice(0, -1);
  }

  private textBetween(lines: readonly Line[], from: number, to: number): string {
    if (lines.length === 1) return (lines[0]?.text ?? "").slice(from, to);
    return lines.map(({ text }, i) => (i === 0 ? text.slice(from) : i === lines.length - 1 ? text.slice(0, to) : text)).join("\n");
  }
}
