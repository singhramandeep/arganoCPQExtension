// The charts, as SVG without a library: the security policy of the page allows no outside script and no inline style.
// Typed work and AI have one colour each, everywhere. Every chart has its numbers in a tooltip, and most of them beside it.

import { percent, type Path, type Slot } from "./figures.ts";
import { html, type Html } from "./html.ts";
import { dayText } from "./model.ts";

export const number = (count: number): string => count.toLocaleString("en-US", { maximumFractionDigits: 0 });

/** main.ts shows it where the mouse is. */
const tip = (title: string, lines: readonly (readonly [string, string | number])[]): string => JSON.stringify({ title, lines });

const BOTTOM = 24;
const TOP = 12;
function scaleOf(value: number, height: number): { max: number; step: number; y: (value: number) => number } {
  const step = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10_000, 20_000, 50_000].find((one) => value / one <= 4) ?? 10 ** Math.ceil(Math.log10(value / 4));
  const max = Math.max(step, Math.ceil(value / step) * step);
  return { max, step, y: (count) => height - BOTTOM - (count / max) * (height - BOTTOM - TOP) };
}
const grid = (width: number, left: number, { max, step, y }: ReturnType<typeof scaleOf>): Html[] =>
  Array.from({ length: Math.round(max / step) + 1 }, (_, at) => at * step).map((value) => html`<line class="grid" x1="${left}" x2="${width}" y1="${y(value)}" y2="${y(value)}"/><text x="${left - 8}" y="${y(value) + 4}" text-anchor="end">${number(value)}</text>`);
const shortDay = (day: string): string => dayText(day).replace(/ \d{4}$/, "");
function ticks(slots: readonly Slot[], xOf: (at: number) => number, height: number): Html[] {
  const every = Math.ceil(slots.length / 6);
  return slots.map(({ start }, at) => html`${at % every === 0 && html`<text x="${xOf(at)}" y="${height - 5}" text-anchor="middle">${shortDay(start)}</text>`}`);
}
const nameOf = ({ start }: Slot, isWeekly: boolean): string => (isWeekly ? `Week of ${shortDay(start)}` : dayText(start));
const pathOf = (points: readonly (readonly [number, number])[]): string => points.map(([x, y], at) => `${at === 0 ? "M" : "L"}${x.toFixed(1)} ${y.toFixed(1)}`).join("");

/** Bars for days. Weeks are a line with the period before; days are not compared, because the weekends would not line up. */
export function activeChart(slots: readonly Slot[], before: readonly Slot[] | null, width: number): Html {
  const isWeekly = before !== null;
  const [height, left] = [210, 38];
  const scale = scaleOf(Math.max(1, ...slots.map(({ people }) => people), ...(before ?? []).map(({ people }) => people)), height);
  const slot = (width - left) / slots.length;
  const bar = Math.min(24, slot * 0.68);
  const x = (at: number): number => left + slot * (at + 0.5);
  const now = slots.map(({ people }, at) => [x(at), scale.y(people)] as const);
  const last = now.at(-1) ?? [left, height - BOTTOM];
  const marks = isWeekly
    ? html`<path class="line was" d="${pathOf(before.slice(0, slots.length).map(({ people }, at) => [x(at), scale.y(people)]))}"/><path class="wash" d="${pathOf(now)}L${last[0]} ${height - BOTTOM}L${x(0)} ${height - BOTTOM}Z"/><path class="line" d="${pathOf(now)}"/><circle class="dot" cx="${last[0]}" cy="${last[1]}" r="5"/>`
    : html`${now.map(([at, y]) => html`<rect class="f-bar" x="${at - bar / 2}" y="${y}" width="${bar}" height="${height - BOTTOM - y}" rx="2"/>`)}`;
  return html`<svg width="${width}" height="${height}" role="img" aria-label="Active people over the period">${grid(width, left, scale)}${marks}${ticks(slots, x, height)}${slots.map((one, at) => html`<rect class="col" x="${left + slot * at}" y="0" width="${slot}" height="${height - BOTTOM}" data-tip="${tip(nameOf(one, isWeekly), [["Active people", one.people], ...(before?.[at] === undefined ? [] : [["Period before", before[at].people] as const])])}"/>`)}</svg>`;
}

