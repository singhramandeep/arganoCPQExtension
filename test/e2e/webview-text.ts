// Reads the HTML of an open webview page, and clicks in it, through VS Code's DevTools port, because the extension API cannot.

interface Target {
  type: string;
  url: string;
  webSocketDebuggerUrl: string;
}

const HTML = `document.getElementById("active-frame")?.contentDocument?.body?.innerHTML ?? ""`;

const evaluate = (target: Target, expression: string): Promise<string> => send(target, "Runtime.evaluate", { expression, returnByValue: true });

/** Empty when the page is gone: VS Code can replace a page between the list and the connection. Callers try again. */
function send(target: Target, method: string, params: object): Promise<string> {
  return new Promise((done) => {
    const socket = new WebSocket(target.webSocketDebuggerUrl);
    socket.addEventListener("open", () => socket.send(JSON.stringify({ id: 1, method, params })));
    socket.addEventListener("error", () => done(""));
    socket.addEventListener("close", () => done(""));
    socket.addEventListener("message", (event) => {
      const message = JSON.parse(String(event.data));
      if (message.id !== 1) return;
      done(String(message.result?.result?.value ?? ""));
      socket.close();
    });
  });
}

async function allTargets(): Promise<Target[]> {
  const port = process.env.BML_E2E_DEBUG_PORT;
  if (port === undefined) throw new Error("BML_E2E_DEBUG_PORT is not set; run npm run e2e");
  return (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()) as Target[];
}

const pageTargets = async (): Promise<Target[]> => (await allTargets()).filter((t) => t.url.startsWith("vscode-webview://"));

/** The window of VS Code itself. */
async function workbench(): Promise<Target> {
  const target = (await allTargets()).find((t) => t.type === "page" && t.url.includes("workbench"));
  if (target === undefined) throw new Error("The VS Code window was not found");
  return target;
}

/** The HTML of every webview page that is open now. */
export async function webviewPages(): Promise<string[]> {
  return Promise.all((await pageTargets()).map((t) => evaluate(t, HTML)));
}

/** Runs `script` in the open page that has the element `selector`; `doc` is the page. Undefined when no page has it yet. */
export async function inWebview(selector: string, script: string): Promise<true | undefined> {
  const expression = `(() => { const doc = document.getElementById("active-frame")?.contentDocument; if (!doc?.querySelector(${JSON.stringify(selector)})) return ""; ${script}; return "done"; })()`;
  const results = await Promise.all((await pageTargets()).map((t) => evaluate(t, expression)));
  return results.includes("done") ? true : undefined;
}

/** Whether `condition` holds in the open page that has the element `selector`. `inWebview` alone does not look at what its script gives. */
export const isInPage = (selector: string, condition: string): Promise<true | undefined> => inWebview(selector, `if (!(${condition})) return ""`);

/** Clicks the first element that matches in the open pages; fails when no page has one. */
export async function clickInPage(selector: string): Promise<void> {
  if ((await inWebview(selector, `doc.querySelector(${JSON.stringify(selector)}).click()`)) === undefined) throw new Error(`No open page has ${selector}`);
}

/** Clicks a button of a message in the corner. Undefined when it is not there yet. */
export async function clickInMessage(label: string): Promise<true | undefined> {
  const button = `[...document.querySelectorAll(".notifications-toasts .monaco-button")].find((b) => b.textContent === ${JSON.stringify(label)})`;
  return (await evaluate(await workbench(), `(() => { const button = ${button}; button?.click(); return button ? "done" : ""; })()`)) === "done" ? true : undefined;
}

/** The text of the Explorer rows that are on the screen. */
export async function workbenchText(): Promise<string> {
  return evaluate(await workbench(), `[...document.querySelectorAll(".pane-body .monaco-list-row")].map((r) => r.textContent).join("\\n")`);
}

/** The title and the message of the input box that is open; empty when there is none. */
export async function inputBoxText(): Promise<string> {
  return evaluate(await workbench(), `[...document.querySelectorAll(".quick-input-widget")].filter((w) => w.offsetParent !== null || w.getClientRects().length > 0).map((w) => w.textContent).join("\\n")`);
}

/** Right-clicks a row, reads the menu and closes it again. Undefined when there is no menu yet. */
export async function menuOfRow(name: string): Promise<string[] | undefined> {
  if ((await clickRow(name, "menu")) === undefined) return undefined;
  await new Promise((resolve) => setTimeout(resolve, 300));
  const target = await workbench();
  const labels = await evaluate(target, `[...document.querySelectorAll(".context-view")].filter((v) => v.style.display !== "none").flatMap((v) => [...v.querySelectorAll(".monaco-menu .action-label:not(.separator)")]).map((a) => a.textContent).join("\\n")`);
  await pressEscape();
  return labels === "" ? undefined : labels.split("\n");
}

/** The number of the Ctrl key in the protocol of the browser. */
const CTRL = 2;

