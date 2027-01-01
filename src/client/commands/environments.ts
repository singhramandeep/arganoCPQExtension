// "BML: Manage Customer Environments" - the webview that edits `argano.bml.customers` and stores passwords securely.

import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { join } from "node:path";
import * as vscode from "vscode";
import { applyProcessSelection, validateProcessRows } from "../../shared/commerce-process-options.ts";
import type { ProcessDocuments } from "../../shared/commerce-process-options.ts";
import { parseSetupRecords, SETUP_RECORD_STATE_KEY, visibleSetupSteps, withoutStepRuns } from "../../shared/environment-setup.ts";
import type { AnySetupStep, EnvironmentSetupProgress, SetupRecord, SetupRecordMap, SetupStepAction, VisibleSetupStep } from "../../shared/environment-setup.ts";
import { environmentLabel, tagProblem, typeOfTag } from "../../shared/environment-tags.ts";
import { ALLOW_CHANGES_DETAIL, allowChangesQuestion } from "../../shared/read-only.ts";
import { commerceProcessesOf, ENV_MARKER, environmentFolderName, environmentKey, environmentPlatform, isReadOnly, markerFor, restVersionOf, validateEnvironment, withRestVersion } from "../../shared/environments.ts";
import type { CommerceProcessConfig, Customer, Environment } from "../../shared/environments.ts";
import { GUIDE_CLOSED_KEY, isGuideDue } from "../../shared/explorer-guide.ts";
import { parsePendingSteps, PENDING_STEPS_KEY, withoutPending } from "../../shared/pending-steps.ts";
import { parseStepRunMap, recordStepRun, STEP_RUN_STATE_KEY, stepRunKey } from "../../shared/step-run.ts";
import type { StepRunMap } from "../../shared/step-run.ts";
import { readConfigAttributes } from "../config-attributes.ts";
import { fetchCommerceProcesses, fetchProcessDocuments } from "../cpq-api.ts";
import { ENVIRONMENT_ACTION_COMMANDS } from "../environment-actions.ts";
import type { EnvironmentAction } from "../environment-actions.ts";
import type { EnvironmentService } from "../environment-service.ts";
import { log, writeTextFile } from "../files.ts";
import { withElapsed } from "../progress.ts";
import { runAllSteps } from "../run-all-steps.ts";
import { stepLock } from "../step-lock.ts";
import type { StepOptions } from "../step-lock.ts";
import { steadyState } from "../steady-state.ts";
import type { State } from "../steady-state.ts";
import { environmentsHtml, stepsHtml } from "../webviews/environments-html.ts";
import type { EnvironmentsPageInput, EnvironmentsView } from "../webviews/environments-html.ts";
import { savedAttributes, savedSystemAttributes, savedTables } from "../environment-metadata.ts";
import { PAGE_OPTIONS } from "../webviews/options.ts";

interface Message {
  type:
    | "saveAuthor"
    | "addCustomer"
    | "deleteCustomer"
    | "selectEnvironment"
    | "startAdd"
    | "tickProcesses"
    | "editConnection"
    | "editProcesses"
    | "cancelEdit"
    | "saveEnvironment"
    | "refreshProcesses"
    | "applyProcesses"
    | "addProcess"
    | "saveProcesses"
    | "deleteEnvironment"
    | "createFolder"
    | "openExplorer"
    | "closeGuide"
    | "runAllSteps"
    | EnvironmentAction;
  customer?: string;
  /** The environment the message is about; for saveAuthor and addCustomer, the text entered. */
  name?: string;
  environment?: Partial<Environment>;
  password?: string;
  /** Ticked commerce process variable names. */
  selected?: unknown;
  /** The commerce process rows as they are on the page. */
  processes?: unknown;
}

/** What still works while a step runs: nothing that starts something or changes the settings. */
const ALLOWED_WHILE_RUNNING: ReadonlySet<Message["type"]> = new Set<Message["type"]>(["selectEnvironment", "tickProcesses", "cancelEdit", "saveAuthor", "openExplorer", "closeGuide"]);

const SELECTED_STATE_KEY = "argano.bml.selectedEnvironment";
const NO_EDITS: Omit<EnvironmentsView, "selected"> = { addingTo: null, editingConnection: false, draft: null, ticked: undefined, notice: undefined };

