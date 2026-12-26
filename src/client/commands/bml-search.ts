// "BML Search" in the Global BML Workspace: a page with a field for the text and the results below it, which are also rows
// in the Explorer. The results hold customer code, so they stay in memory: never in a file, a log or an AI tool.

import { randomBytes } from "node:crypto";
import * as vscode from "vscode";
import { searchResults } from "../../shared/bml-search.ts";
import type { BmlSearch, BmlSearchQuery, BmlSearchResult } from "../../shared/bml-search.ts";
import { counted } from "../../shared/counted.ts";
import { environmentKey } from "../../shared/environments.ts";
import type { EnvironmentPlace } from "../../shared/environments.ts";
import { isExcludedScript } from "../../shared/server-scripts.ts";
import { selectedProcessesOf } from "../../shared/selected-processes.ts";
import { searchScripts } from "../cpq-api.ts";
import type { EnvironmentService } from "../environment-service.ts";
import { log } from "../files.ts";
import { editSearchResult, libraryOfResult, openSearchResult } from "../script-details.ts";
import { bmlSearchHtml } from "../webviews/bml-search-html.ts";
import type { BmlSearchHtmlInput } from "../webviews/bml-search-html.ts";
import { readAllCodeIndex } from "../workspace-target.ts";
import { resolvePassword, resolveSelectedEnvironment } from "./download.ts";
import { environmentArgument, processNames, rootFor } from "./get-all-code.ts";

interface PageMessage {
  type?: unknown;
  index?: unknown;
  page?: unknown;
  text?: unknown;
  newestFirst?: unknown;
}

interface OpenPage {
  panel: vscode.WebviewPanel;
  /** Draws the page again when other commerce processes are selected now. */
  redraw: () => void;
}

/** All results, also the hidden ones, because another process can be selected later. */
interface LastSearch {
  url: string;
  query: BmlSearchQuery;
  all: BmlSearchResult[];
  processes: ReadonlyMap<string, string>;
}

/** The last search of each environment, until the window is reloaded. */
export class BmlSearches implements vscode.Disposable {
  private readonly searches = new Map<string, LastSearch>();
  private readonly pages = new Map<string, OpenPage>();
  private readonly changed = new vscode.EventEmitter<void>();
  /** After a search, because the Explorer shows its results too. */
  readonly onDidSearch = this.changed.event;
  private readonly settings: vscode.Disposable;
  private readonly service: EnvironmentService;
  private readonly output: vscode.OutputChannel;

