// The Script panel page: what is always visible at the top, and a tab for each group of options. The panel owns the state and sends
// the parts that change, so a tab keeps what the user typed in it.

import type { EnvironmentPlace } from "../../shared/environments.ts";
import { counted } from "../../shared/counted.ts";
import { HELP } from "../../shared/guides.ts";
import { diffHunks, diffLines } from "../../shared/line-diff.ts";
import type { DiffLine } from "../../shared/line-diff.ts";
import { changeText, ORIGIN_WORDS } from "../../shared/script-history.ts";
import type { HistoryRow } from "../../shared/script-history.ts";
import { canBeSent, optionLabel, optionsAt, optionsFor, SCRIPT_OPTIONS, tabsOf, tabTitle, whyNot } from "../../shared/script-options.ts";
import type { PanelTab, ScriptArea, ScriptFacts, ScriptOption } from "../../shared/script-options.ts";
import { formatTimestamp } from "../../shared/script-status.ts";
import type { ServerLink } from "../../shared/server-link.ts";
import type { CheckResult } from "../script-results.ts";
import { guideMarkdown } from "./guide-html.ts";
import { colourDot, escapeHtml, note, page, part } from "./html.ts";
import { FORM_SCRIPT, serverLinkHtml } from "./metadata-html.ts";

/** A button that runs an option; grey with the reason when it does not apply. `at` tells two buttons of one option apart. */
function optionButton(option: ScriptOption, facts: ScriptFacts, at: string, isPrimary = false): string {
  const reason = whyNot(option.id, facts);
  const title = escapeHtml(reason ?? option.about);
  return `<button type="button"${isPrimary ? ` class="primary"` : ""} data-option="${option.id}" data-key="${at}-${option.id}" title="${title}"${reason === null ? "" : " disabled"}>${escapeHtml(optionLabel(option, facts))}</button>`;
}

/** One row for each option: what it does or why it does not apply, and the button. */
export function optionRows(options: readonly ScriptOption[], facts: ScriptFacts): string {
  const row = (option: ScriptOption): string => `<li><span class="soft">${escapeHtml(whyNot(option.id, facts) ?? option.about)}</span>${optionButton(option, facts, option.place)}</li>`;
  return `<ul class="rows options">${options.map(row).join("")}</ul>`;
}

export interface TopInput {
  facts: ScriptFacts;
  /** The status as in the Explorer; null for a script that has none. */
  status: { words: string; color: string } | null;
  link: ServerLink | null;
  /** The script is a library that is also downloaded. */
  hasLibrary: boolean;
}

const SEND: ReadonlySet<string> = new Set(["validateOnServer", "saveToServer", "deployToServer"]);

export function topHtml({ facts, status, link, hasLibrary }: TopInput): string {
  const isSent = canBeSent(facts.area);
  // A search result has its code only in memory.
  const sending = facts.area !== "result" ? SCRIPT_OPTIONS.filter((o) => SEND.has(o.id)) : [];
  const send = sending.map((o, i) => optionButton(o, facts, "top", i === 0)).join("");
  const reasons = [...new Set(sending.flatMap((o) => whyNot(o.id, facts) ?? []))].map((reason) => `<p class="soft">${escapeHtml(reason)}</p>`).join("");
  const words = status === null ? "" : `<span>${colourDot(status.color)} ${escapeHtml(status.words)}</span>`;
  const library = hasLibrary ? `<button type="button" data-details="openLibrary" data-key="top-openLibrary">Open Downloaded Library</button>` : "";
  const menu = `<details class="more" data-key="more"><summary>More</summary>${optionRows(optionsFor("more", facts.area), facts)}</details>`;
  return `<div class="head"><div class="bar">${words}${isSent ? serverLinkHtml(link) : ""}</div><div class="bar">${send}${library}</div></div>${reasons}${menu}`;
}

