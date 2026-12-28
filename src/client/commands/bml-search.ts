// "BML Search" in the Global BML Workspace: a page with a field for the text and the results below it, which are also rows
// in the Explorer. The results hold customer code, so they stay in memory: never in a file, a log or an AI tool.

import { randomBytes } from "node:crypto";
import * as vscode from "vscode";
import { breather } from "../../shared/breathe.ts";
import { searchResults, withPlaceTitle } from "../../shared/bml-search.ts";
import type { BmlSearch, BmlSearchQuery, BmlSearchResult, LocalVersion } from "../../shared/bml-search.ts";
import { counted } from "../../shared/counted.ts";
import { environmentKey } from "../../shared/environments.ts";
import type { EnvironmentPlace } from "../../shared/environments.ts";
import { countLines } from "../../shared/script-size.ts";
import { newView, parseFilters, rowsOf, SORT_COLUMNS, withAll, withPreview, withSort, withTick } from "../../shared/search-table.ts";
import type { ResultRow, TableView } from "../../shared/search-table.ts";
import { mergeAnswers, problemWith, requestsFor, searchTitle, termsFrom } from "../../shared/search-request.ts";
import { isNameMatch, matcherOf } from "../../shared/search-terms.ts";
import { isExcludedScript } from "../../shared/server-scripts.ts";
import { selectedProcessesOf } from "../../shared/selected-processes.ts";
import { searchScripts } from "../cpq-api.ts";
import type { EnvironmentService } from "../environment-service.ts";
import { log } from "../files.ts";
import { withElapsed } from "../progress.ts";
import { productNamesOf } from "../config-attributes.ts";
import { ResultVersions } from "../result-versions.ts";
import { compareSearchResult, editSearchResult, openSearchResult } from "../script-details.ts";
import { blocksHtml, bmlSearchHtml, tableHtml } from "../webviews/bml-search-html.ts";
import type { BmlSearchHtmlInput } from "../webviews/bml-search-html.ts";
import { resolvePassword, resolveSelectedEnvironment } from "./download.ts";
import { environmentArgument, processNames, rootFor } from "./get-all-code.ts";
import { PAGE_OPTIONS } from "../webviews/options.ts";

/** The page can send anything, so each value is checked where it is used. */
type PageMessage = Readonly<Record<string, unknown>>;

/** Per environment, whether the last search also looked on this computer. Never the text. */
const ALSO_LOCAL_KEY = "argano.bml.searchAlsoLocal";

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