  constructor(service: EnvironmentService, output: vscode.OutputChannel) {
    this.service = service;
    this.output = output;
    this.settings = vscode.workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration("argano.bml.customers")) for (const page of this.pages.values()) page.redraw();
    });
  }

  /** Nothing when the environment now has another address, because the results are of the old site. */
  of(customer: string, environment: string): BmlSearch | undefined {
    const last = this.searches.get(environmentKey(customer, environment));
    const now = this.service.findEnvironment(customer, environment)?.environment;
    if (last === undefined || now === undefined || last.url !== now.url) return undefined;
    const selected = selectedProcessesOf(now);
    const results = last.all.filter(({ segments }) => !isExcludedScript(segments, last.processes, selected));
    return { ...last.query, results, hidden: last.all.length - results.length };
  }

  /** Opens the page with the last search, or an empty one. */
  async run(source: unknown): Promise<boolean> {
    const selected = await resolveSelectedEnvironment(this.service, this.output, environmentArgument(source));
    if (selected === null) return false;
    const { customer, environment } = selected;
    const key = environmentKey(customer, environment.name);
    const page = this.pages.get(key) ?? this.create(key, { customer, environment: environment.name, type: environment.type });
    page.panel.reveal();
    return true;
  }

  /** Null when the user cancelled or closed the page. */
  private async search(place: EnvironmentPlace, query: BmlSearchQuery, controller: AbortController): Promise<BmlSearch | null> {
    const found = this.service.findEnvironment(place.customer, place.environment);
    if (found === null || found === undefined) throw new Error("This environment is no longer in the settings.");
    const { environment } = found;
    const password = await resolvePassword(this.service, { customer: place.customer, environment });
    if (password === null) return null;
    const items = await vscode.window.withProgress(
      { location: vscode.ProgressLocation.Notification, title: `Searching the BML of ${place.customer} / ${place.environment}...`, cancellable: true },
      async (progress, token) => {
        token.onCancellationRequested(() => controller.abort());
        return searchScripts(environment, password, { ...query, ignoreCase: true }, controller.signal, (count) => progress.report({ message: counted(count, "script") }));
      },
    );
    const selected = selectedProcessesOf(environment);
    const root = this.rootOf(place.customer, place.environment);
    const saved = root === null ? new Map<string, string>() : readAllCodeIndex(root).processes;
    // Without All Code the names of the processes are not on disk yet.
    const processes = selected === null || saved.size > 0 ? saved : await processNames(environment, password, controller.signal, this.output);
    controller.signal.throwIfAborted();
    this.searches.set(environmentKey(place.customer, place.environment), { url: environment.url, query, all: searchResults(items), processes });
    return this.of(place.customer, place.environment) ?? null;
  }

  /** Opens one result as a read-only script, with its details beside it. */
  async openResult(customer: string, environment: string, index: number): Promise<void> {
    const result = this.of(customer, environment)?.results[index];
    const root = this.rootOf(customer, environment);
    if (result !== undefined && root !== null) await openSearchResult(root, result);
  }

  private rootOf(customer: string, environment: string): string | null {
    const workspace = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
    return workspace === undefined ? null : rootFor(this.service, workspace, customer, environment);
  }

  private create(key: string, place: EnvironmentPlace): OpenPage {
    const panel = vscode.window.createWebviewPanel("argano.bml.search", `BML Search: ${place.environment}`, vscode.ViewColumn.Active, { enableScripts: true });
    const last = (): BmlSearch | undefined => this.of(place.customer, place.environment);
    let query: BmlSearchQuery = { text: last()?.text ?? "", newestFirst: last()?.newestFirst ?? false };
    let running: AbortController | null = null;
    let hiddenNow = 0;
    const show = (state: BmlSearchHtmlInput["state"], pageIndex = 0): void => {
      const root = this.rootOf(place.customer, place.environment);
      const isDownloaded = (result: BmlSearchResult): boolean => root !== null && libraryOfResult(root, result) !== null;
      hiddenNow = last()?.hidden ?? 0;
      panel.webview.html = bmlSearchHtml({ query, search: last() ?? null, state, place, isDownloaded, pageIndex, nonce: randomBytes(16).toString("hex"), cspSource: panel.webview.cspSource });
    };
    const start = async (next: BmlSearchQuery): Promise<void> => {
      if (running !== null) return;
      const controller = new AbortController();
      running = controller;
      query = next;
      show({ kind: "searching" });
      let state: BmlSearchHtmlInput["state"] = { kind: "ready" };
      try {
        if ((await this.search(place, next, controller)) !== null) this.changed.fire();
      } catch (error) {
        if (!controller.signal.aborted) {
          // The text of the search is not logged: it can be customer code.
          log(this.output, `BML Search in ${place.customer} / ${place.environment} failed`, error);
          state = { kind: "failed", message: error instanceof Error ? error.message : String(error) };
        }
      }
      running = null;
      if (this.pages.get(key)?.panel === panel) show(state);
    };
    const redraw = (): void => {
      // Only then, because drawing it again empties a text that is not searched yet.
      if (running === null && (last()?.hidden ?? 0) !== hiddenNow) show({ kind: "ready" });
    };
    const page = { panel, redraw };
    this.pages.set(key, page);
    panel.onDidDispose(() => {
      this.pages.delete(key);
      running?.abort();
    });
    panel.webview.onDidReceiveMessage(async (message: PageMessage) => {
      if (message.type === "search" && typeof message.text === "string" && message.text.trim() !== "") return void (await start({ text: message.text, newestFirst: message.newestFirst === true }));
      if (message.type === "page" && typeof message.page === "number") show({ kind: "ready" }, message.page);
      if ((message.type !== "copy" && message.type !== "edit") || typeof message.index !== "number") return;
      const result = last()?.results[message.index];
      if (result === undefined) return;
      const root = this.rootOf(place.customer, place.environment);
      if (message.type === "edit") return void (root !== null && (await this.edit(root, result)));
      await vscode.env.clipboard.writeText(result.code);
      await panel.webview.postMessage({ type: "copied", index: message.index });
    });
    show({ kind: "ready" });
    return page;
  }

  private async edit(root: string, result: BmlSearchResult): Promise<void> {
    try {
      await editSearchResult(root, result, this.output);
    } catch (error) {
      log(this.output, "A search result could not be copied to the Open Workspace", error);
      void vscode.window.showErrorMessage(`The copy could not be made: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  dispose(): void {
    this.changed.dispose();
    this.settings.dispose();
    for (const { panel } of [...this.pages.values()]) panel.dispose();
  }
}