function resultHtml(result: CheckResult, code: string): string {
  const { title, at, place, passed, issues } = result;
  const about = `${place === "" ? "" : `${escapeHtml(place)}, `}${escapeHtml(formatTimestamp(at))}`;
  const outcome = `<strong>${escapeHtml(title)}: ${passed ? "passed" : "failed"}</strong> <span class="soft">${about}</span>`;
  const old = result.code === code ? "" : `<p>The script changed since then, so line numbers can be different.</p>`;
  const item = ({ line, message }: CheckResult["issues"][number]): string => `<li><span>${escapeHtml(message)}</span>${line === null ? "" : `<a href="#" data-line="${line}">Line ${line}</a>`}</li>`;
  const hasErrors = !passed || issues.some((i) => i.severity === "error");
  return `${note(`<p>${outcome}</p>${old}`, hasErrors ? "error" : issues.length > 0 ? "warning" : "ok")}${issues.length === 0 ? "" : `<ul class="rows">${issues.map(item).join("")}</ul>`}`;
}

export function cpqTabHtml(facts: ScriptFacts, results: readonly CheckResult[], code: string): string {
  const last = results.length === 0 ? `<p class="soft">Nothing was checked or sent since VS Code started.</p>` : results.map((r) => resultHtml(r, code)).join("");
  return part("Options", optionRows(optionsFor("cpq", facts.area), facts)) + part("Last result", last);
}

/** The CPQ tab of a script that CPQ cannot receive from here. `place` says where it is in CPQ. */
export const workspaceCpqTabHtml = (facts: ScriptFacts, place: string): string => part("In CPQ", place) + part("Options", optionRows(optionsFor("cpq", facts.area), facts));

export function codeTabHtml(facts: ScriptFacts): string {
  const { cursor } = facts.code;
  const at = cursor === null ? "Click in the script first: some options work at the cursor." : `The cursor is on line ${cursor.line}${cursor.variable === null ? "" : `, on <code>${escapeHtml(cursor.variable)}</code>`}.`;
  return part("Options", `<p class="soft">${at} Every change can be undone in the editor.</p>${optionRows(optionsAt("code"), facts)}`);
}

export function reviewTabHtml(facts: ScriptFacts, review: string | null): string {
  if (review !== null) return review;
  return part("Script review", `<p>This script has no review yet.</p>${optionRows(optionsAt("review"), facts)}`);
}

export interface PanelDocument {
  markdown: string;
  /** ISO time of the file. */
  at: string;
  isOutdated: boolean;
}

export function documentTabHtml(facts: ScriptFacts, document: PanelDocument | null): string {
  if (document === null) return part("Developer document", `<p>This script has no developer document yet.</p>${optionRows(optionsAt("document"), facts)}`);
  const reason = whyNot("createDeveloperDocument", facts);
  const again = escapeHtml(reason ?? "Makes a new document. You are asked before the old one is replaced.");
  const buttons = `<button type="button" data-document="open" data-key="document-open">Open in VS Code Tab</button><button type="button" data-document="preview" data-key="document-preview">Open Preview</button><button type="button" data-document="pdf" data-key="document-pdf">Save as PDF</button><button type="button" data-option="createDeveloperDocument" data-key="document-again" title="${again}"${reason === null ? "" : " disabled"}>Create Again</button>`;
  const off = reason === null ? "" : `<p class="soft">${escapeHtml(reason)}</p>`;
  const outdated = document.isOutdated ? note("<p><strong>The script changed since this document was made.</strong></p>", "warning") : "";
  return `<div class="head"><p>Saved <strong>${escapeHtml(formatTimestamp(document.at))}</strong></p><div class="bar">${buttons}</div></div>${off}${outdated}<article class="doc">${guideMarkdown(document.markdown, "", "", new Map())}</article>`;
}

export interface VersionsState {
  rows: readonly HistoryRow[];
  current: { bml: string; lines: number };
  /** The row that is open below itself. */
  openId: string | null;
  view: "changes" | "full";
  ticked: ReadonlySet<string>;
}

const MARK: Record<DiffLine["kind"], string> = { same: " ", added: "+", removed: "-" };