/** The connection settings in a fixed order, to tell whether a save changes them. */
function connectionOf(env: Environment): string {
  return JSON.stringify([env.type, environmentPlatform(env), env.url, env.username, env.oauthTokenUrl ?? "", env.oauthClientId ?? "", env.oauthScope ?? ""]);
}

/** The process names the page posted (untrusted input). */
function processNames(raw: unknown): string[] {
  return Array.isArray(raw) ? raw.filter((name): name is string => typeof name === "string") : [];
}

function upsertEnvironment(customers: Customer[], customer: string, env: Environment): void {
  const target = customers.find((c) => c.name === customer);
  if (target === undefined) return;
  const index = target.environments.findIndex((e) => e.name === env.name);
  if (index === -1) target.environments.push(env);
  else target.environments[index] = env;
}

async function createFolder(service: EnvironmentService, customer: string, env: Environment, output: vscode.OutputChannel): Promise<void> {
  const root = service.folderOrNew(customer, env.name);
  if (root === null) {
    void vscode.window.showErrorMessage("Open a folder first; environment folders are created inside it.");
    return;
  }
  try {
    await writeTextFile(join(root, ENV_MARKER), `${JSON.stringify(markerFor(customer, env), null, 2)}\n`);
    void vscode.window.showInformationMessage(`Created ${root}. Put the extracted CPQ export (developerTools, commerceAndDocuments) inside it.`);
  } catch (error) {
    log(output, `Could not create ${root}`, error);
    void vscode.window.showErrorMessage("Could not create the environment folder.");
  }
}

function withCancel<T>(title: string, run: (signal: AbortSignal) => Promise<T>): Thenable<T> {
  return withElapsed({ location: vscode.ProgressLocation.Notification, title, cancellable: true }, (_progress, token) => {
    const controller = new AbortController();
    token.onCancellationRequested(() => controller.abort());
    return run(controller.signal);
  });
}

class EnvironmentsPanel {
  private readonly panel: vscode.WebviewPanel;
  private readonly service: EnvironmentService;
  private readonly output: vscode.OutputChannel;
  private readonly state: State;
  private readonly version: string;
  private isOpen = true;
  /** This page started the step that runs, so it draws itself again when the step is recorded. */
  private hasStarted = false;
  private view: EnvironmentsView;
  /** Counts the drawings of the steps, so an older one that ends later is not used. */
  private drawings = 0;
  /** True while a save or a process request runs, so a second click cannot start another. */
  private busy = false;
  /** Why the process list of an environment could not be loaded, by environment key; kept until it loads. */
  private readonly listErrors = new Map<string, string>();
  /** Environments whose last request for the list found a REST version that works. */
  private readonly confirmedVersions = new Set<string>();

  constructor(panel: vscode.WebviewPanel, service: EnvironmentService, output: vscode.OutputChannel, state: State, version: string) {
    this.panel = panel;
    this.service = service;
    this.output = output;
    this.state = state;
    this.version = version;
    this.view = { ...NO_EDITS, selected: state.get<EnvironmentsView["selected"]>(SELECTED_STATE_KEY) ?? null };
    // Also for steps that were started from the Explorer or the Command Palette.
    const listener = stepLock.onDidChange((running) => {
      void this.panel.webview.postMessage({ type: "running", running });
      if (running?.run !== undefined) void this.showSteps();
      if (running === null && !this.hasStarted && !this.isEditing() && !this.busy) void this.render();
    });
    panel.onDidDispose(() => {
      this.isOpen = false;
      listener.dispose();
    });
  }

  private stepRuns(): StepRunMap {
    return parseStepRunMap(this.state.get(STEP_RUN_STATE_KEY));
  }

  private setupRecords(): SetupRecordMap {
    return parseSetupRecords(this.state.get(SETUP_RECORD_STATE_KEY));
  }

  private async updateRecord(customer: string, environment: string, change: Partial<SetupRecord>): Promise<void> {
    const records = this.setupRecords();
    const key = environmentKey(customer, environment);
    await this.state.update(SETUP_RECORD_STATE_KEY, { ...records, [key]: { ...records[key], ...change } });
  }

