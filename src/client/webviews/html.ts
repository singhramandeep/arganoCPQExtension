// Shared pieces for the extension's webview pages.

export function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

export interface PageInput {
  title: string;
  body: string;
  script: string;
  nonce: string;
  cspSource: string;
  /** Draws the page blocked: it takes no clicks or typing. */
  inert?: boolean;
}

const STYLE = `
body { font-family: var(--vscode-font-family); color: var(--vscode-foreground); padding: 12px 20px; }
h1 { font-size: 1.4em; } h2 { font-size: 1.1em; margin-top: 1.6em; }
label { display: block; margin: 8px 0 2px; font-weight: 600; }
input, select, textarea { width: 100%; box-sizing: border-box; padding: 4px 6px; color: var(--vscode-input-foreground);
  background: var(--vscode-input-background); border: 1px solid var(--vscode-input-border, transparent); }
input[readonly], input:disabled, select:disabled { opacity: 0.7; }
input[type="checkbox"], input[type="radio"] { width: auto; }
button:disabled { opacity: 0.5; cursor: default; }
.multi { border: 1px solid var(--vscode-input-border, var(--vscode-panel-border)); background: var(--vscode-input-background); padding: 4px 6px; max-height: 240px; overflow-y: auto; }
.choice { font-weight: normal; }
body[inert] { opacity: 0.6; }
textarea { min-height: 70px; font-family: var(--vscode-editor-font-family); }
button { margin: 8px 6px 0 0; padding: 4px 12px; color: var(--vscode-button-foreground); background: var(--vscode-button-background); border: none; cursor: pointer; }
button.secondary { color: var(--vscode-button-secondaryForeground); background: var(--vscode-button-secondaryBackground); }
button.danger { background: var(--vscode-errorForeground); }
.row { display: flex; gap: 8px; align-items: center; } .row > * { flex: 1; } .row > button { flex: 0 0 auto; }
.env { border: 1px solid var(--vscode-panel-border); padding: 8px 12px; margin: 10px 0; border-left-width: 5px; }
.env.prod { border-left-color: var(--vscode-errorForeground); }
.env.non-prod { border-left-color: var(--vscode-charts-green); }
.badge { font-size: 0.8em; padding: 1px 6px; border-radius: 8px; background: var(--vscode-badge-background); color: var(--vscode-badge-foreground); }
.badge.prod { background: var(--vscode-errorForeground); color: #fff; }
.hint { opacity: 0.75; font-size: 0.9em; } .error { color: var(--vscode-errorForeground); }
.step { display: inline-block; margin: 8px 10px 0 0; vertical-align: top; }
.step button { margin: 0; }
.step-run { display: block; margin-top: 2px; opacity: 0.75; font-size: 0.8em; max-width: 220px; }
`;

export function page(input: PageInput): string {
  const csp = `default-src 'none'; style-src 'unsafe-inline' ${input.cspSource}; script-src 'nonce-${input.nonce}';`;
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${escapeHtml(input.title)}</title><style>${STYLE}</style></head>
<body${input.inert === true ? " inert" : ""}>${input.body}
<script nonce="${input.nonce}">${input.script}</script></body></html>`;
}
