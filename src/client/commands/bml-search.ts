// "BML Search" in the Global BML Workspace: a page with a field for the text and the results below it, which are also rows
// in the Explorer. The results hold customer code, so they stay in memory: never in a file, a log or an AI tool.

import { randomBytes } from "node:crypto";
import * as vscode from "vscode";
import { breather } from "../../shared/breathe.ts";
import { searchResults, withPlaceTitle } from "../../shared/bml-search.ts";
import type { BmlSearch, BmlSearchQuery, BmlSearchResult, LocalVersion } from "../../shared/bml-search.ts";
import { callToActionPrompt, readCallToAction } from "../../shared/call-to-action.ts";
import type { CallMode } from "../../shared/call-to-action.ts";
import { changeScript, conditionsOf } from "../../shared/change-request.ts";
import type { ChangeRequest } from "../../shared/change-request.ts";
import { counted } from "../../shared/counted.ts";
import { formatTimestamp } from "../../shared/script-status.ts";
import { librarySummaryMode } from "../../shared/library-directory.ts";
import { applySelection, cleanName, isSameDraft, parsePairs, parseQuery, selectionOf, usableFilters } from "../../shared/saved-searches.ts";
import type { SavedSearch, SavedSelection, SearchDraft } from "../../shared/saved-searches.ts";
import { environmentLabel, placeFor, placeLabel, placeTitle } from "../../shared/environment-tags.ts";
import { environmentKey } from "../../shared/environments.ts";
import type { EnvironmentPlace } from "../../shared/environments.ts";
import { countLines } from "../../shared/script-size.ts";
import { categoryText, chosenRows, newView, NO_FILTERS, parseFilters, rowsOf, SHOWN_LIMIT, SORT_COLUMNS, withAll, withPreview, withSort, withTick } from "../../shared/search-table.ts";
import type { ResultRow, TableView } from "../../shared/search-table.ts";
import { mergeAnswers, problemWith, requestsFor, searchTitle, termsFrom } from "../../shared/search-request.ts";
import { isNameMatch, matcherOf } from "../../shared/search-terms.ts";
import { isExcludedScript } from "../../shared/server-scripts.ts";
import { selectedProcessesOf } from "../../shared/selected-processes.ts";
import { onPage } from "../action-scope.ts";
import { authorName } from "../author.ts";
import { searchScripts } from "../cpq-api.ts";
import { showErrorMessage, showWarningMessage } from "../dialogs.ts";
import type { EnvironmentService } from "../environment-service.ts";
import { log } from "../files.ts";
import { chooseModel, completeWithModel, explainNoModel } from "../lm-models.ts";
import { withElapsed } from "../progress.ts";
import { SavedSearches } from "../saved-searches-store.ts";
import { productNamesOf } from "../config-attributes.ts";
import { ResultVersions } from "../result-versions.ts";
import { compareSearchResult, editSearchResult, openSearchResult } from "../script-details.ts";
import { blocksHtml, bmlSearchHtml, dirtyText, savedParts, suggestionHtml, tableHtml } from "../webviews/bml-search-html.ts";
import type { BmlSearchHtmlInput, SavedPartInput } from "../webviews/bml-search-html.ts";
import { saveChangeRequest, sayWhereSaved } from "./change-request.ts";
import { resolvePassword, resolveSelectedEnvironment } from "../choose-environment.ts";
import { environmentArgument, processNames } from "./get-all-code.ts";
import { askSearchName, exportSavedSearch, importSavedSearch } from "./saved-searches.ts";
import { PAGE_OPTIONS } from "../webviews/options.ts";

/** The page can send anything, so each value is checked where it is used. */
type PageMessage = Readonly<Record<string, unknown>>;

/** Per environment, whether the last search also looked on this computer. Never the text. */
const ALSO_LOCAL_KEY = "argano.bml.searchAlsoLocal";
const CALL_SETTING = "ai.callToAction";
const CALL_MODEL_KEY = "argano.bml.callToActionModel";
/** Older results are searched again before they go in a document, when the user wants that. */
const FRESH_MS = 15 * 60 * 1000;