  /** Records a save. When it changed something, the steps start again from the first. */
  private async recordSave(customer: string, environment: string, changed: boolean): Promise<void> {
    if (changed) await this.state.update(STEP_RUN_STATE_KEY, withoutStepRuns(this.stepRuns(), customer, environment));
    await this.updateRecord(customer, environment, { updatedAt: Date.now(), ...(changed ? { resetAt: Date.now() } : {}) });
  }

  private async markStepSucceeded(customer: string, environment: string, step: EnvironmentAction, started: number): Promise<void> {
    const run = { endedAt: Date.now(), durationMs: Math.max(0, Date.now() - started) };
    await this.state.update(STEP_RUN_STATE_KEY, recordStepRun(this.stepRuns(), stepRunKey(customer, environment, step), run));
    await this.state.update(PENDING_STEPS_KEY, withoutPending(parsePendingSteps(this.state.get(PENDING_STEPS_KEY)), environmentKey(customer, environment), step));
  }

  async select(customer: string, environment: string): Promise<void> {
    this.view = { ...NO_EDITS, selected: { customer, environment } };
    await this.state.update(SELECTED_STATE_KEY, this.view.selected);
  }

  private async setupProgress(customer: string, env: Environment): Promise<EnvironmentSetupProgress> {
    const root = this.service.folderOrNew(customer, env.name);
    if (root === null) return { hasDownload: false, hasSystemAttributes: false, hasAttributes: false, hasDataTables: false, hasCommonVariables: false };
    const someProcessHas = (file: string): boolean =>
      commerceProcessesOf(env).some((p) => existsSync(join(root, "metadata", environmentFolderName(p.processVarName), file)));
    return {
      // "Create workspace folder" writes only the marker, so the marker alone does not mean the code was downloaded.
      hasDownload: existsSync(join(root, ENV_MARKER)) && ["developerTools", "commerceAndDocuments"].some((folder) => existsSync(join(root, folder))),
      hasSystemAttributes: savedSystemAttributes(root) !== null,
      hasAttributes: commerceProcessesOf(env).some((p) => savedAttributes(root, p.processVarName).status === "ok"),
      hasDataTables: savedTables(root).status === "ok",
      hasCommonVariables: someProcessHas("common-variables.md"),
    };
  }

  /**
   * The saved rows. An environment downloaded before 0.1.91 without `commerceProcesses` in its settings uses the default process.
   * One that was saved on this page since then has none until the user saves them, even when its folder exists.
   */
  private async savedProcesses(customer: string, env: Environment): Promise<CommerceProcessConfig[]> {
    if (env.commerceProcesses !== undefined) return env.commerceProcesses;
    if (this.resetAt(customer, env) !== undefined) return [];
    return (await this.setupProgress(customer, env)).hasDownload ? commerceProcessesOf(env) : [];
  }

  private resetAt(customer: string, env: Environment): number | undefined {
    return this.setupRecords()[environmentKey(customer, env.name)]?.resetAt;
  }

  /** The selected environment, or the first one when the remembered one is gone. */
  private current(customers: readonly Customer[]): { customer: string; env: Environment } | null {
    const all = customers.flatMap((c) => c.environments.map((env) => ({ customer: c.name, env })));
    const { selected } = this.view;
    return all.find((e) => e.customer === selected?.customer && e.env.name === selected.environment) ?? all[0] ?? null;
  }

  async render(): Promise<void> {
    if (this.isOpen) this.panel.webview.html = environmentsHtml(await this.pageInput());
  }

  /** Only the list of steps: drawing the whole page again would lose what the user is typing, and scroll to the top. */
  private async showSteps(): Promise<void> {
    const drawing = ++this.drawings;
    const html = stepsHtml(await this.pageInput());
    if (this.isOpen && drawing === this.drawings) await this.panel.webview.postMessage({ type: "steps", html });
  }

  /** Steps whose saved files have no attribute IDs, because an older version saved them. */
  private stepsWithoutIds(customer: string, env: Environment): AnySetupStep[] {
    const root = this.service.environmentFolder(customer, env.name);
    if (root === null) return [];
    const isOldCommerce = commerceProcessesOf(env).some((p) => {
      const saved = savedAttributes(root, p.processVarName);
      return saved.status === "ok" && saved.file.hasIds !== true;
    });
    const configuration = readConfigAttributes(root);
    return [...(isOldCommerce ? (["fetchAttributes"] as const) : []), ...(configuration !== null && configuration.hasIds !== true ? (["fetchConfigAttributes"] as const) : [])];
  }

