// Welcome (fresh install) and What's New (update) webview page.

import type { ReleaseSection } from "../../shared/onboarding-release.ts";
import { escapeHtml, page } from "./html.ts";

export interface WelcomePageInput {
  mode: "install" | "update";
  currentVersion: string;
  sections: readonly ReleaseSection[];
  repoUrl: string;
  nonce: string;
  cspSource: string;
}

function renderBulletBody(body: string): string {
  const lines = body
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return "";
  const items = lines
    .map((line) => {
      const text = line.replace(/^[-*]\s+/, "");
      const html = escapeHtml(text)
        .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
        .replace(/`([^`]+)`/g, "<code>$1</code>");
      return `<li>${html}</li>`;
    })
    .join("");
  return `<ul>${items}</ul>`;
}

function installBody(repoUrl: string): string {
  return `<h1>Welcome to Argano Oracle CPQ BML</h1>
<p>Follow the guided setup in <strong>Manage Customer Environments</strong> to connect your CPQ site, download BML code, fetch commerce attributes and data tables, and generate AI metadata.</p>
<p><button type="button" data-action="manageEnvironments">Open Manage Customer Environments</button> <button type="button" class="secondary" data-action="openRepo">Open GitHub Repository</button></p>
<h2>Quick Setup Order</h2>
<ol>
<li><strong>Step 1: Save</strong> — Add your customer and CPQ environment URL, username, password, and commerce process.</li>
<li><strong>Step 2: Download code</strong> — Pull Util and Commerce libraries into your workspace and build the Library Directory.</li>
<li><strong>Step 3: Fetch system attributes</strong> — Download the system attributes, so each attribute goes in the right <code>-meta.json</code> list. The next steps need it.</li>
<li><strong>Step 4: Fetch attributes</strong> — Download commerce attributes for hover, completion, and metadata checks.</li>
<li><strong>Step 5: Fetch attribute details</strong> — Download menu item values for Menu attributes.</li>
<li><strong>Step 6: Fetch data tables</strong> — Cache data table schemas for <code>bmql()</code> validation and hover.</li>
<li><strong>Step 7: Analyze code</strong> — Generate <code>common-variables.md</code>, update the usage counts in <code>system-attributes.md</code> and refresh <code>library-directory.md</code>.</li>
</ol>
<h2>Shortcuts</h2>
<p><code>Ctrl+Alt+V</code> Validate &nbsp;|&nbsp; <code>Ctrl+Alt+S</code> Save to CPQ &nbsp;|&nbsp; <code>Ctrl+Alt+D</code> Deploy to CPQ &nbsp;|&nbsp; <code>Ctrl+Alt+R</code> Review script (use <code>Cmd</code> on macOS).</p>
<p class="hint">Repository &amp; documentation: <code>${escapeHtml(repoUrl)}</code></p>`;
}

function updateBody(currentVersion: string, sections: readonly ReleaseSection[], repoUrl: string): string {
  const rendered = sections.length > 0
    ? sections
        .map((s) => `<h2>v${escapeHtml(s.version)}${s.date ? ` <span class="hint">(${escapeHtml(s.date)})</span>` : ""}</h2>${renderBulletBody(s.body)}`)
        .join("")
    : `<p>Updated to version <strong>${escapeHtml(currentVersion)}</strong>. See the full release notes on GitHub.</p>`;
  return `<h1>What's New in Argano Oracle CPQ BML v${escapeHtml(currentVersion)}</h1>
<p><button type="button" data-action="manageEnvironments">Open Manage Customer Environments</button> <button type="button" class="secondary" data-action="openRepo">View on GitHub</button></p>
${rendered}
<p class="hint">Repository: <code>${escapeHtml(repoUrl)}</code></p>`;
}

const SCRIPT = `
const vscode = acquireVsCodeApi();
document.addEventListener('click', (e) => {
  const action = e.target.dataset && e.target.dataset.action;
  if (action) vscode.postMessage({ type: action });
});
`;

export function welcomePageHtml(input: WelcomePageInput): string {
  const title = input.mode === "install"
    ? "Welcome to Argano Oracle CPQ BML"
    : `What's New in Argano Oracle CPQ BML v${input.currentVersion}`;
  const body = input.mode === "install"
    ? installBody(input.repoUrl)
    : updateBody(input.currentVersion, input.sections, input.repoUrl);
  return page({ title, body, script: SCRIPT, nonce: input.nonce, cspSource: input.cspSource });
}
