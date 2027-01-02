// The script of the pages that edit or create a CPQ user. The fields are drawn only when their values come from elsewhere, so that
// typing is never disturbed; the parts are drawn after each change.

/** What the page script gets each time. */
export interface UserPageDraw {
  type: "draw";
  version: number;
  /** Nothing can be typed or sent. */
  isBusy: boolean;
  parts: Record<string, string>;
  /** The fields; the page takes them only with another version. */
  form: Record<string, string>;
}

/** The button that sends is in the element `save`, and its `data-act` is the type of the message. A script after this one can set `hooks`. */
export const USER_PAGE_SCRIPT = `
const vscode = acquireVsCodeApi();
const field = (id) => document.getElementById(id);
const all = (selector, from = document) => Array.from(from.querySelectorAll(selector));
const hooks = { typed: () => {}, busy: () => {}, send: () => ({}) };
let version = null;
let isBusy = false;
const valueOf = (input) => (input.type === 'checkbox' ? input.checked : input.value);
const sendTyped = () => {
  const fields = {};
  const permissions = {};
  for (const input of all('[data-field]:enabled')) fields[input.dataset.field] = valueOf(input);
  for (const input of all('[data-permission]:enabled')) permissions[input.dataset.permission] = valueOf(input);
  vscode.postMessage({ type: 'typed', version, fields, permissions });
  hooks.typed();
};
const setBusy = (on) => {
  isBusy = on;
  field('form').inert = on;
  for (const button of all('[data-act]', field('save'))) button.disabled = button.disabled || on;
  hooks.busy(on);
};
document.addEventListener('input', ({ target }) => {
  if (target.id === 'group-text') vscode.postMessage({ type: 'groupText', text: target.value });
  else if (target.dataset.field || target.dataset.permission) sendTyped();
});
document.addEventListener('click', (event) => {
  const target = event.target.closest('[data-act]');
  if (!target || isBusy) return;
  const { act, key, index } = target.dataset;
  const isSent = field('save').contains(target);
  // At once: a second click can come before the answer.
  if (isSent) setBusy(true);
  vscode.postMessage({ type: act, key, index: index === undefined ? undefined : Number(index), ...(isSent ? hooks.send() : {}) });
});
const shown = {};
const same = (a, b) => JSON.stringify({ ...a.dataset }) === JSON.stringify({ ...b.dataset });
const fill = (id, html, isForced) => {
  if (!isForced && shown[id] === html) return false;
  shown[id] = html;
  const node = field(id);
  const active = node.contains(document.activeElement) ? document.activeElement : null;
  node.innerHTML = html;
  // After Add Group or Remove the button is gone; the search field is the next best place for the keyboard.
  if (active) (all(active.tagName, node).find((other) => same(active, other)) ?? (id.startsWith('group-') ? field('group-text') : null))?.focus({ preventScroll: true });
  return true;
};
window.addEventListener('message', ({ data }) => {
  if (data.type !== 'draw') return;
  const isOther = version !== data.version;
  version = data.version;
  if (isOther) for (const [id, html] of Object.entries(data.form)) fill(id, html, true);
  const changed = Object.entries(data.parts).filter(([id, html]) => fill(id, html)).map(([id]) => id);
  setBusy(data.isBusy);
  // The answer of CPQ is at the top.
  if (changed.includes('notice') && data.parts.notice !== '') window.scrollTo(0, 0);
});
vscode.postMessage({ type: 'ready' });
`;