  private async pageInput(): Promise<EnvironmentsPageInput> {
    const customers = this.service.customers();
    // An environment that was deleted, here or in the Explorer, leaves nothing for a new one with the same name.
    const places = new Set(customers.flatMap((c) => c.environments.map((e) => environmentKey(c.name, e.name))));
    for (const key of [...this.listErrors.keys(), ...this.confirmedVersions]) {
      if (places.has(key)) continue;
      this.listErrors.delete(key);
      this.confirmedVersions.delete(key);
    }
    const current = this.current(customers);
    const selected = current === null ? null : { customer: current.customer, environment: current.env.name };
    const isSame = selected?.customer === this.view.selected?.customer && selected?.environment === this.view.selected?.environment;
    this.view = isSame ? { ...this.view, selected } : { ...NO_EDITS, addingTo: this.view.addingTo, selected };
    const stepRuns = this.stepRuns();
    const setupRecords = this.setupRecords();
    const passwordsSet = await this.service.passwordKeys();
    let savedProcesses: CommerceProcessConfig[] = [];
    let visibleSteps: VisibleSetupStep[] = [];
    if (current !== null) {
      const progress = await this.setupProgress(current.customer, current.env);
      savedProcesses = await this.savedProcesses(current.customer, current.env);
      visibleSteps = visibleSetupSteps(current.customer, current.env.name, progress, stepRuns, setupRecords[environmentKey(current.customer, current.env.name)]);
    }
    return {
      customers,
      passwordsSet,
      view: this.view,
      savedProcesses,
      visibleSteps,
      stepsWithoutIds: current === null ? [] : this.stepsWithoutIds(current.customer, current.env),
      listError: current === null ? undefined : this.listErrors.get(environmentKey(current.customer, current.env.name)),
      isVersionConfirmed: current !== null && this.confirmedVersions.has(environmentKey(current.customer, current.env.name)),
      busy: this.busy,
      running: stepLock.running,
      isGuideShown: isGuideDue(this.state.get(GUIDE_CLOSED_KEY), this.version),
      stepRuns,
      pendingSteps: parsePendingSteps(this.state.get(PENDING_STEPS_KEY)),
      setupRecords,
      authorName: vscode.workspace.getConfiguration("argano.bml").get<string>("authorName", ""),
      nonce: randomBytes(16).toString("hex"),
      cspSource: this.panel.webview.cspSource,
    };
  }

  private isEditing(): boolean {
    return this.view.addingTo !== null || this.view.editingConnection || this.view.draft !== null;
  }

  /** Blocks the page while a request runs, so nothing the user clicks or types then can be lost. */
  private async setBusy(busy: boolean): Promise<void> {
    this.busy = busy;
    await this.panel.webview.postMessage({ type: "busy", busy });
  }

  async handle(message: Message): Promise<void> {
    if (message.type === "tickProcesses") {
      // Kept so that a step that finishes and draws the page again does not undo ticks that are not applied yet.
      this.view = { ...this.view, ticked: processNames(message.selected) };
      return;
    }
    const isStep = message.type in ENVIRONMENT_ACTION_COMMANDS || message.type === "runAllSteps";
    if (this.busy || (stepLock.running !== null && !ALLOWED_WHILE_RUNNING.has(message.type))) return;
    if (isStep) this.hasStarted = true;
    else await this.setBusy(true);
    let redraw = true;
    try {
      redraw = await this.apply(message);
    } catch (error) {
      log(this.output, `Environment action ${message.type} failed`, error);
      void vscode.window.showErrorMessage(`Action failed: ${error instanceof Error ? error.message : String(error)}`);
      redraw = !this.isEditing();
    } finally {
      if (isStep) this.hasStarted = false;
      else await this.setBusy(false);
    }
    if (redraw) await this.render();
  }

