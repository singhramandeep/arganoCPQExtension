// Reads the HTML of an open webview page, and clicks in it, through VS Code's DevTools port, because the extension API cannot.

interface Target {
  type: string;
  url: string;
  webSocketDebuggerUrl: string;
}

const HTML = `document.getElementById("active-frame")?.contentDocument?.body?.innerHTML ?? ""`;

/** Empty when the page is gone: VS Code can replace a page between the list and the connection. Callers try again. */
function evaluate(target: Target, expression: string): Promise<string> {
  return new Promise((done) => {
    const socket = new WebSocket(target.webSocketDebuggerUrl);
    socket.addEventListener("open", () => socket.send(JSON.stringify({ id: 1, method: "Runtime.evaluate", params: { expression, returnByValue: true } })));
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

async function pageTargets(): Promise<Target[]> {
  const port = process.env.BML_E2E_DEBUG_PORT;
  if (port === undefined) throw new Error("BML_E2E_DEBUG_PORT is not set; run npm run e2e");
  const targets = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()) as Target[];
  return targets.filter((t) => t.url.startsWith("vscode-webview://"));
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

/** Clicks the first element that matches in the open pages; fails when no page has one. */
export async function clickInPage(selector: string): Promise<void> {
  if ((await inWebview(selector, `doc.querySelector(${JSON.stringify(selector)}).click()`)) === undefined) throw new Error(`No open page has ${selector}`);
}
