// The page Update to a New Version: what the user does by hand when Install Update did not work.

import { upgradeInstruction } from "../../shared/environment-setup.ts";
import { HELP } from "../../shared/guides.ts";
import { vsixName } from "../../shared/update-check.ts";
import type { Editor } from "../../shared/update-check.ts";
import { escapeHtml, note, page, part } from "./html.ts";

export const UPDATE_PAGE_TITLE = "Update to a New Version";

export interface FailedUpdate {
  version: string;
  /** Why it did not work, as the end of a sentence. */
  reason: string;
  /** The checked file, when only the installation failed. */
  file: string | null;
}

export type UpdatePageAction = "download" | "copyPath" | "showInFolder" | "chooseFile" | "reload" | "environments" | "releases";

const button = (action: UpdatePageAction, label: string, isPrimary = false): string => `<button type="button"${isPrimary ? ` class="primary"` : ""} data-action="${action}">${label}</button>`;

const SCRIPT = `
const vscode = acquireVsCodeApi();
document.addEventListener('click', (e) => {
  const action = e.target.dataset && e.target.dataset.action;
  if (action) vscode.postMessage({ type: action });
});
`;

export function updatePageHtml({ version, reason, file, editor, nonce, cspSource }: FailedUpdate & { editor: Editor; nonce: string; cspSource: string }): string {
  const name = escapeHtml(editor.name);
  const vsix = vsixName(version);
  const steps: readonly (readonly [text: string, buttons: string])[] = [
    file === null
      ? [`Download <code>${vsix}</code>. It is saved in the downloads folder of your browser.`, button("download", "Download the .vsix", true)]
      : [`The file is already downloaded and checked:<br><code>${escapeHtml(file)}</code>`, button("copyPath", "Copy Path") + button("showInFolder", "Show in Folder")],
    [`Select the button and choose the ${file === null ? "downloaded file" : "file of step 1"}. Do not uninstall the old version first.`, button("chooseFile", "Install from VSIX...", file !== null)],
    [`Reload the window. The new version works only after this.`, button("reload", "Reload Window")],
    [escapeHtml(upgradeInstruction()), button("environments", "Manage Customer Environments")],
  ];
  const terminal =
    editor.command === null
      ? ""
      : `<p>From a terminal${file === null ? ", in the folder with the file" : ""}:</p><pre>${escapeHtml(`${editor.command} --install-extension "${file ?? vsix}" --force`)}</pre>`;
  const body = `${note(`<strong>Version ${version} could not be installed:</strong> ${escapeHtml(reason)}.`, "error")}
${part("Install it by hand", `<ol>${steps.map(([text, buttons]) => `<li><p>${text}</p><p>${buttons}</p></li>`).join("")}</ol>`)}
${part("Without the button of step 2", `<p>In ${name}, press <code>Ctrl+Shift+P</code> (<code>Cmd+Shift+P</code> on macOS), run <strong>Extensions: Install from VSIX...</strong> and choose the file.</p>${terminal}<p>${button("releases", "See All Releases")}</p>`)}`;
  return page({ help: HELP.update, band: { title: UPDATE_PAGE_TITLE }, body, script: SCRIPT, nonce, cspSource });
}