function diffRows(lines: readonly DiffLine[]): string {
  return lines.map(({ kind, text, oldLine, newLine }) => `<tr class="${kind}"><td>${oldLine ?? ""}</td><td>${newLine ?? ""}</td><td>${MARK[kind]}</td><td><code>${escapeHtml(text)}</code></td></tr>`).join("");
}

/** The most lines of a preview; the whole text opens in a tab. */
export const PREVIEW_LINES = 2000;

function firstLines(groups: readonly DiffLine[][]): DiffLine[][] {
  let left = PREVIEW_LINES;
  const shown: DiffLine[][] = [];
  for (const lines of groups) {
    if (left <= 0) break;
    shown.push(lines.slice(0, left));
    left -= lines.length;
  }
  return shown;
}

function previewHtml({ bml }: HistoryRow, current: string, view: VersionsState["view"]): string {
  const groups = view === "changes" ? diffHunks(diffLines(bml, current)) : [diffLines(bml, bml)];
  if (groups.length === 0) return `<p>The code is the same as in your file.</p>`;
  const total = groups.reduce((sum, lines) => sum + lines.length, 0);
  const cut = total > PREVIEW_LINES ? `<p class="soft">Only the first ${PREVIEW_LINES.toLocaleString("en-US")} lines are shown. The buttons above open everything.</p>` : "";
  const gap = `<tr class="gap"><td colspan="4">&#8943;</td></tr>`;
  const legend = view === "changes" ? `<p class="soft"><code>-</code> only in this version, <code>+</code> only in your file now.</p>` : "";
  return `${legend}<div class="scroll diff"><table><tbody>${firstLines(groups).map(diffRows).join(gap)}</tbody></table></div>${cut}`;
}

function versionRow(row: HistoryRow, { current, openId, view, ticked }: VersionsState): string {
  const { id, at, origin, lines, change, metaDiffers } = row;
  const key = escapeHtml(id);
  const when = escapeHtml(formatTimestamp(at));
  const button = (action: string, label: string, extra = ""): string => `<button type="button" data-version="${action}" data-id="${key}" data-key="${action}-${key}"${extra}>${label}</button>`;
  const isOpen = id === openId;
  const views = `${button("changes", "Changes", ` aria-pressed="${view === "changes"}"`)}${button("full", "Full Script", ` aria-pressed="${view === "full"}"`)}`;
  const actions = `${button("beside", "Compare Side by Side")}${button("readOnly", "Open Read-Only")}${button("copy", "Copy Code")}${button("restore", "Restore")}`;
  const open = isOpen ? `<div class="opened"><div class="head"><div class="bar">${views}</div><div class="bar">${actions}</div></div>${previewHtml(row, current.bml, view)}</div>` : "";
  const isSame = change.added === 0 && change.removed === 0;
  const difference = isSame && metaDiffers ? "Same code, other metadata" : changeText(change);
  const tick = `<label class="when"><input type="checkbox" data-tick="${key}" data-key="tick-${key}" aria-label="Select the version of ${when}"${ticked.has(id) ? " checked" : ""}> <strong>${when}</strong></label>`;
  const about = `<span title="${escapeHtml(ORIGIN_WORDS[origin].about)}">${ORIGIN_WORDS[origin].title}<br><span class="soft">${counted(lines, "line")} · ${difference}</span></span>`;
  return `<li>${tick}${about}${button("toggle", isOpen ? "Close" : "Preview", ` aria-expanded="${isOpen}"`)}${open}</li>`;
}