/** Finds the row of a tree by its name and uses the mouse on it. Undefined when the row is not on the screen, or not open, yet. */
export async function clickRow(name: string, action: "expand" | "click" | "ctrlClick" | "menu" | "find"): Promise<true | undefined> {
  const target = await workbench();
  const find = `(() => {
    const row = [...document.querySelectorAll(".pane-body .monaco-list-row")].find((r) => r.querySelector(".label-name")?.textContent === ${JSON.stringify(name)});
    if (!row) return "";
    // A row with an action of its own opens only with its arrow.
    const arrow = ${action === "expand"} ? row.querySelector(".monaco-tl-twistie")?.getBoundingClientRect() : undefined;
    if (arrow?.width > 0) return JSON.stringify({ x: arrow.left + arrow.width / 2, y: arrow.top + arrow.height / 2, open: row.getAttribute("aria-expanded") === "true" });
    const box = row.getBoundingClientRect();
    // The parents that stay at the top can cover a row: a click would open the parent.
    if (${action === "click"} && document.elementFromPoint(box.left + Math.min(60, box.width / 2), box.top + box.height / 2)?.closest(".monaco-list-row") !== row) return "";
    return JSON.stringify({ x: box.left + Math.min(60, box.width / 2), y: box.top + box.height / 2, open: row.getAttribute("aria-expanded") === "true" });
  })()`;
  const found = await evaluate(target, find);
  if (found === "") return undefined;
  const { x, y, open } = JSON.parse(found) as { x: number; y: number; open: boolean };
  if (action === "find" || (action === "expand" && open)) return true;
  const button = action === "menu" ? "right" : "left";
  for (const type of ["mousePressed", "mouseReleased"]) await send(target, "Input.dispatchMouseEvent", { type, x, y, button, clickCount: 1, modifiers: action === "ctrlClick" ? CTRL : 0 });
  return action === "expand" ? undefined : true;
}

/** The label of the selected row of the Explorer; empty when it is not in the visible part. */
export async function selectedRow(): Promise<string> {
  return evaluate(await workbench(), `document.querySelector(".pane-body .monaco-list-row.selected .label-name")?.textContent ?? ""`);
}

/** Closes the lists below the Explorer, which take half of its height: a row outside the visible part is not in the page. */
export async function closeOtherLists(): Promise<true | undefined> {
  const others = await evaluate(await workbench(), `(() => {
    const headers = [...document.querySelectorAll(".sidebar .pane-header")];
    headers.slice(1).filter((h) => h.classList.contains("expanded")).forEach((h) => h.click());
    return headers.length > 1 ? String(headers.slice(1).filter((h) => h.classList.contains("expanded")).length) : "";
  })()`);
  return others === "0" ? true : undefined;
}

/** Turns the mouse wheel over the Explorer; a row outside the visible part is not in the page. */
export async function scrollExplorer(deltaY: number): Promise<undefined> {
  const target = await workbench();
  const box = await evaluate(target, `(() => { const b = document.querySelector(".pane-body .monaco-list")?.getBoundingClientRect(); return b ? JSON.stringify({ x: b.left + 40, y: b.top + b.height / 2 }) : ""; })()`);
  if (box !== "") await send(target, "Input.dispatchMouseEvent", { type: "mouseWheel", ...(JSON.parse(box) as object), deltaX: 0, deltaY });
  return undefined;
}

/** Moves the mouse to the first element that matches and has this text, and clicks when asked. The menu of the editor is in a shadow root. Undefined when it is not there yet. */
export async function pointAt(selector: string, text: string, isClick = false): Promise<true | undefined> {
  const target = await workbench();
  const box = await evaluate(target, `(() => { const roots = [document, ...[...document.querySelectorAll(".shadow-root-host")].map((h) => h.shadowRoot)]; const e = roots.flatMap((r) => [...r.querySelectorAll(${JSON.stringify(selector)})]).find((x) => x.textContent.trim().startsWith(${JSON.stringify(text)})); const b = e?.getBoundingClientRect(); return b ? JSON.stringify({ x: b.left + b.width / 2, y: b.top + b.height / 2 }) : ""; })()`);
  if (box === "") return undefined;
  for (const type of isClick ? ["mouseMoved", "mousePressed", "mouseReleased"] : ["mouseMoved"]) {
    await send(target, "Input.dispatchMouseEvent", { type, ...(JSON.parse(box) as object), button: type === "mouseMoved" ? "none" : "left", clickCount: type === "mouseMoved" ? 0 : 1 });
  }
  return true;
}

export async function pressEscape(): Promise<void> {
  const target = await workbench();
  for (const type of ["keyDown", "keyUp"]) await send(target, "Input.dispatchKeyEvent", { type, key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
}

/** Clicks an element of an open page with the mouse. VS Code ignores a click by script on a `command:` link. Undefined when it is not there yet. */
export async function mouseClickInPage(selector: string): Promise<true | undefined> {
  const page = `document.getElementById("active-frame")?.contentDocument?.querySelector(${JSON.stringify(selector)})?.getBoundingClientRect()`;
  const inPage = (await Promise.all((await pageTargets()).map((t) => evaluate(t, `(() => { const b = ${page}; return b && b.width > 0 ? JSON.stringify([b.left + b.width / 2, b.top + b.height / 2]) : ""; })()`)))).find((found) => found !== "");
  const target = await workbench();
  const frame = await evaluate(target, `(() => { const b = [...document.querySelectorAll("iframe.webview")].map((f) => f.getBoundingClientRect()).find((r) => r.width > 0); return b ? JSON.stringify([b.left, b.top]) : ""; })()`);
  if (inPage === undefined || frame === "") return undefined;
  const [[x, y], [left, top]] = [JSON.parse(inPage), JSON.parse(frame)] as [number, number][];
  for (const type of ["mousePressed", "mouseReleased"]) await send(target, "Input.dispatchMouseEvent", { type, x: left + x, y: top + y, button: "left", clickCount: 1 });
  return true;
}
