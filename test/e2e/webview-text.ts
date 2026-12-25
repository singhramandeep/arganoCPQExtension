// Reads the HTML of an open webview page through VS Code's DevTools port, because the extension API cannot.

interface Target {
  type: string;
  url: string;
  webSocketDebuggerUrl: string;
}

const EXPRESSION = `document.getElementById("active-frame")?.contentDocument?.body?.innerHTML ?? ""`;

function evaluate(target: Target): Promise<string> {
  return new Promise((done, fail) => {
    const socket = new WebSocket(target.webSocketDebuggerUrl);
    socket.addEventListener("open", () => socket.send(JSON.stringify({ id: 1, method: "Runtime.evaluate", params: { expression: EXPRESSION, returnByValue: true } })));
    socket.addEventListener("error", () => fail(new Error("DevTools socket failed")));
    socket.addEventListener("message", (event) => {
      const message = JSON.parse(String(event.data));
      if (message.id !== 1) return;
      socket.close();
      done(String(message.result?.result?.value ?? ""));
    });
  });
}

/** The HTML of every webview page that is open now. */
export async function webviewPages(): Promise<string[]> {
  const port = process.env.BML_E2E_DEBUG_PORT;
  if (port === undefined) throw new Error("BML_E2E_DEBUG_PORT is not set; run npm run e2e");
  const targets = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()) as Target[];
  return Promise.all(targets.filter((t) => t.url.startsWith("vscode-webview://")).map(evaluate));
}
