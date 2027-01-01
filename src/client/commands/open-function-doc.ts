// "Inbuilt Functions" pages: one read-only tab, reused for the top page, a folder and a function.

import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as vscode from "vscode";
import type { RawCatalog } from "../../shared/catalog.ts";
import { OPEN_FUNCTION_DOC_COMMAND } from "../../shared/features/hover-commands.ts";
import { functionGroups } from "../../shared/function-library.ts";
import type { FunctionGroup, FunctionPageRef } from "../../shared/function-library.ts";
import { showErrorMessage } from "../dialogs.ts";
import { log } from "../files.ts";
import { registerCommand } from "../register-command.ts";
import { functionDocsHtml } from "../webviews/function-docs-html.ts";
import { PAGE_OPTIONS } from "../webviews/options.ts";

interface LoadedCatalog {
  groups: FunctionGroup[];
  attribution: string;
}

let loaded: LoadedCatalog | null = null;

function loadCatalog(resources: string): LoadedCatalog {
  if (loaded === null) {
    const catalog = JSON.parse(readFileSync(join(resources, "catalog.json"), "utf8")) as RawCatalog;
    loaded = { groups: functionGroups(catalog.functions), attribution: catalog.attribution };
  }
  return loaded;
}

/** The function folders of the bundled catalog; empty when it cannot be read. */
export function bundledFunctionGroups(resources: string, output: vscode.OutputChannel): FunctionGroup[] {
  try {
    return loadCatalog(resources).groups;
  } catch (error) {
    log(output, "Could not load the built-in functions", error);
    return [];
  }
}

/** Page requests also come from links in a hover and in the page itself, so check them. */
function toPageRef(value: unknown): FunctionPageRef {
  if (typeof value !== "object" || value === null) return {};
  const { folder, fn } = value as Record<string, unknown>;
  return { ...(typeof folder === "string" ? { folder } : {}), ...(typeof fn === "string" ? { fn } : {}) };
}

export function registerFunctionDocs(context: vscode.ExtensionContext, resources: string, output: vscode.OutputChannel): void {
  let panel: vscode.WebviewPanel | undefined;

  const createPanel = (): vscode.WebviewPanel => {
    const created = vscode.window.createWebviewPanel("argano.bml.functionDocs", "Inbuilt Functions", vscode.ViewColumn.Active, PAGE_OPTIONS);
    created.onDidDispose(() => {
      panel = undefined;
    });
    created.webview.onDidReceiveMessage((message: { type?: string; page?: unknown }) => {
      if (message.type === "open") show(toPageRef(message.page));
    });
    return created;
  };

  const show = (page: FunctionPageRef): void => {
    try {
      const { groups, attribution } = loadCatalog(resources);
      panel ??= createPanel();
      const { title, html } = functionDocsHtml({ groups, attribution, page, nonce: randomBytes(16).toString("hex"), cspSource: panel.webview.cspSource });
      panel.title = title;
      panel.webview.html = html;
      panel.reveal(undefined, false);
    } catch (error) {
      log(output, "Could not open the function documentation", error);
      void showErrorMessage("Could not open the function documentation.");
    }
  };

  context.subscriptions.push(
    registerCommand(OPEN_FUNCTION_DOC_COMMAND, (page?: unknown) => show(toPageRef(page))),
    { dispose: () => panel?.dispose() },
  );
}
