// The lines that differ between two texts, for the versions of a script. Only the end of a line is not compared: CPQ and Windows write it differently.

export interface DiffLine {
  kind: "same" | "added" | "removed";
  text: string;
  /** Line numbers from 1; null on the side that does not have the line. */
  oldLine: number | null;
  newLine: number | null;
}

/** Above this many changed lines the texts have so little in common that the whole middle is shown as replaced. */
const MAX_EDITS = 1500;

const linesOf = (text: string): string[] => {
  const lines = text.split(/\r\n|\r|\n/);
  // A newline at the end does not start another line.
  if (lines.at(-1) === "") lines.pop();
  return lines;
};

/** Myers' algorithm: for each number of edits, how far each diagonal got. Null when there are more than MAX_EDITS. */
function traceOf(a: readonly string[], b: readonly string[]): Int32Array[] | null {
  const max = Math.min(a.length + b.length, MAX_EDITS);
  const reach = new Int32Array(2 * max + 3);
  const trace: Int32Array[] = [];
  for (let edits = 0; edits <= max; edits++) {
    trace.push(reach.slice(max + 1 - edits - 1, max + 1 + edits + 2));
    for (let k = -edits; k <= edits; k += 2) {
      const at = max + 1 + k;
      let x = k === -edits || (k !== edits && reach[at - 1] < reach[at + 1]) ? reach[at + 1] : reach[at - 1] + 1;
      while (x < a.length && x - k < b.length && a[x] === b[x - k]) x++;
      reach[at] = x;
      if (x >= a.length && x - k >= b.length) return trace;
    }
  }
  return null;
}

type Step = "same" | "added" | "removed";

function stepsOf(a: readonly string[], b: readonly string[]): Step[] {
  const trace = traceOf(a, b);
  if (trace === null) return [...a.map((): Step => "removed"), ...b.map((): Step => "added")];
  const steps: Step[] = [];
  let [x, y] = [a.length, b.length];
  for (let edits = trace.length - 1; edits >= 0; edits--) {
    // Each entry holds the diagonals from -edits - 1 to edits + 1.
    const reach = (k: number): number => trace[edits][k + edits + 1];
    const k = x - y;
    const isAdded = k === -edits || (k !== edits && reach(k - 1) < reach(k + 1));
    const fromK = isAdded ? k + 1 : k - 1;
    const fromX = edits === 0 ? 0 : reach(fromK);
    const fromY = edits === 0 ? 0 : fromX - fromK;
    while (x > fromX && y > fromY) {
      steps.push("same");
      x--;
      y--;
    }
    if (edits > 0) steps.push(isAdded ? "added" : "removed");
    [x, y] = [fromX, fromY];
  }
  return steps.reverse();
}

/** Every line of both texts, in order. A changed line is a removed one and an added one. */
export function diffLines(oldText: string, newText: string): DiffLine[] {
  const [a, b] = [linesOf(oldText), linesOf(newText)];
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let end = 0;
  while (end < a.length - start && end < b.length - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;
  const same = (count: number): Step[] => Array.from({ length: count }, () => "same");
  const steps = [...same(start), ...stepsOf(a.slice(start, a.length - end), b.slice(start, b.length - end)), ...same(end)];
  let [oldAt, newAt] = [0, 0];
  return steps.map((kind) => {
    const oldLine = kind === "added" ? null : ++oldAt;
    const newLine = kind === "removed" ? null : ++newAt;
    return { kind, text: oldLine === null ? b[newAt - 1] : a[oldLine - 1], oldLine, newLine };
  });
}

export interface DiffCounts {
  added: number;
  removed: number;
}

export function diffCounts(lines: readonly DiffLine[]): DiffCounts {
  const count = (kind: DiffLine["kind"]): number => lines.filter((line) => line.kind === kind).length;
  return { added: count("added"), removed: count("removed") };
}

/** The changed lines with `context` lines around them, in groups; what lies between two groups is left out. */
export function diffHunks(lines: readonly DiffLine[], context = 3): DiffLine[][] {
  const hunks: DiffLine[][] = [];
  let shownTo = -1;
  lines.forEach((line, i) => {
    if (line.kind === "same") return;
    const from = Math.max(shownTo + 1, i - context);
    if (hunks.length === 0 || from > shownTo + 1) hunks.push([]);
    const to = Math.min(lines.length - 1, i + context);
    if (to > shownTo) hunks[hunks.length - 1].push(...lines.slice(from, to + 1));
    shownTo = Math.max(shownTo, to);
  });
  return hunks;
}
