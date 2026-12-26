// "BML Search" in the Global BML Workspace: asks for a text, searches every script of the site, and shows the results as
// rows and on a page. The results hold customer code, so they stay in memory: never in a file, a log or an AI tool.

import { randomBytes } from "node:crypto";
import * as vscode from "vscode";
import { searchResults } from "../../shared/bml-search.ts";
import type { BmlSearch, BmlSearchQuery } from "../../shared/bml-search.ts";
import { counted } from "../../shared/counted.ts";
import { environmentKey } from "../../shared/environments.ts";
import type { EnvironmentPlace } from "../../shared/environments.ts";
import { searchScripts } from "../cpq-api.ts";
import type { EnvironmentService } from "../environment-service.ts";
import { log } from "../files.ts";
import { bmlSearchHtml, RESULTS_PER_PAGE } from "../webviews/bml-search-html.ts";
import { resolvePassword, resolveSelectedEnvironment } from "./download.ts";
import { environmentArgument } from "./get-all-code.ts";

interface PageMessage {
  type?: unknown;
  index?: unknown;
  page?: unknown;
}

interface OpenPage {
  panel: vscode.WebviewPanel;
  show(pageIndex: number, jumpTo?: number): void;
}

async function askQuery(previous: BmlSearch | undefined): Promise<BmlSearchQuery | null> {
  const text = await vscode.window.showInputBox({
    title: "BML Search",
    prompt: "Text to find in every BML script of the environment",
    value: previous?.text,
    ignoreFocusOut: true,
    validateInput: (value) => (value.trim() === "" ? "Enter a text to search for." : undefined),
  });
  if (text === undefined || text.trim() === "") return null;
  const order = await vscode.window.showQuickPick(
    [
      { label: "Default", description: "Oldest scripts first", newestFirst: false },
      { label: "Newest first", description: "By the date the script was added", newestFirst: true },
    ],
    { title: "BML Search", placeHolder: "Order of the results" },
  );
  return order === undefined ? null : { text, newestFirst: order.newestFirst };
}

/** The last search of each environment, until the window is reloaded. */
export class BmlSearches implements vscode.Disposable {
  private readonly searches = new Map<string, { url: string; search: BmlSearch }>();
  private readonly pages = new Map<string, OpenPage>();
  private readonly service: EnvironmentService;
  private readonly output: vscode.OutputChannel;

  constructor(service: EnvironmentService, output: vscode.OutputChannel) {
    this.service = service;
    this.output = output;
  }

  /** Nothing when the environment now has another address, because the results are of the old site. */
  of(customer: string, environment: string): BmlSearch | undefined {
    const last = this.searches.get(environmentKey(customer, environment));
    return last !== undefined && last.url === this.service.findEnvironment(customer, environment)?.environment.url ? last.search : undefined;
  }

  async run(source: unknown): Promise<boolean> {
    const selected = await resolveSelectedEnvironment(this.service, this.output, environmentArgument(source));
    if (selected === null) return false;
    const { customer, environment } = selected;
    const label = `${customer} / ${environment.name}`;
    const query = await askQuery(this.of(customer, environment.name));
    if (query === null) return false;
    const password = await resolvePassword(this.service, selected);
    if (password === null) return false;
    const controller = new AbortController();
    try {
      const items = await vscode.window.withProgress(
        { location: vscode.ProgressLocation.Notification, title: `Searching the BML of ${label}...`, cancellable: true },
        async (progress, token) => {
          token.onCancellationRequested(() => controller.abort());
          return searchScripts(environment, password, { ...query, ignoreCase: true }, controller.signal, (count) => progress.report({ message: counted(count, "script") }));
        },
      );
      controller.signal.throwIfAborted();
      const search = { ...query, results: searchResults(items) };
      this.searches.set(environmentKey(customer, environment.name), { url: environment.url, search });
      if (search.results.length === 0) void vscode.window.showInformationMessage(`No script of ${label} contains this text.`);
      this.open({ customer, environment: environment.name, type: environment.type });
      return true;
    } catch (error) {
      if (controller.signal.aborted) return false;
      // The text of the search is not logged: it can be customer code.
      log(this.output, `BML Search in ${label} failed`, error);
      void vscode.window.showErrorMessage(`BML Search failed: ${error instanceof Error ? error.message : String(error)}`);
      return false;
    }
  }

  /** Opens the page of the last search, at one result when `index` is given. */
  openResult(customer: string, environmentName: string, index: number): void {
    const found = this.service.findEnvironment(customer, environmentName);
    if (found !== null) this.open({ customer, environment: environmentName, type: found.environment.type }, index);
  }

  private open(place: EnvironmentPlace, index?: number): void {
    const key = environmentKey(place.customer, place.environment);
    const page = this.pages.get(key) ?? this.create(key, place);
    page.show(index === undefined ? 0 : Math.floor(index / RESULTS_PER_PAGE), index);
    page.panel.reveal();
  }

  private create(key: string, place: EnvironmentPlace): OpenPage {
    const panel = vscode.window.createWebviewPanel("argano.bml.search", `BML Search: ${place.environment}`, vscode.ViewColumn.Active, { enableScripts: true });
    const show = (pageIndex: number, jumpTo?: number): void => {
      const search = this.of(place.customer, place.environment);
      if (search === undefined) return;
      panel.webview.html = bmlSearchHtml({ search, place, pageIndex, jumpTo, nonce: randomBytes(16).toString("hex"), cspSource: panel.webview.cspSource });
    };
    const page = { panel, show };
    this.pages.set(key, page);
    panel.onDidDispose(() => this.pages.delete(key));
    panel.webview.onDidReceiveMessage(async (message: PageMessage) => {
      if (message.type === "page" && typeof message.page === "number") show(message.page);
      if (message.type !== "copy" || typeof message.index !== "number") return;
      const result = this.of(place.customer, place.environment)?.results[message.index];
      if (result === undefined) return;
      await vscode.env.clipboard.writeText(result.code);
      await panel.webview.postMessage({ type: "copied", index: message.index });
    });
    return page;
  }

  dispose(): void {
    for (const { panel } of [...this.pages.values()]) panel.dispose();
  }
}