const callMode = (): ReturnType<typeof librarySummaryMode> => librarySummaryMode(vscode.workspace.getConfiguration("argano.bml").inspect<string>(CALL_SETTING)?.globalValue);

interface OpenPage {
  panel: vscode.WebviewPanel;
  /** Draws the page again when other commerce processes are selected now. */
  redraw: () => void;
  /** Runs a saved search, after a question when the page has changes that are not saved. */
  openSaved: (id: string) => Promise<void>;
}

/** All results, also the hidden ones, because another process can be selected later. */
interface LastSearch {
  url: string;
  query: BmlSearchQuery;
  all: BmlSearchResult[];
  processes: ReadonlyMap<string, string>;
  /** When CPQ gave the results. */
  at: number;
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

  private readonly saved: SavedSearches;

  constructor(service: EnvironmentService, output: vscode.OutputChannel, state?: SearchState, saved = new SavedSearches({ get: () => undefined, update: async () => undefined } as SearchState)) {
    this.state = state;
    this.saved = saved;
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

  /** For the Explorer. */
  savedOf(customer: string): SavedSearch[] {
    return this.saved.of(customer);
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

  /** Opens a saved search on the page of the environment, and runs it. */
  async runSaved(customer: string, environment: string, id: string): Promise<void> {
    if (await this.run({ customerName: customer, environmentName: environment })) await this.pages.get(environmentKey(customer, environment))?.openSaved(id);
  }

  /** Opens the page with the last search, or an empty one. */
  async run(source: unknown): Promise<boolean> {
    const selected = await resolveSelectedEnvironment(this.service, this.output, environmentArgument(source));
    if (selected === null) return false;
    const { customer, environment } = selected;
    const key = environmentKey(customer, environment.name);
    const page = this.pages.get(key) ?? this.create(key, placeFor(customer, environment));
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
      { location: vscode.ProgressLocation.Notification, title: `Searching the BML of ${environmentLabel(place.customer, environment)}...`, cancellable: true },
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
    this.searches.set(environmentKey(place.customer, place.environment), { url: environment.url, query, all, processes, at: Date.now() });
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
    return this.service.folderOrNew(customer, environment);
  }

  private create(key: string, place: EnvironmentPlace): OpenPage {
    const panel = vscode.window.createWebviewPanel("argano.bml.search", `BML Search: ${placeTitle(place)}`, vscode.ViewColumn.Active, { ...PAGE_OPTIONS, enableFindWidget: true, retainContextWhenHidden: true });
    const last = (): BmlSearch | undefined => this.of(place.customer, place.environment);
    const { query: lastQuery } = this.searches.get(key) ?? { query: undefined };
    const emptyDraft = (): SearchDraft => ({ name: "", description: "", callToAction: "", query: { all: [], any: [], none: [], newestFirst: false, alsoLocal: this.alsoLocal(key) }, filters: NO_FILTERS, sort: null, pairs: [], selection: null });
    const queryOf = (message: PageMessage): BmlSearchQuery => ({ ...termsFrom(message), newestFirst: message.newestFirst === true, alsoLocal: message.alsoLocal === true });
    let draft: SearchDraft = last() === undefined || lastQuery === undefined ? emptyDraft() : { ...emptyDraft(), query: lastQuery };
    let openId: string | null = null;
    /** The open saved search as this page last read or wrote it. The page of another environment can have changed it since. */
    let base: SavedSearch | undefined;
    /** Goes up when the page shows another saved search, so that a late answer is not used for it. */
    let turn = 0;
    let remember = false;
    let unused: SavedPartInput["unused"] = [];
    let suggestion: string | null = null;
    let isAsking = false;
    let rows: ResultRow[] = [];
    let view = newView(rows);
    let running: AbortController | null = null;
    let hiddenNow = 0;
    const versionOf = (result: BmlSearchResult): LocalVersion | null => this.versionOf(place.customer, place.environment, result);
    const isOpen = (): boolean => this.pages.get(key)?.panel === panel;
    /** Of the rows on the page. The ticks belong to these, also when the settings hide other processes now. */
    let shownPaths: string[] = [];
    const paths = (): string[] => shownPaths;
    const stored = (): SavedSearch | undefined => (openId === null ? undefined : this.saved.find(place.customer, openId));
    /** What Save writes: the page as it is now. */
    const current = (): SearchDraft => ({ ...draft, selection: !remember ? null : rows.length === 0 ? (draft.selection ?? { known: [], off: [] }) : selectionOf(paths(), view.selected, draft.selection) });
    const isDirty = (): boolean => {
      if (base === undefined) return draft.name !== "" || draft.description.trim() !== "" || draft.callToAction.trim() !== "" || draft.pairs.length > 0;
      return !isSameDraft(base, current());
    };
    const savedPart = (): SavedPartInput => ({ searches: this.saved.of(place.customer), openId, draft, remember, isDirty: isDirty(), hasAi: callMode() !== "never", unused });
    const showSaved = async (): Promise<void> => void (await panel.webview.postMessage({ type: "saved", openId, parts: savedParts(savedPart()) }));
    const showDirty = async (): Promise<void> => void (await panel.webview.postMessage({ type: "dirty", text: dirtyText({ openId, isDirty: isDirty() }) }));
    // The rows and ticks belong to one list of results, so they start again whenever that list can be another one.
    // A saved search brings its own filters, order and ticks; `keep` has the ticks of the results before.
    const show = (state: BmlSearchHtmlInput["state"], keep: SavedSelection | null = null): void => {
      const search = last();
      hiddenNow = search?.hidden ?? 0;
      // During a search and after a failed one the page shows no results, so nothing is ticked or put in a document.
      const results = state.kind === "ready" ? (search?.results ?? []) : [];
      rows = rowsOf(results, versionOf);
      shownPaths = results.map(({ location }) => location);
      view = newView(rows);
      unused = [];
      if (state.kind === "ready" && rows.length > 0 && (openId !== null || keep !== null)) {
        const usable = usableFilters(draft.filters, rows);
        const saved = openId !== null && remember ? draft.selection : null;
        const ticks = keep ?? saved;
        unused = usable.unused;
        view = { ...view, filters: usable.filters, sort: draft.sort, ...(ticks === null ? {} : { selected: applySelection(ticks, paths()).selected }), ...(saved === null ? {} : { fresh: applySelection(saved, paths()).fresh }) };
      }
      if (state.kind !== "searching") suggestion = null;
      const now = this.service.placeNow(place);
      panel.title = `BML Search: ${placeTitle(now)}`;
      panel.webview.html = bmlSearchHtml({ query: draft.query, search: search ?? null, state, place: now, versionOf, rows, view, saved: savedPart(), nonce: randomBytes(16).toString("hex"), cspSource: panel.webview.cspSource });
    };
    const changeView = async (next: TableView): Promise<void> => {
      view = next;
      const search = last();
      await panel.webview.postMessage({ type: "table", html: search === undefined ? "" : tableHtml(search, rows, view, versionOf) });
      await showDirty();
    };
    const start = async (next: BmlSearchQuery, keep: SavedSelection | null = null): Promise<boolean> => {
      if (running !== null) return false;
      const controller = new AbortController();
      running = controller;
      if (openId === null && keep === null) draft = { ...draft, filters: NO_FILTERS, sort: null };
      else if (remember && rows.length > 0 && draft.selection !== null) draft = { ...draft, selection: { ...draft.selection, off: current().selection?.off ?? [] } };
      draft = { ...draft, query: next };
      show({ kind: "searching" });
      let state: BmlSearchHtmlInput["state"] = { kind: "ready" };
      let isDone = false;
      try {
        isDone = (await this.search(place, next, controller)) !== null;
        if (isDone) this.changed.fire();
      } catch (error) {
        if (!controller.signal.aborted) {
          // The text of the search is not logged: it can be customer code.
          log(this.output, `BML Search in ${placeLabel(place)} failed`, error);
          state = { kind: "failed", message: error instanceof Error ? error.message : String(error) };
        }
      }
      running = null;
      if (isOpen()) show(state, keep);
      return isDone;
    };
    const redraw = (): void => {
      // Only then, because drawing it again takes the keyboard out of its field.
      if (running === null && (last()?.hidden ?? 0) !== hiddenNow) show({ kind: "ready" }, rows.length === 0 ? null : selectionOf(paths(), view.selected));
    };
    /** False when it was not saved. */
    const save = async (asNew: boolean): Promise<boolean> => {
      const problem = problemWith(draft.query);
      if (problem !== null) {
        void showWarningMessage(problem);
        return false;
      }
      const id = asNew ? undefined : (openId ?? undefined);
      const other = draft.name === "" ? undefined : this.saved.named(place.customer, draft.name);
      const isTaken = other !== undefined && other.id !== id;
      const name = asNew || draft.name === "" || isTaken ? await askSearchName(this.saved, place.customer, asNew ? "Save As" : isTaken ? "Another saved search has this name" : "Save Search", draft.name, id) : draft.name;
      if (name === undefined) return false;
      const now = id === undefined ? undefined : stored();
      if (now !== undefined && base !== undefined && !isSameDraft(now, base)) {
        const answer = await showWarningMessage(`"${now.name}" was changed somewhere else since you opened it, such as on the page of another environment. Replace those changes?`, { modal: true, detail: "To keep both, cancel and use Save As." }, "Replace");
        if (answer !== "Replace") return false;
      }
      const saved = await this.saved.save(place.customer, { ...current(), name }, id);
      openId = saved.id;
      draft = base = saved;
      view = { ...view, fresh: undefined };
      await showSaved();
      return true;
    };
    /** Whether the page may show something else now. */
    const mayLeave = async (): Promise<boolean> => {
      if (!isDirty()) return true;
      const answer = await showWarningMessage(openId === null ? "Save this search first?" : `Save the changes to "${stored()?.name ?? draft.name}"?`, { modal: true, detail: "Without saving, the name, the texts and the call to action on the page are lost." }, "Save", "Don't Save");
      return answer === "Save" ? save(false) : answer === "Don't Save";
    };
    const openSaved = async (id: string): Promise<void> => {
      const isSame = id !== "" && id === openId && !isDirty();
      if (running !== null || (!isSame && !(await mayLeave()))) return showSaved();
      const search = this.saved.find(place.customer, id);
      turn += 1;
      openId = search?.id ?? null;
      base = search;
      remember = search !== undefined && search.selection !== null;
      rows = [];
      // The results of the search before must not look like those of this one, also when it is cancelled.
      this.searches.delete(key);
      this.changed.fire();
      if (search === undefined) {
        draft = emptyDraft();
        return show({ kind: "ready" });
      }
      draft = search;
      await start(search.query);
    };
    const ask = async (mode: CallMode): Promise<void> => {
      if (isAsking) return;
      if (mode === "improve" && draft.callToAction.trim() === "") return void vscode.window.showInformationMessage("Write a call to action first, or use Generate with AI.");
      const say = (state: Parameters<typeof suggestionHtml>[0]): Thenable<boolean> => panel.webview.postMessage({ type: "suggestion", html: suggestionHtml(state), isBusy: state.kind === "busy" });
      isAsking = true;
      const asked = turn;
      try {
        const choice = await chooseModel({
          mode: callMode(),
          subject: "AI call to action",
          fallback: "the text stays as it is",
          consentTitle: "Send what you typed for this search to an AI model, with the number and types of the results? No code or script names from the results are sent.",
          settingName: CALL_SETTING,
          reads: "these texts",
          declineLabel: "Do not use AI",
          declineDetail: "The call to action stays as it is",
          lastModelKey: CALL_MODEL_KEY,
          state: this.state as vscode.Memento | undefined,
          output: this.output,
        });
        if (choice.model === null) return await explainNoModel(choice.reason, CALL_SETTING);
        // The question can stay open while the user opens another search.
        if (asked !== turn) return;
        const { model } = choice;
        await say({ kind: "busy" });
        const reply = await withElapsed({ location: vscode.ProgressLocation.Notification, title: "Writing a call to action...", cancellable: true }, (_progress, token) => completeWithModel(model, callToActionPrompt(mode, draft, chosenRows(rows, view).map(categoryText)), token));
        if (asked !== turn) return;
        suggestion = readCallToAction(reply);
        if (suggestion === null) throw new Error("the model gave no text");
        await say({ kind: "ready", text: suggestion });
      } catch (error) {
        if (asked !== turn) return;
        suggestion = null;
        await say({ kind: "none" });
        if (error instanceof vscode.CancellationError) return;
        log(this.output, "The AI call to action failed", error);
        void showWarningMessage(`The AI model gave no suggestion: ${error instanceof Error ? error.message : String(error)}`);
      } finally {
        isAsking = false;
      }
    };
    const requestOf = (search: BmlSearch, chosen: readonly ResultRow[], at: number): ChangeRequest => ({
      title: draft.name === "" ? "BML change request" : draft.name,
      customer: place.customer,
      environment: this.service.titleOf(place.customer, place.environment),
      author: authorName(),
      createdAt: formatTimestamp(new Date().toISOString()),
      searchedAt: formatTimestamp(new Date(at).toISOString()),
      description: draft.description,
      callToAction: draft.callToAction,
      pairs: draft.pairs,
      conditions: conditionsOf(search, view.filters),
      scripts: chosen.map((row) => changeScript(row, search.results[row.index], search, draft.pairs)),
    });
    const createDocument = async (): Promise<void> => {
      const at = this.searches.get(key)?.at ?? 0;
      if (running !== null || last() === undefined) return;
      if (Date.now() - at > FRESH_MS) {
        const answer = await showWarningMessage("These results are more than 15 minutes old. Search again first?", { modal: true, detail: `CPQ was searched at ${formatTimestamp(new Date(at).toISOString())}. Your selection stays.` }, "Search Again", "Use These Results");
        if (answer === undefined) return;
        if (answer === "Search Again") {
          draft = { ...draft, filters: view.filters, sort: view.sort };
          if (!(await start(problemWith(draft.query) === null ? draft.query : (this.searches.get(key)?.query ?? draft.query), selectionOf(paths(), view.selected)))) return;
        }
      }
      const search = last();
      const chosen = chosenRows(rows, view);
      if (search === undefined || chosen.length === 0) return void vscode.window.showInformationMessage("Select at least one script in the table.");
      if (chosen.length > SHOWN_LIMIT) return void showWarningMessage(`A document can have ${SHOWN_LIMIT} scripts, and ${chosen.length} are selected. Select fewer, or use a filter.`);
      try {
        const files = await saveChangeRequest(requestOf(search, chosen, this.searches.get(key)?.at ?? at));
        if (files !== null) void sayWhereSaved(files);
      } catch (error) {
        log(this.output, "The document could not be saved", error);
        void showErrorMessage(`The document could not be saved: ${error instanceof Error ? error.message : String(error)}`);
      }
    };
    const actions: Readonly<Record<string, () => Promise<unknown>>> = {
      save: () => save(false),
      saveAs: () => save(true),
      export: async () => {
        if (isDirty() && !(await mayLeave())) return;
        const search = stored();
        if (search !== undefined) await exportSavedSearch(search);
      },
      import: async () => {
        const search = await importSavedSearch(this.saved, place.customer);
        if (search !== null) await openSaved(search.id);
      },
      forgetFilters: async () => {
        draft = { ...draft, filters: view.filters };
        unused = [];
        await showSaved();
      },
      improve: () => ask("improve"),
      generate: () => ask("generate"),
      useSuggestion: async () => {
        if (suggestion === null) return;
        draft = { ...draft, callToAction: suggestion };
        suggestion = null;
        await panel.webview.postMessage({ type: "callToAction", text: draft.callToAction });
        await panel.webview.postMessage({ type: "suggestion", html: "", isBusy: false });
        await showDirty();
      },
      dropSuggestion: async () => {
        suggestion = null;
        await panel.webview.postMessage({ type: "suggestion", html: "", isBusy: false });
      },
      createDocument,
    };
    const page: OpenPage = { panel, redraw, openSaved };
    this.pages.set(key, page);
    const changes = this.saved.onDidChange(() => {
      const now = stored();
      if (now === undefined) {
        openId = null;
        base = undefined;
      } else if (base !== undefined) {
        const isClean = !isDirty();
        // Renamed in the Explorer. A name that the user is typing here stays.
        if (draft.name === base.name) draft = { ...draft, name: now.name };
        base = { ...base, name: now.name };
        if (isClean && running === null && !isSameDraft(base, now)) {
          // Saved on the page of another environment, and nothing is lost here.
          const isSameQuery = JSON.stringify(parseQuery(draft.query)) === JSON.stringify(parseQuery(now.query));
          const ticks = now.selection === null && rows.length > 0 ? selectionOf(paths(), view.selected) : null;
          draft = base = now;
          remember = now.selection !== null;
          if (isSameQuery) return show({ kind: "ready" }, ticks);
          // The results on the page are those of the old keywords.
          turn += 1;
          this.searches.delete(key);
          this.changed.fire();
          return show({ kind: "ready" });
        }
      }
      void showSaved();
    });
    panel.onDidDispose(() => {
      this.pages.delete(key);
      changes.dispose();
      running?.abort();
    });
    panel.webview.onDidReceiveMessage(onPage("bmlSearch", async (message: PageMessage) => {
      const text = (value: unknown): string => (typeof value === "string" ? value : "");
      if (message.type === "draft") {
        draft = { ...draft, name: cleanName(message.name), description: text(message.description), callToAction: text(message.callToAction), pairs: parsePairs(message.pairs), query: queryOf(message) };
        remember = message.remember === true;
        return showDirty();
      }
      if (message.type === "openSaved") return openSaved(text(message.id));
      if (typeof message.type === "string" && Object.hasOwn(actions, message.type)) return void (await actions[message.type]());
      if (message.type === "search") {
        const next = queryOf(message);
        const problem = problemWith(next);
        if (problem !== null) return void showWarningMessage(problem);
        await this.keepAlsoLocal(key, next.alsoLocal === true);
        return void (await start(next));
      }
      if (message.type === "filter") {
        const filters = parseFilters(message.filters);
        // A filter that is not used here stays in the saved search, unless the user chooses another value.
        unused = unused.filter(({ filter }) => filters[filter] === "");
        draft = { ...draft, filters: { ...filters, ...Object.fromEntries(unused.map(({ filter, value }) => [filter, value])) } };
        return changeView({ ...view, filters });
      }
      if (message.type === "tickAll") return changeView(withAll(rows, view, message.isOn === true));
      if (message.type === "sort") {
        const column = SORT_COLUMNS.find((name) => name === message.column);
        if (column === undefined) return;
        const next = withSort(view, column);
        draft = { ...draft, sort: next.sort };
        return changeView(next);
      }
      if (message.type === "show") {
        const search = last();
        return void (search !== undefined && (await panel.webview.postMessage({ type: "results", html: blocksHtml(search, rows, view, versionOf) })));
      }
      if (typeof message.index !== "number") return;
      if (message.type === "tick") {
        // The page has changed its own tick already.
        view = withTick(view, message.index, message.isOn === true);
        return showDirty();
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
    }));
    show({ kind: "ready" });
    return page;
  }

  private async edit(root: string, result: BmlSearchResult): Promise<void> {
    try {
      await editSearchResult(root, result, this.output);
    } catch (error) {
      log(this.output, "A search result could not be copied to the Open Workspace", error);
      void showErrorMessage(`The copy could not be made: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  dispose(): void {
    this.changed.dispose();
    this.settings.dispose();
    for (const { panel } of [...this.pages.values()]) panel.dispose();
  }
}