  /** Runs one message. False keeps the page as it is: drawing it again would lose what the user is typing. */
  private async apply(message: Message): Promise<boolean> {
    const customers = this.service.customers();
    const customer = customers.find((c) => c.name === message.customer);
    const env = customer?.environments.find((e) => e.name === message.name);
    switch (message.type) {
      case "saveAuthor": {
        const next = (message.name ?? "").trim();
        await vscode.workspace.getConfiguration("argano.bml").update("authorName", next, vscode.ConfigurationTarget.Global);
        void vscode.window.showInformationMessage(next !== "" ? `Author name saved: ${next}` : "Author name cleared.");
        return !this.isEditing();
      }
      case "addCustomer":
        return this.addCustomer(customers, (message.name ?? "").trim());
      case "openExplorer":
        await vscode.commands.executeCommand("argano.bml.openExplorer");
        return false;
      case "closeGuide":
        // The page hides the message itself: drawing it again could lose what the user is typing.
        await this.state.update(GUIDE_CLOSED_KEY, this.version);
        return false;
      case "deleteCustomer":
        if (customer === undefined || (await vscode.commands.executeCommand("argano.bml.deleteCustomer", { customerName: customer.name })) !== true) return false;
        this.view = { ...NO_EDITS, selected: this.view.selected };
        return true;
      case "startAdd":
        this.view = { ...NO_EDITS, selected: this.view.selected, ticked: this.view.ticked, addingTo: this.view.selected?.customer ?? customers[0]?.name ?? null };
        return true;
      case "cancelEdit":
        // Cancelling the rows also drops the ticks they came from; other edits leave the ticks alone.
        this.view = { ...NO_EDITS, selected: this.view.selected, ticked: this.view.draft === null ? this.view.ticked : undefined };
        return true;
      case "saveEnvironment":
        return this.saveConnection(customers, message);
    }
    if (customer === undefined || env === undefined) return true;
    switch (message.type) {
      case "selectEnvironment":
        await this.select(customer.name, env.name);
        return true;
      case "editConnection":
        this.view = { ...NO_EDITS, selected: this.view.selected, ticked: this.view.ticked, editingConnection: true };
        return true;
      case "editProcesses":
        this.view = { ...this.view, draft: await this.savedProcesses(customer.name, env) };
        return true;
      case "refreshProcesses": {
        if (this.view.draft !== null) {
          const checked = validateProcessRows(message.processes);
          if ("error" in checked) {
            void vscode.window.showErrorMessage(checked.error);
            return false;
          }
          this.view = { ...this.view, draft: checked.processes };
        }
        await this.loadProcessList(customer.name, env);
        return true;
      }
      case "applyProcesses":
      case "addProcess":
        return this.applyProcesses(customer.name, env, message);
      case "saveProcesses":
        return this.saveProcesses(customers, customer.name, env, message.processes);
      case "deleteEnvironment":
        return (await vscode.commands.executeCommand("argano.bml.deleteEnvironment", { customerName: customer.name, environmentName: env.name })) === true;
      case "createFolder":
        await createFolder(this.service, customer.name, env, this.output);
        return !this.isEditing();
      case "runAllSteps": {
        const { service, output, state } = this;
        const label = environmentLabel(customer.name, env);
        await stepLock.run({ action: null, title: `Run All Steps for ${label}`, place: environmentKey(customer.name, env.name) }, () =>
          runAllSteps({ service, output, state, lock: stepLock, runStep: (step, options) => this.runStep(customer.name, env, step, options) }, customer.name, env),
        );
        return !this.isEditing();
      }
      default:
        await this.runStep(customer.name, env, message.type as EnvironmentAction);
        return !this.isEditing();
    }
  }

  private async runStep(customer: string, env: Environment, step: EnvironmentAction, options?: StepOptions): Promise<boolean> {
    const started = Date.now();
    const resetAt = this.resetAt(customer, env);
    const ok = await vscode.commands.executeCommand<boolean>(ENVIRONMENT_ACTION_COMMANDS[step], { customer, environment: env }, options);
    // Settings changed while the step ran have reset the steps, so this run no longer counts.
    if (ok === true && this.resetAt(customer, env) === resetAt) await this.markStepSucceeded(customer, env.name, step, started);
    return ok === true;
  }

  private async addCustomer(customers: Customer[], name: string): Promise<boolean> {
    if (name === "" || customers.some((c) => c.name.toLowerCase() === name.toLowerCase())) {
      void vscode.window.showErrorMessage("Enter a customer name that does not exist yet.");
      return false;
    }
    await this.service.saveCustomers([...customers, { name, environments: [] }]);
    this.view = { ...NO_EDITS, selected: this.view.selected, addingTo: name };
    return true;
  }