export function versionsTabHtml(facts: ScriptFacts, state: VersionsState): string {
  const { rows, current, ticked } = state;
  const conflict = facts.hasConflict ? note(`<p><strong>Changed on CPQ and here.</strong> Decide which version to keep.</p><button type="button" class="primary" data-option="resolveConflicts" data-key="resolve">Resolve</button>`, "warning") : "";
  const now = `<li><span class="when"><strong>Now</strong></span><span>Your file<br><span class="soft">${counted(current.lines, "line")}</span></span></li>`;
  const compare = `<button type="button" data-version="compare" data-key="compare"${ticked.size === 2 ? "" : " disabled"}>Compare Selected</button>`;
  const none = rows.length === 0 ? `<p>No earlier version is stored yet. One is stored when you download the script, when a Save or Deploy replaces what CPQ had, and when something replaces your own version.</p>` : "";
  const kept = `<p class="soft">Your own versions are kept for 30 days, and those of CPQ for 90 days. Restore changes only this computer, and keeps what you have now. The numbers show what was added and removed since that version.${rows.length > 1 ? " Select two versions to compare them with each other." : ""}</p>`;
  const options = optionsAt("versions").filter((o) => o.id !== "resolveConflicts");
  return `${conflict}${part("Stored versions", `${kept}${none}<ul class="rows versions">${now}${rows.map((row) => versionRow(row, state)).join("")}</ul>`, compare)}${part("Last fetched version", optionRows(options, facts))}`;
}

const PANEL_SCRIPT = `
const panel = document.getElementById('panel');
const send = (message) => vscode.postMessage({ ...message, script: panel.dataset.script });
const tabs = [...document.querySelectorAll('[role="tab"]')];
const showTab = (name) => {
  for (const tab of tabs) {
    const isShown = tab.dataset.tab === name;
    tab.setAttribute('aria-selected', String(isShown));
    tab.tabIndex = isShown ? 0 : -1;
    if (isShown) tab.classList.remove('ready');
    document.getElementById(tab.getAttribute('aria-controls')).hidden = !isShown;
  }
};
const choose = (tab) => { showTab(tab.dataset.tab); tab.focus(); send({ type: 'tab', tab: tab.dataset.tab }); };
document.querySelector('.tabs').addEventListener('keydown', (e) => {
  const at = tabs.indexOf(e.target);
  const to = { ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: tabs.length - 1 }[e.key];
  if (at < 0 || to === undefined) return;
  e.preventDefault();
  choose(tabs[(to + tabs.length) % tabs.length]);
});
const hasForm = document.getElementById('lists') !== null;
document.addEventListener('click', (e) => {
  const target = e.target.closest('button, a[data-line], a[data-used]');
  if (!target || target.disabled) return;
  const { tab, option, line, version, id, document: ofDocument, details, action, url, insert, list, table } = target.dataset;
  if (tab) return choose(target);
  if (target.dataset.used) { e.preventDefault(); return send({ type: 'used', at: Number(target.dataset.used) }); }
  if (target.dataset.run) return send({ type: 'run', command: target.dataset.run });
  if (option) return send({ type: 'option', option });
  if (line) { e.preventDefault(); return send({ type: 'goto', line: Number(line) }); }
  if (version) return send({ type: 'version', action: version, id });
  if (ofDocument) return send({ type: 'document', action: ofDocument });
  if (action === 'copy-link' && target.closest('#top')) return void navigator.clipboard.writeText(url);
  if (action && target.closest('#panel-review')) return send({ type: 'review', action });
  if (insert) return send({ type: 'insert', list, name: insert });
  if (table) return send({ type: 'table', name: table });
  // The form has its own handler for its buttons.
  if (hasForm && target.closest('#panel-metadata')) return;
  if (details) return send({ type: 'details', action: details });
  if (action === 'open-text') send({ type: 'openText' });
});
document.addEventListener('change', (e) => { if (e.target.dataset.tick) send({ type: 'version', action: 'tick', id: e.target.dataset.tick }); });
const shown = {};
let canInsert = panel.dataset.insert === 'true';
const allowInsert = () => {
  const hint = document.getElementById('insert-hint');
  if (hint !== null) hint.hidden = canInsert;
  for (const button of document.querySelectorAll('button[data-insert]')) {
    button.disabled = !canInsert;
    button.title = canInsert ? 'Put this at the cursor in the script.' : 'Click in the script first.';
  }
};
const fillPart = (id, html) => {
  if (shown[id] === html) return;
  shown[id] = html;
  const node = document.getElementById(id);
  const key = node.contains(document.activeElement) ? document.activeElement.dataset.key : undefined;
  const open = [...node.querySelectorAll('details[open][data-key]')].map((d) => d.dataset.key);
  node.innerHTML = html;
  const byKey = (k) => [...node.querySelectorAll('[data-key]')].find((n) => n.dataset.key === k);
  for (const k of open) byKey(k)?.setAttribute('open', '');
  if (key) byKey(key)?.focus();
};
window.addEventListener('message', ({ data }) => {
  if (data?.type === 'cursor' && data.script === panel.dataset.script) canInsert = true;
  if (data?.type === 'users' && data.script === panel.dataset.script && document.getElementById('used-by')) fillPart('used-by', data.html);
  // The form fills its lists before this runs.
  if (data?.type !== 'parts') return allowInsert();
  for (const [id, html] of Object.entries(data.parts)) fillPart(id, html);
  allowInsert();
  if (data.tab) showTab(data.tab);
  for (const tab of tabs) tab.classList.toggle('ready', data.ready.includes(tab.dataset.tab));
});
allowInsert();
send({ type: 'loaded' });`;