type SearchState = Pick<vscode.Memento, "get" | "update">;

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
  private readonly state: SearchState | undefined;
  /** By environment folder. Kept until a file changes, because the Explorer asks for every result each time it paints. */
  private readonly versions = new Map<string, { reader: ResultVersions; found: Map<BmlSearchResult, LocalVersion | null> }>();

  constructor(service: EnvironmentService, output: vscode.OutputChannel, state?: SearchState) {
    this.state = state;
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
    return { ...last.query, text: searchTitle(last.query), results, hidden: last.all.length - results.length };
  }

  /** The version of a result on this computer, or null. */
  versionOf(customer: string, environment: string, result: BmlSearchResult): LocalVersion | null {
    const root = this.rootOf(customer, environment);
    if (root === null) return null;
    const known = this.versions.get(root) ?? { reader: new ResultVersions(root), found: new Map<BmlSearchResult, LocalVersion | null>() };
    this.versions.set(root, known);
    const version = known.found.get(result);
    if (version !== undefined) return version;
    const found = known.reader.localOf(result);
    known.found.set(result, found);
    return found;
  }

  /** After a change of files on this computer. */
  forgetVersions(): void {
    this.versions.clear();
  }

  private alsoLocal(key: string): boolean {
    return this.state?.get<Record<string, boolean>>(ALSO_LOCAL_KEY)?.[key] === true;
  }

  private async keepAlsoLocal(key: string, alsoLocal: boolean): Promise<void> {
    if (alsoLocal === this.alsoLocal(key)) return;
    await this.state?.update(ALSO_LOCAL_KEY, { ...this.state.get<Record<string, boolean>>(ALSO_LOCAL_KEY), [key]: alsoLocal });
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
    const requests = requestsFor(query);
    const items = await withElapsed(
      { location: vscode.ProgressLocation.Notification, title: `Searching the BML of ${place.customer} / ${place.environment}...`, cancellable: true },
      async (progress, token) => {
        token.onCancellationRequested(() => controller.abort());
        const answers: unknown[][] = [];
        for (const [at, text] of requests.entries()) {
          const which = requests.length === 1 ? "" : `Keyword ${at + 1} of ${requests.length}: `;
          answers.push(await searchScripts(environment, password, { text, newestFirst: query.newestFirst, ignoreCase: true }, controller.signal, (count) => progress.report({ message: `${which}${counted(count, "script")}` })));
        }
        return mergeAnswers(answers, query.newestFirst);
      },
    );
    const selected = selectedProcessesOf(environment);
    const root = this.rootOf(place.customer, place.environment);
    const saved = this.service.processNames(place.customer, place.environment);
    // Without All Code the names of the processes are not on disk yet.
    const processes = selected === null || saved.size > 0 ? saved : await processNames(environment, password, controller.signal, this.output);
    controller.signal.throwIfAborted();
    this.forgetVersions();
    const matcher = matcherOf(query);
    const pause = breather();
    const onServer: BmlSearchResult[] = [];
    for (const result of searchResults(items)) {
      await pause();
      if (isNameMatch(result.name, query.names) && matcher.isMatch(result.code, true)) onServer.push(result);
    }
    const onlyLocal = query.alsoLocal === true && root !== null ? await new ResultVersions(root).searchLocal((code, name) => isNameMatch(name, query.names) && matcher.isMatch(code, false), onServer, selected, controller.signal) : [];
    controller.signal.throwIfAborted();
    const products = root === null ? new Map<string, string>() : productNamesOf(root);
    const all: BmlSearchResult[] = [];
    for (const result of [...onServer, ...onlyLocal]) {
      await pause();
      all.push({ ...withPlaceTitle(result, processes, products), counts: matcher.counts(result.code), size: countLines(result.code) });
    }
    this.searches.set(environmentKey(place.customer, place.environment), { url: environment.url, query, all, processes });
    return this.of(place.customer, place.environment) ?? null;
  }

  /** A result with the folder of its environment, or null when it is gone. */
  scriptOf(customer: string, environment: string, index: number): { root: string; result: BmlSearchResult } | null {
    const result = this.of(customer, environment)?.results[index];
    const root = this.rootOf(customer, environment);
    return result === undefined || root === null ? null : { root, result };
  }

  /** Opens the server's version of a result as a read-only script, or the one on this computer, with its details beside it. */
  async openResult(customer: string, environment: string, index: number, side: "server" | "local" = "server"): Promise<void> {
    const found = this.scriptOf(customer, environment, index);
    if (found === null) return;
    const { root, result } = found;
    const local = side === "local" || result.onlyLocal !== undefined ? this.versionOf(customer, environment, result) : null;
    if (local !== null) await vscode.commands.executeCommand("argano.bml.openInExplorer", vscode.Uri.file(local.path));
    else if (result.onlyLocal === undefined) await openSearchResult(root, result);
  }

  private rootOf(customer: string, environment: string): string | null {
    const workspace = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
    return workspace === undefined ? null : rootFor(this.service, workspace, customer, environment);
  }

  private create(key: string, place: EnvironmentPlace): OpenPage {
    const panel = vscode.window.createWebviewPanel("argano.bml.search", `BML Search: ${place.environment}`, vscode.ViewColumn.Active, { ...PAGE_OPTIONS, enableFindWidget: true, retainContextWhenHidden: true });
    const last = (): BmlSearch | undefined => this.of(place.customer, place.environment);
    let query: BmlSearchQuery = last() ?? { all: [], any: [], none: [], newestFirst: false, alsoLocal: this.alsoLocal(key) };
    let rows: ResultRow[] = [];
    let view = newView(rows);
    let running: AbortController | null = null;
    let hiddenNow = 0;
    const versionOf = (result: BmlSearchResult): LocalVersion | null => this.versionOf(place.customer, place.environment, result);
    // The rows and ticks belong to one list of results, so they start again whenever that list can be another one.
    const show = (state: BmlSearchHtmlInput["state"]): void => {
      const search = last();
      hiddenNow = search?.hidden ?? 0;
      rows = rowsOf(search?.results ?? [], versionOf);
      view = newView(rows);
      panel.webview.html = bmlSearchHtml({ query, search: search ?? null, state, place, versionOf, rows, view, nonce: randomBytes(16).toString("hex"), cspSource: panel.webview.cspSource });
    };
    const changeView = async (next: TableView): Promise<void> => {
      view = next;
      const search = last();
      await panel.webview.postMessage({ type: "table", html: search === undefined ? "" : tableHtml(search, rows, view, versionOf) });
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
      if (message.type === "search") {
        const alsoLocal = message.alsoLocal === true;
        const next: BmlSearchQuery = { ...termsFrom(message), newestFirst: message.newestFirst === true, alsoLocal };
        const problem = problemWith(next);
        if (problem !== null) return void vscode.window.showWarningMessage(problem);
        await this.keepAlsoLocal(key, alsoLocal);
        return void (await start(next));
      }
      if (message.type === "filter") return changeView({ ...view, filters: parseFilters(message.filters) });
      if (message.type === "tickAll") return changeView(withAll(rows, view, message.isOn === true));
      if (message.type === "sort") {
        const column = SORT_COLUMNS.find((name) => name === message.column);
        return column === undefined ? undefined : changeView(withSort(view, column));
      }
      if (message.type === "show") {
        const search = last();
        return void (search !== undefined && (await panel.webview.postMessage({ type: "results", html: blocksHtml(search, rows, view, versionOf) })));
      }
      if (typeof message.index !== "number") return;
      if (message.type === "tick") {
        // The page has changed its own tick already.
        view = withTick(view, message.index, message.isOn === true);
        return;
      }
      if (message.type === "preview") return changeView(withPreview(view, message.index));
      const result = last()?.results[message.index];
      if (result === undefined) return;
      const root = this.rootOf(place.customer, place.environment);
      if (message.type === "openServer" || message.type === "openLocal") return void (await this.openResult(place.customer, place.environment, message.index, message.type === "openLocal" ? "local" : "server"));
      if (message.type === "compare") {
        const local = this.versionOf(place.customer, place.environment, result);
        return void (root !== null && local !== null && (await compareSearchResult(root, result, local)));
      }
      if (message.type === "edit") return void (root !== null && (await this.edit(root, result)));
      if (message.type !== "copy") return;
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