  private async saveConnection(customers: Customer[], message: Message): Promise<boolean> {
    const customer = customers.find((c) => c.name === message.customer);
    const { tag, name = "", mode, ...rest } = message.environment ?? {};
    const own = this.view.addingTo === null ? name : null;
    const wrongTag = customer === undefined ? "Customer missing." : tagProblem(customer, own, tag);
    // The page sends no type: it always follows from the tag.
    const form = { ...rest, name: name.trim() || tag, tag, type: typeOfTag(tag ?? "") };
    const problems = wrongTag === null ? validateEnvironment(form) : [wrongTag];
    if (problems.length > 0 || customer === undefined) {
      void vscode.window.showErrorMessage(problems.join(" "));
      return false;
    }
    const entered = form as Environment;
    const existing = customer.environments.find((e) => e.name.toLowerCase() === entered.name.toLowerCase());
    if (this.view.addingTo !== null && existing !== undefined) {
      void vscode.window.showErrorMessage(`${customer.name} already has an environment named ${existing.name}.`);
      return false;
    }
    // A page that sends no mode changes none; an unknown one never opens a site.
    const willBeReadOnly = mode === undefined ? existing !== undefined && isReadOnly(existing) : mode !== "read-write";
    if (existing !== undefined && isReadOnly(existing) && !willBeReadOnly) {
      const button = "Allow Changes";
      const question = allowChangesQuestion(environmentLabel(customer.name, entered), entered.type);
      if ((await vscode.window.showWarningMessage(question, { modal: true, detail: ALLOW_CHANGES_DETAIL }, button)) !== button) return false;
    }
    // Also writes down the default process of an environment downloaded before 0.1.91, which this save would otherwise hide.
    const kept = existing === undefined ? [] : await this.savedProcesses(customer.name, existing);
    const isSameSite = existing !== undefined && existing.url === entered.url && environmentPlatform(existing) === environmentPlatform(entered);
    const env = withRestVersion({ ...entered, ...(kept.length === 0 ? {} : { commerceProcesses: kept }), ...(willBeReadOnly ? { mode: "read-only" } : {}) }, isSameSite ? existing.restVersion : undefined);
    const password = message.password ?? "";
    // A new password alone is the same site, so the finished steps still count.
    const changed = existing === undefined || connectionOf(existing) !== connectionOf(env);
    upsertEnvironment(customers, customer.name, env);
    await this.service.saveCustomers(customers);
    if (password !== "") await this.service.setPassword(customer.name, env.name, password);
    await this.recordSave(customer.name, env.name, changed);
    // The list belongs to the old connection, so it must not be offered if loading the new one fails.
    if (changed) await this.updateRecord(customer.name, env.name, { processes: undefined });
    await this.select(customer.name, env.name);
    await this.loadProcessList(customer.name, env);
    return true;
  }

  /** Loads the site's commerce processes for the dropdown. A failure is shown on the page; everything saved stays saved. */
  private async loadProcessList(customer: string, env: Environment): Promise<void> {
    this.confirmedVersions.delete(environmentKey(customer, env.name));
    const password = await this.service.getPassword(customer, env.name);
    if (password === undefined) return;
    try {
      const { restVersion, processes } = await withCancel(`Loading commerce processes from ${environmentLabel(customer, env)}...`, (signal) => fetchCommerceProcesses(env, password, signal));
      await this.keepRestVersion(customer, env.name, restVersion);
      this.confirmedVersions.add(environmentKey(customer, env.name));
      if (processes.length === 0) throw new Error("The CPQ server returned no commerce processes.");
      await this.updateRecord(customer, env.name, { processes });
      this.listErrors.delete(environmentKey(customer, env.name));
    } catch (error) {
      log(this.output, `Loading commerce processes from ${environmentLabel(customer, env)} failed`, error);
      this.listErrors.set(environmentKey(customer, env.name), error instanceof Error ? error.message : String(error));
    }
  }