export interface ScriptPanelInput {
  codePath: string;
  name: string;
  area: ScriptArea;
  place: EnvironmentPlace | null;
  tab: PanelTab;
  /** Tabs with something new. */
  ready: readonly PanelTab[];
  top: string;
  /** The content of the Metadata tab, and whether it is the form, which has its own script. */
  metadata: string;
  hasForm: boolean;
  /** The script is a library, so other scripts can call it. */
  hasUsedBy: boolean;
  /** The user clicked in the script, so there is a place to insert a name. */
  canInsert: boolean;
  /** The content of the shown tab, unless that is Metadata; the others are sent when the user goes there. */
  shown: string;
  nonce: string;
  cspSource: string;
}

/** The ID of the element of a tab's content. */
export const partId = (tab: PanelTab): string => `panel-${tab}`;

/** What is above "Used by" in the first tab. */
export const METADATA_BODY = "metadata-body";

export function scriptPanelHtml(input: ScriptPanelInput): string {
  const { area, tab, ready, metadata, shown, codePath, name } = input;
  const tabButton = (t: PanelTab): string => `<button type="button" role="tab" id="tab-${t}" data-tab="${t}" aria-controls="${partId(t)}" aria-selected="${t === tab}" tabindex="${t === tab ? 0 : -1}"${ready.includes(t) ? ` class="ready"` : ""}>${tabTitle(t, area)}<span class="new" title="New">&nbsp;&#9679;<span class="hidden-text"> new</span></span></button>`;
  const content = (t: PanelTab): string => (t === "metadata" ? `<div id="${METADATA_BODY}">${metadata}</div>${input.hasUsedBy ? `<div id="used-by">${part("Used by", `<p class="soft">Looking for the scripts that call this library...</p>`)}</div>` : ""}` : t === tab ? shown : "");
  const panels = tabsOf(area).map((t) => `<div role="tabpanel" id="${partId(t)}" aria-labelledby="tab-${t}"${t === tab ? "" : " hidden"}>${content(t)}</div>`).join("");
  return page({
    help: canBeSent(area) ? HELP.metadata : HELP.scriptDetails,
    title: `Script: ${name}`,
    band: { title: name, place: input.place },
    body: `<div id="panel" data-script="${escapeHtml(codePath)}" data-insert="${input.canInsert}"><div class="stay"><div id="top">${input.top}</div><div class="tabs" role="tablist" aria-label="Options of the script">${tabsOf(area).map(tabButton).join("")}</div></div>${panels}</div>`,
    script: `const vscode = acquireVsCodeApi();\n${input.hasForm ? `{${FORM_SCRIPT}}\n` : ""}{${PANEL_SCRIPT}}`,
    nonce: input.nonce,
    cspSource: input.cspSource,
  });
}
