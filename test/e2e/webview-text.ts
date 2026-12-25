// Reads the HTML of an open webview page, and clicks in it, through VS Code's DevTools port, because the extension API cannot.

interface Target {
  type: string;
  url: string;
  webSocketDebuggerUrl: string;
}

const DOCUMENT = `document.getElementById("active-frame")?.contentDocument`;

function evaluate(target: Target, expression: string): Promise<string> {
  return new Promise((done, fail) => {
    const socket = new WebSocket(target.webSocketDebuggerUrl);
    socket.addEventListener("open", () => socket.send(JSON.stringify({ id: 1, method: "Runtime.evaluate", params: { expression, returnByValue: true } })));
    socket.addEventListener("error", () => fail(new Error("DevTools socket failed")));
    socket.addEventListener("message", (event) => {
      const message = JSON.parse(String(event.data));
      if (message.id !== 1) return;
      socket.close();
      done(String(message.result?.result?.value ?? ""));
    });
  });
}

async function inEveryPage(expression: string): Promise<string[]> {
  const port = process.env.BML_E2E_DEBUG_PORT;
  if (port === undefined) throw new Error("BML_E2E_DEBUG_PORT is not set; run npm run e2e");
  const targets = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()) as Target[];
  return Promise.all(targets.filter((t) => t.url.startsWith("vscode-webview://")).map((t) => evaluate(t, expression)));
}

/** The HTML of every webview page that is open now. */
export const webviewPages = (): Promise<string[]> => inEveryPage(`${DOCUMENT}?.body?.innerHTML ?? ""`);

/** Clicks the first element that matches in every open page; fails when no page has one. */
export async function clickInPage(selector: string): Promise<void> {
  const clicked = await inEveryPage(`(() => { const found = ${DOCUMENT}?.querySelector(${JSON.stringify(selector)}); found?.click(); return found ? "clicked" : ""; })()`);
  if (!clicked.includes("clicked")) throw new Error(`No open page has ${selector}`);
}
