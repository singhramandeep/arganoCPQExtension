// Welcome (fresh install) and What's New (update) webview page.

import { EXPLORER_GUIDE, OPEN_EXPLORER } from "../../shared/explorer-guide.ts";
import { ALL_SETUP_ACTIONS, isOptionalStep, setupStepPurpose, setupStepTitle, upgradeInstruction } from "../../shared/environment-setup.ts";
import { guideLink, guidePageCommand } from "../../shared/guides.ts";
import type { GuideInfo } from "../../shared/guides.ts";
import type { ReleaseSection } from "../../shared/onboarding-release.ts";
import { escapeHtml, lead, note, page, part, table } from "./html.ts";

export interface WelcomePageInput {
  mode: "install" | "update";
  currentVersion: string;
  sections: readonly ReleaseSection[];
  guides: readonly GuideInfo[];
  repoUrl: string;
  nonce: string;
  cspSource: string;
}

/** The version with the new name of the extension. */
const RENAMED_IN = "0.1.120";

/** A link of the release notes: a guide opens in the extension, anything else in the browser. */
function noteLink(label: string, url: string): string {
  const target = guideLink(url);
  return `<a href="${target === null ? url : guidePageCommand(target.ref, target.anchor)}">${label}</a>`;
}

function renderBulletBody(body: string): string {
  const lines = body
    .replace(/<!--.*?-->/g, "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return "";
  const items = lines
    .map((line) => {
      const text = line.replace(/^[-*]\s+/, "");
      const html = escapeHtml(text)
        .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
        .replace(/`([^`]+)`/g, "<code>$1</code>")
        .replace(/\[([^\]]+)\]\((https:\/\/[^)\s]+)\)/g, (_, label: string, url: string) => noteLink(label, url));
      return `<li>${html}</li>`;
    })
    .join("");
  return `<ul>${items}</ul>`;
}

const ACTIONS = `<button type="button" class="primary" data-action="manageEnvironments">Open Manage Customer Environments</button><button type="button" data-action="openRepo">Open on GitHub</button><button type="button" data-action="openReleases">See All Releases</button>`;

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

function guidesPart(guides: readonly GuideInfo[]): string {
  const rows = guides.map(({ id, title, summary, sections }) => `<li><span><a href="${guidePageCommand(`${id}/${sections[0].pages[0]}`)}"><strong>${escapeHtml(title)}</strong></a> <span class="soft">${escapeHtml(summary)}</span></span></li>`);
  return part("Guides", `<ul class="rows">${rows.join("")}</ul>`, `<a href="${guidePageCommand("")}">All guides</a>`);
}

function installBody(guides: readonly GuideInfo[]): string {
  const steps = [...FIRST_STEPS, ...ALL_SETUP_ACTIONS.map((action) => [`${setupStepTitle(action)}${isOptionalStep(action) ? " (optional)" : ""}`, setupStepPurpose(action)] as const)];
  const items = steps.map(([title, purpose]) => `<li><span class="dot" aria-hidden="true"></span><div><strong>${escapeHtml(title)}</strong><span class="soft">${escapeHtml(purpose)}</span></div></li>`);
  const keys = SHORTCUTS.map(([combination, does]) => `<tr><td><code>${combination}</code></td><td>${does}</td></tr>`);
  return `${lead("<p>Connect your CPQ site and download its code. The page guides you through the steps below.</p>", ACTIONS)}
${guidesPart(guides)}
${part("Set up an environment", `<ol class="steps">${items.join("")}</ol>`)}
${part("Shortcuts", `${table(["Keys", "What it does"], keys)}<p class="soft">On macOS, use Cmd instead of Ctrl.</p>`)}`;
}

/** The newest release is open; the older ones open on a click. */
function releaseHtml(release: ReleaseSection, index: number): string {
  const date = release.date === "" ? "" : ` <span class="soft">${escapeHtml(release.date)}</span>`;
  return `<details class="part"${index === 0 ? " open" : ""}><summary><strong>${escapeHtml(release.version)}</strong>${date}</summary>${renderBulletBody(release.body)}</details>`;
}

const explorerNote = (): string => note(`<strong>${escapeHtml(EXPLORER_GUIDE)}</strong> <button type="button" data-action="openExplorer">${OPEN_EXPLORER}</button>`);

const RENAMED = note(`<strong>The extension has a new name.</strong> Argano Oracle CPQ BML Extension is now called Oracle CPQ BML Workbench. It replaced the old version, so there is nothing to uninstall. Your settings, passwords and files are unchanged. The Argano CPQ Explorer is now the CPQ Explorer.`);

function updateBody(sections: readonly ReleaseSection[], guides: readonly GuideInfo[]): string {
  const releases = sections.length > 0 ? sections.map(releaseHtml).join("") : "<p>See the release notes on GitHub.</p>";
  return `${lead("<p>What changed since the version you had.</p>", ACTIONS)}
${sections.some((s) => s.version === RENAMED_IN) ? RENAMED : ""}
${note(`<strong>Do this first.</strong> ${escapeHtml(upgradeInstruction())}`, "warning")}
${explorerNote()}
${guidesPart(guides)}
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
  const title = isInstall ? "Welcome to Oracle CPQ BML Workbench" : `What's New in Oracle CPQ BML Workbench v${input.currentVersion}`;
  const body = `${isInstall ? installBody(input.guides) : updateBody(input.sections, input.guides)}
<p class="soft">Documentation and source: <code>${escapeHtml(input.repoUrl)}</code></p>`;
  return page({ help: null, band: { title }, body, script: SCRIPT, nonce: input.nonce, cspSource: input.cspSource });
}
