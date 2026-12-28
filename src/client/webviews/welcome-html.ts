// Welcome (fresh install) and What's New (update) webview page.

import { EXPLORER_GUIDE, OPEN_EXPLORER } from "../../shared/explorer-guide.ts";
import { ALL_SETUP_ACTIONS, isOptionalStep, setupStepPurpose, setupStepTitle, upgradeInstruction } from "../../shared/environment-setup.ts";
import type { ReleaseSection } from "../../shared/onboarding-release.ts";
import { escapeHtml, lead, note, page, part, table } from "./html.ts";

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

const ACTIONS = `<button type="button" class="primary" data-action="manageEnvironments">Open Manage Customer Environments</button><button type="button" data-action="openRepo">Open on GitHub</button>`;

const FIRST_STEPS: readonly (readonly [title: string, purpose: string])[] = [
  ["Save the connection", "Add your customer, then the CPQ address, user name and password."],
  ["Choose the commerce processes", "Tick them in the list loaded from CPQ, select Apply, check the document names and save."],
];

const SHORTCUTS: readonly (readonly [keys: string, does: string])[] = [
  ["Ctrl+Alt+V", "Validate"],
  ["Ctrl+Alt+S", "Save to CPQ"],
  ["Ctrl+Alt+D", "Deploy to CPQ"],
  ["Ctrl+Alt+R", "Review script"],
];

function installBody(): string {
  const steps = [...FIRST_STEPS, ...ALL_SETUP_ACTIONS.map((action) => [`${setupStepTitle(action)}${isOptionalStep(action) ? " (optional)" : ""}`, setupStepPurpose(action)] as const)];
  const items = steps.map(([title, purpose]) => `<li><span class="dot" aria-hidden="true"></span><div><strong>${escapeHtml(title)}</strong><span class="soft">${escapeHtml(purpose)}</span></div></li>`);
  const keys = SHORTCUTS.map(([combination, does]) => `<tr><td><code>${combination}</code></td><td>${does}</td></tr>`);
  return `${lead("<p>Connect your CPQ site and download its code. The page guides you through the steps below.</p>", ACTIONS)}
${part("Set up an environment", `<ol class="steps">${items.join("")}</ol>`)}
${part("Shortcuts", `${table(["Keys", "What it does"], keys)}<p class="soft">On macOS, use Cmd instead of Ctrl.</p>`)}`;
}

/** The newest release is open; the older ones open on a click. */
function releaseHtml(release: ReleaseSection, index: number): string {
  const date = release.date === "" ? "" : ` <span class="soft">${escapeHtml(release.date)}</span>`;
  return `<details class="part"${index === 0 ? " open" : ""}><summary><strong>${escapeHtml(release.version)}</strong>${date}</summary>${renderBulletBody(release.body)}</details>`;
}

const explorerNote = (): string => note(`<strong>${escapeHtml(EXPLORER_GUIDE)}</strong> <button type="button" data-action="openExplorer">${OPEN_EXPLORER}</button>`);

function updateBody(sections: readonly ReleaseSection[]): string {
  const releases = sections.length > 0 ? sections.map(releaseHtml).join("") : "<p>See the release notes on GitHub.</p>";
  return `${lead("<p>What changed since the version you had.</p>", ACTIONS)}
${note(`<strong>Do this first.</strong> ${escapeHtml(upgradeInstruction())}`, "warning")}
${explorerNote()}
${releases}`;
}

const SCRIPT = `
const vscode = acquireVsCodeApi();
document.addEventListener('click', (e) => {
  const action = e.target.dataset && e.target.dataset.action;
  if (action) vscode.postMessage({ type: action });
});
`;

export function welcomePageHtml(input: WelcomePageInput): string {
  const isInstall = input.mode === "install";
  const title = isInstall ? "Welcome to Argano Oracle CPQ BML" : `What's New in Argano Oracle CPQ BML v${input.currentVersion}`;
  const body = `${isInstall ? installBody() : updateBody(input.sections)}
<p class="soft">Documentation and source: <code>${escapeHtml(input.repoUrl)}</code></p>`;
  return page({ band: { title }, body, script: SCRIPT, nonce: input.nonce, cspSource: input.cspSource });
}