  /** The settings are read again, because loading the list took a while. */
  private async keepRestVersion(customer: string, environment: string, restVersion: number): Promise<void> {
    const customers = this.service.customers();
    const env = customers.find((c) => c.name === customer)?.environments.find((e) => e.name === environment);
    if (env === undefined || restVersionOf(env) === restVersion) return;
    log(this.output, `${customer} / ${environment} uses REST version v${restVersion}`);
    upsertEnvironment(customers, customer, withRestVersion(env, restVersion));
    await this.service.saveCustomers(customers);
  }

  /** Apply: one editable row per ticked process. New rows get their document names from CPQ. Nothing is saved yet. */
  private async applyProcesses(customer: string, env: Environment, message: Message): Promise<boolean> {
    const hasRows = Array.isArray(message.processes) && message.processes.length > 0;
    const current = hasRows ? validateProcessRows(message.processes) : { processes: [] };
    if ("error" in current) {
      void vscode.window.showErrorMessage(current.error);
      return false;
    }
    const rows = current.processes;
    const ticked = processNames(message.selected);
    const selected = message.type === "addProcess" ? [...rows.map((row) => row.processVarName), ...ticked] : ticked;
    const valid = validateProcessRows(applyProcessSelection([], selected, [], new Map()));
    if ("error" in valid) {
      void vscode.window.showErrorMessage(valid.error);
      return false;
    }
    const added = selected.filter((name) => !rows.some((row) => row.processVarName === name));
    const documents = await this.loadDocuments(customer, env, added);
    const unread = added.filter((name) => documents.get(name)?.main === undefined || documents.get(name)?.sub === undefined);
    const options = this.setupRecords()[environmentKey(customer, env.name)]?.processes ?? [];
    this.view = {
      ...this.view,
      ticked: message.type === "addProcess" && this.view.ticked !== undefined ? [...this.view.ticked, ...ticked] : undefined,
      draft: applyProcessSelection(rows, selected, options, documents),
      notice: unread.length === 0 ? undefined : `CPQ did not return the document names of ${unread.join(", ")}. Check them before you save.`,
    };
    return true;
  }

  /** The document names of each process; a process that could not be read is left out. */
  private async loadDocuments(customer: string, env: Environment, processes: readonly string[]): Promise<Map<string, ProcessDocuments>> {
    const documents = new Map<string, ProcessDocuments>();
    const password = await this.service.getPassword(customer, env.name);
    if (password === undefined || processes.length === 0) return documents;
    await withCancel(`Reading the documents of ${processes.join(", ")}...`, async (signal) => {
      for (const name of processes) {
        try {
          documents.set(name, await fetchProcessDocuments(env, password, name, signal));
        } catch (error) {
          log(this.output, `Reading the documents of ${name} failed`, error);
        }
      }
    });
    return documents;
  }

  private async saveProcesses(customers: Customer[], customer: string, env: Environment, raw: unknown): Promise<boolean> {
    const checked = validateProcessRows(raw);
    if ("error" in checked) {
      void vscode.window.showErrorMessage(checked.error);
      return false;
    }
    const before = validateProcessRows(await this.savedProcesses(customer, env));
    const changed = JSON.stringify(before) !== JSON.stringify(checked);
    upsertEnvironment(customers, customer, { ...env, commerceProcesses: checked.processes });
    await this.service.saveCustomers(customers);
    await this.recordSave(customer, env.name, changed);
    this.view = { ...NO_EDITS, selected: this.view.selected };
    return true;
  }
}

/** `row`: the environment row of the Explorer to open; without it the page opens on the last one used. */
export async function manageEnvironments(context: vscode.ExtensionContext, service: EnvironmentService, output: vscode.OutputChannel, row?: { customerName?: string; environmentName?: string }): Promise<void> {
  const panel = vscode.window.createWebviewPanel("argano.bml.environments", "Customer environments", vscode.ViewColumn.Active, PAGE_OPTIONS);
  const version = String((context.extension?.packageJSON as { version?: string } | undefined)?.version ?? "");
  const page = new EnvironmentsPanel(panel, service, output, steadyState(context.globalState), version);
  panel.webview.onDidReceiveMessage((message: Message) => page.handle(message), undefined, context.subscriptions);
  if (row?.customerName !== undefined && row.environmentName !== undefined) await page.select(row.customerName, row.environmentName);
  await page.render();
}