/** Lines typed, by AI and in large inserts, one on the other. */
export function writtenChart(slots: readonly Slot[], isWeekly: boolean, width: number, height = 230): Html {
  const left = 50;
  const scale = scaleOf(Math.max(1, ...slots.map(({ typed, ai, large }) => typed + ai + large)), height);
  const slot = (width - left) / slots.length;
  const bar = Math.min(24, slot * 0.68);
  const columns = slots.map(({ typed, ai, large }, at) => {
    let below = 0;
    return html`${([["f-typed", typed], ["f-ai", ai], ["f-pasted", large]] as const).map(([look, count]) => {
      const [from, to] = [scale.y(below), scale.y(below + count)];
      below += count;
      return from - to >= 1 && html`<rect class="${look}" x="${left + slot * at + (slot - bar) / 2}" y="${to}" width="${bar}" height="${Math.max(1, from - to - 2)}" rx="1.5"/>`;
    })}`;
  });
  return html`<svg width="${width}" height="${height}" role="img" aria-label="Lines typed, written by AI and in large inserts">${grid(width, left, scale)}${columns}${ticks(slots, (at) => left + slot * (at + 0.5), height)}${slots.map((one, at) => html`<rect class="col" x="${left + slot * at}" y="0" width="${slot}" height="${height - BOTTOM}" data-tip="${tip(nameOf(one, isWeekly), [["Typed", number(one.typed)], ["AI", number(one.ai)], ["Large inserts", number(one.large)]])}"/>`)}</svg>`;
}

const LOST = ["not validated", "not saved", "saved, not deployed"] as const;
/** Each step is as tall as its number of libraries; what stops there falls away below. `reasons` are texts of the three steps. */
export function pathChart(path: Path, reasons: readonly string[], width: number): Html {
  const steps = [["Changed", path.changed], ["Validated", path.validated], ["Saved", path.saved], ["Deployed", path.deployed]] as const;
  const [top, tall, node, right] = [54, 150, 10, 104];
  const gap = (width - node - right) / 3;
  const scale = tall / Math.max(path.changed, 1);
  const isWide = gap > 260;
  // About the number of letters that fit, because SVG text does not wrap.
  const fitting = (text: string): string => { const most = Math.floor(gap / 7.4); return text.length > most ? `${text.slice(0, most - 1)}…` : text; };
  const parts = steps.map(([name, count], at) => {
    const x = gap * at;
    const high = count * scale;
    const next = steps[at + 1];
    let flow = html``;
    if (next !== undefined) {
      const [x1, x2, on, gone] = [x + node, x + gap, next[1] * scale, count - next[1]];
      const [mid, floor] = [(x1 + x2) / 2, top + tall];
      flow = html`<path class="flow" d="M${x1} ${top}L${x2} ${top}L${x2} ${top + on}L${x1} ${top + on}Z"/>
${gone > 0 && html`<path class="lost" d="M${x1} ${top + on + 2}L${mid - 20} ${top + on + 2}C${mid + 20} ${top + on + 2} ${mid + 10} ${floor} ${mid + 30} ${floor}L${x1 + 8} ${floor}C${x1 + 8} ${top + high} ${x1} ${top + high} ${x1} ${top + high}Z"/>`}
<text class="name" x="${x1 + 8}" y="${floor + 24}">${number(gone)} ${LOST[at]}</text>${isWide && html`<text class="dim" x="${x1 + 8}" y="${floor + 42}">${fitting(reasons[at] ?? "")}</text>`}
<rect class="hit" x="${x1}" y="${top}" width="${gap - node}" height="${tall}" data-tip="${tip(`${name} to ${next[0].toLowerCase()}`, [["Went on", number(next[1])], ["Stopped here", number(gone)], ["Share that went on", `${percent(next[1], count) ?? 0}%`], ...(reasons[at] === "" || reasons[at] === undefined ? [] : [["Last problem", reasons[at]] as const])])}"/>`;
    }
    return html`${flow}<rect class="node" x="${x}" y="${top}" width="${node}" height="${Math.max(2, high)}" rx="2"/><text class="strong" x="${x}" y="22">${number(count)}</text><text x="${x}" y="42">${name}${at > 0 && path.changed > 0 ? `, ${percent(count, path.changed)}%` : ""}</text>`;
  });
  return html`<svg width="${width}" height="${top + tall + (isWide ? 54 : 32)}" role="img" aria-label="${steps.map(([name, count]) => `${name} ${count}`).join(", ")}">${parts}</svg>`;
}

export const barCell = (value: number, max: number, width: number): Html =>
  html`<svg width="${width}" height="16" aria-hidden="true"><rect class="f-bar" x="0" y="2" width="${value === 0 ? 0 : Math.max(2, (width * value) / Math.max(max, 1))}" height="12" rx="2"/></svg>`;

export function spark(values: readonly number[]): Html {
  const [width, height, max] = [120, 30, Math.max(1, ...values)];
  return values.length < 2 ? html`` : html`<svg width="${width}" height="${height}" aria-hidden="true"><path class="line" d="${pathOf(values.map((value, at) => [2 + (at * (width - 4)) / (values.length - 1), height - 3 - (value / max) * (height - 6)]))}"/></svg>`;
}
