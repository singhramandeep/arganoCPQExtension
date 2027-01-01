// The guides: one tab for all pages, "BML: Open User Guide", "BML: Search Guides", and the links to one page.

import { randomBytes } from "node:crypto";
import { join } from "node:path";
import * as vscode from "vscode";
import { OPEN_GUIDE_PAGE, searchGuides } from "../../shared/guides.ts";
import { showErrorMessage } from "../dialogs.ts";
import { loadGuides } from "../guide-files.ts";
import { log } from "../files.ts";
import { registerCommand } from "../register-command.ts";
import { guideHtml, hitsHtml } from "../webviews/guide-html.ts";

interface Manifest {
  contributes: {
    commands: { command: string; title: string }[];
    menus: { commandPalette?: { command: string; when: string }[] };
  };
}

interface Place {
  ref: string;
  anchor: string;
}

interface GuideMessage {
  type?: string;
  ref?: unknown;
  anchor?: unknown;
  command?: unknown;
  text?: unknown;
}

const HOME: Place = { ref: "", anchor: "" };
const asText = (value: unknown): string => (typeof value === "string" ? value : "");

/** Commands that work without an open script or a row of the Explorer: the ones the Command Palette always shows. */
export function commandsToRun({ contributes }: Manifest): Map<string, string> {
  const limited = new Set((contributes.menus.commandPalette ?? []).map((entry) => entry.command));
  return new Map(contributes.commands.filter(({ command }) => !limited.has(command)).map(({ command, title }) => [`BML: ${title}`, command]));
}

export function registerGuides(context: vscode.ExtensionContext, resources: string, output: vscode.OutputChannel): void {
  const commands = commandsToRun(context.extension.packageJSON as Manifest);
  const runnable = new Set(commands.values());
  let panel: vscode.WebviewPanel | undefined;
  let shown = HOME;
  let earlier: Place[] = [];

  const answer = (message: GuideMessage): void => {
    if (message.type === "page") return go({ ref: asText(message.ref), anchor: asText(message.anchor) });
    if (message.type === "back") return draw(earlier.pop() ?? HOME);
    if (message.type === "command" && runnable.has(asText(message.command))) return void vscode.commands.executeCommand(asText(message.command));
    if (message.type === "search") {
      const text = asText(message.text);
      void panel?.webview.postMessage({ type: "found", text, html: hitsHtml(searchGuides(loadGuides(resources).pages, text)) });
    }
  };

  const createPanel = (): vscode.WebviewPanel => {
    const created = vscode.window.createWebviewPanel("argano.bml.guide", "Guides", vscode.ViewColumn.Active, {
      enableScripts: true,
      enableFindWidget: true,
      localResourceRoots: [vscode.Uri.file(join(resources, "guide", "images"))],
    });
    created.onDidDispose(() => {
      panel = undefined;
      shown = HOME;
      earlier = [];
    });
    created.webview.onDidReceiveMessage(answer);
    return created;
  };

  const draw = (place: Place): void => {
    try {
      const { guides, pages } = loadGuides(resources);
      panel ??= createPanel();
      const { webview } = panel;
      const images = webview.asWebviewUri(vscode.Uri.file(join(resources, "guide", "images"))).toString();
      const { title, html } = guideHtml({ guides, pages, ...place, canGoBack: earlier.length > 0, images, commands, nonce: randomBytes(16).toString("hex"), cspSource: webview.cspSource });
      shown = place;
      panel.title = title;
      webview.html = html;
      panel.reveal(undefined, false);
    } catch (error) {
      log(output, "Could not open the guides", error);
      void showErrorMessage("Could not open the guides. See Output > Oracle CPQ BML Workbench.");
    }
  };

  /** Opens a page and remembers the one before it for Back. */
  const go = (place: Place): void => {
    if (panel !== undefined && shown.ref !== place.ref) earlier.push(shown);
    draw(place);
  };

  context.subscriptions.push(
    registerCommand("argano.bml.openUserGuide", () => go(HOME)),
    registerCommand(OPEN_GUIDE_PAGE, (ref?: unknown, anchor?: unknown) => go({ ref: asText(ref), anchor: asText(anchor) })),
    registerCommand("argano.bml.searchGuides", () => searchGuidesCommand(resources, output)),
  );
}

interface PagePick extends vscode.QuickPickItem {
  ref: string;
}

function searchGuidesCommand(resources: string, output: vscode.OutputChannel): void {
  try {
    const { pages } = loadGuides(resources);
    const every = pages.map((page): PagePick => ({ label: page.title, description: `${page.guide} / ${page.section}`, ref: page.ref }));
    const picker = vscode.window.createQuickPick<PagePick>();
    picker.title = "Search guides";
    picker.placeholder = "What do you want to do?";
    picker.items = every;
    picker.onDidChangeValue((text) => {
      // The words can be in the text of a page, so VS Code must not filter the results again.
      picker.items = text.trim() === "" ? every : searchGuides(pages, text).map(({ page, line }) => ({ label: page.title, description: `${page.guide} / ${page.section}`, detail: line, ref: page.ref, alwaysShow: true }));
    });
    picker.onDidAccept(() => {
      const [pick] = picker.selectedItems;
      picker.hide();
      if (pick !== undefined) void vscode.commands.executeCommand(OPEN_GUIDE_PAGE, pick.ref);
    });
    picker.onDidHide(() => picker.dispose());
    picker.show();
  } catch (error) {
    log(output, "Could not search the guides", error);
    void showErrorMessage("Could not search the guides. See Output > Oracle CPQ BML Workbench.");
  }
}
