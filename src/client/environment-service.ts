// Customers/environments from settings, passwords from secret storage, and the status-bar badge.

import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import * as vscode from "vscode";
import { environmentTitle, placeFor } from "../shared/environment-tags.ts";
import { ENV_MARKER, detectEnvironment, environmentFolderName, environmentKey, parseCustomers, parseMarker } from "../shared/environments.ts";
import type { Customer, DetectedEnvironment, Environment, EnvironmentPlace } from "../shared/environments.ts";
import { isInUnselectedProcess, selectedProcessesOf } from "../shared/selected-processes.ts";
import type { SelectedProcesses } from "../shared/selected-processes.ts";
import { environmentBarItem } from "../shared/environment-bar.ts";
import { processTitle } from "../shared/cpq-names.ts";
import type { CommerceProcessOption } from "../shared/commerce-process-options.ts";
import { log } from "./files.ts";
import { readAllCodeIndex } from "./workspace-target.ts";

const SETTING = "customers";
const SECTION = "argano.bml";

function openFolders(): string[] {
  return (vscode.workspace.workspaceFolders ?? []).map((f) => f.uri.fsPath);
}

/** The nearest folder above a path that has a marker file. */
function markedFolderOf(path: string): string | null {
  for (let dir = dirname(path); dirname(dir) !== dir; dir = dirname(dir)) if (existsSync(join(dir, ENV_MARKER))) return dir;
  return null;
}

/** Where Download Code puts an environment. */
function conventionalFolder(openFolder: string, customer: string, environment: string): string {
  return join(openFolder, environmentFolderName(customer), environmentFolderName(environment));
}

export class EnvironmentService {
  private readonly secrets: vscode.SecretStorage;
  private readonly output: vscode.OutputChannel;
  private readonly fetchedProcesses: (key: string) => readonly CommerceProcessOption[];

  /** `fetchedProcesses` gives the commerce processes that the site returned in Manage Customer Environments. */
  constructor(secrets: vscode.SecretStorage, output: vscode.OutputChannel, fetchedProcesses: (key: string) => readonly CommerceProcessOption[] = () => []) {
    this.secrets = secrets;
    this.fetchedProcesses = fetchedProcesses;
    this.output = output;
  }

  customers(): Customer[] {
    const { customers, errors } = parseCustomers(vscode.workspace.getConfiguration(SECTION).get<unknown>(SETTING));
    for (const error of errors) log(this.output, `Setting ${SECTION}.${SETTING}: ${error}`);
    return customers;
  }

  /** Resolve a configured Environment by customer + environment name, or null if either is gone. */
  findEnvironment(customerName: string, environmentName: string): { customer: string; environment: Environment } | null {
    const customer = this.customers().find((c) => c.name === customerName);
    const environment = customer?.environments.find((e) => e.name === environmentName);
    if (customer === undefined || environment === undefined) return null;
    return { customer: customer.name, environment };
  }

  /** The variable name of each commerce process, by its CPQ name; empty until the processes or All Code were fetched. */
  processNames(customer: string, environmentName: string): Map<string, string> {
    const root = this.environmentFolder(customer, environmentName);
    const fetched = this.fetchedProcesses(environmentKey(customer, environmentName)).map(({ name, variableName }) => [name, variableName] as const);
    return new Map([...(root === null ? [] : readAllCodeIndex(root).processes), ...fetched]);
  }

  /** `Oracle Quote to Order (oraclecpqo)`: a commerce process as the user reads it. Never an identifier. */
  processTitle(customer: string, environmentName: string, processVarName: string): string {
    const label = this.findEnvironment(customer, environmentName)?.environment.commerceProcesses?.find((p) => p.processVarName === processVarName)?.label;
    return processTitle(processVarName, [...this.processNames(customer, environmentName)], label);
  }

  /** "Acme / DEV-FIX (DEV)" for an environment that is known by its name; the plain name when it is no longer in the settings. */
  labelOf(customer: string, environmentName: string): string {
    return `${customer} / ${this.titleOf(customer, environmentName)}`;
  }

  /** The place with the title and type that the settings give now, because they can change while a page is open. */
  placeNow(place: EnvironmentPlace): EnvironmentPlace {
    const environment = this.findEnvironment(place.customer, place.environment)?.environment;
    return environment === undefined ? place : placeFor(place.customer, environment);
  }

  titleOf(customer: string, environmentName: string): string {
    return environmentTitle(this.findEnvironment(customer, environmentName)?.environment ?? { name: environmentName });
  }

  async saveCustomers(customers: readonly Customer[]): Promise<void> {
    await vscode.workspace.getConfiguration(SECTION).update(SETTING, customers, vscode.ConfigurationTarget.Global);
  }

  private secretKey(customer: string, environment: string): string {
    return `argano.bml.password:${environmentKey(customer, environment)}`;
  }

  async getPassword(customer: string, environment: string): Promise<string | undefined> {
    return this.secrets.get(this.secretKey(customer, environment));
  }

  async setPassword(customer: string, environment: string, password: string): Promise<void> {
    await this.secrets.store(this.secretKey(customer, environment), password);
  }

  async deletePassword(customer: string, environment: string): Promise<void> {
    await this.secrets.delete(this.secretKey(customer, environment));
  }

  async passwordKeys(): Promise<Set<string>> {
    const keys = new Set<string>();
    for (const customer of this.customers()) {
      for (const env of customer.environments) {
        if ((await this.secrets.get(this.secretKey(customer.name, env.name))) !== undefined) keys.add(environmentKey(customer.name, env.name));
      }
    }
    return keys;
  }

  /** The environment a file belongs to: the nearest `.bmlenv.json`, else the `<customer>/<environment>` folder convention. */
  detect(path: string): DetectedEnvironment | null {
    const customers = this.customers();
    const fromMarker = this.detectFromMarker(path, customers);
    if (fromMarker !== null) return fromMarker;
    return detectEnvironment(path, openFolders(), customers);
  }

  /** The folder of the configured environment a path is in, found the same way as `detect`; null outside one. */
  folderOf(path: string): string | null {
    return this.detect(path) === null ? null : this.anyFolderOf(path);
  }

  /** Like `folderOf`, but a folder with a marker file also counts when its environment is not in the settings. */
  anyFolderOf(path: string): string | null {
    const marked = markedFolderOf(path);
    if (marked !== null) return marked;
    const customers = this.customers();
    for (const folder of openFolders()) {
      const found = detectEnvironment(path, [folder], customers);
      if (found !== null) return conventionalFolder(folder, found.customer.name, found.environment.name);
    }
    return null;
  }

  /** The folder with the code of a configured environment; null when it is not on this PC or not in an open folder. */
  environmentFolder(customer: string, environment: string): string | null {
    // The open folder can also be the environment's own folder, or one inside it. A `<customer>/<environment>` folder in there is a mistake of older versions.
    const own = openFolders().filter((folder) => this.isPartOf(folder, customer, environment));
    const conventional = openFolders()
      .filter((folder) => !own.includes(folder))
      .map((folder) => conventionalFolder(folder, customer, environment))
      .find((folder) => existsSync(folder));
    if (conventional !== undefined) return conventional;
    return own[0] === undefined ? null : this.folderOf(join(own[0], "any"));
  }

  /** The folder of an environment, or the place where a first download puts it; null only when no folder is open. */
  folderOrNew(customer: string, environment: string): string | null {
    const [first] = openFolders();
    return this.environmentFolder(customer, environment) ?? (first === undefined ? null : conventionalFolder(first, customer, environment));
  }

  /** Every configured environment that has a folder. */
  existingFolders(): { customer: string; environment: Environment; path: string }[] {
    return this.customers().flatMap(({ name, environments }) =>
      environments.flatMap((environment) => {
        const path = this.environmentFolder(name, environment.name);
        return path === null ? [] : [{ customer: name, environment, path }];
      }),
    );
  }

  /** A second folder of the environment inside its own one, where versions before 0.1.126 saved files; null without one. */
  nestedFolder(customer: string, environment: string): string | null {
    const root = this.environmentFolder(customer, environment);
    if (root === null) return null;
    const nested = conventionalFolder(root, customer, environment);
    return existsSync(nested) ? nested : null;
  }

  /** Whether an open folder is the folder of this environment, or inside it. */
  private isPartOf(openFolder: string, customer: string, environment: string): boolean {
    const found = this.detect(join(openFolder, "any"));
    return found?.customer.name === customer && found.environment.name === environment;
  }

  /** The environment a path is in, for the band of a page. */
  placeOf(path: string): EnvironmentPlace | null {
    const found = this.detect(path);
    return found === null ? null : placeFor(found.customer.name, found.environment);
  }

  /** The selected commerce processes of the environment a path is in; null means every process is used. */
  selectedProcesses(path: string): SelectedProcesses {
    return selectedProcessesOf(this.detect(path)?.environment);
  }

  /** Like `selectedProcesses`, for the folder of an environment itself. */
  selectedProcessesIn(environmentFolder: string): SelectedProcesses {
    return this.selectedProcesses(join(environmentFolder, ENV_MARKER));
  }

  /** Names of the saved selected processes of an environment folder; empty when none were saved. */
  selectedProcessNames(environmentFolder: string): string[] {
    return (this.detect(join(environmentFolder, ENV_MARKER))?.environment.commerceProcesses ?? []).map((p) => p.processVarName);
  }

  /** True for the code and metadata of a commerce process that is not selected in its environment. */
  isUnselected(path: string): boolean {
    return isInUnselectedProcess(path, this.selectedProcesses(path));
  }

  private detectFromMarker(path: string, customers: readonly Customer[]): DetectedEnvironment | null {
    const folder = markedFolderOf(path);
    if (folder === null) return null;
    const parsed = parseMarker(readFileSync(join(folder, ENV_MARKER), "utf8"));
    const customer = customers.find((c) => c.name === parsed?.customer);
    const environment = customer?.environments.find((e) => e.name === parsed?.environment);
    return customer !== undefined && environment !== undefined ? { customer, environment } : null;
  }
}

export function registerEnvironmentStatusBar(context: vscode.ExtensionContext, service: EnvironmentService): void {
  const item = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 100);
  item.command = "argano.bml.manageEnvironments";
  context.subscriptions.push(item);
  let hasBml = false;
  const refresh = (): void => {
    const document = vscode.window.activeTextEditor?.document;
    const isBml = document?.languageId === "bml";
    const detected = document !== undefined && isBml ? service.detect(document.uri.fsPath) : null;
    const open = detected === null ? null : { ...placeFor(detected.customer.name, detected.environment), url: detected.environment.url };
    const shown = environmentBarItem({ open, hasBml: hasBml || isBml, hasCustomers: service.customers().length > 0 });
    if (shown === null) {
      item.hide();
      return;
    }
    item.text = shown.text;
    item.tooltip = shown.tooltip;
    item.backgroundColor = shown.prod ? new vscode.ThemeColor("statusBarItem.errorBackground") : undefined;
    item.show();
  };
  const foundBml = (): void => {
    if (hasBml) return;
    hasBml = true;
    refresh();
  };
  const bmlFiles = "**/*.bml";
  const watcher = vscode.workspace.createFileSystemWatcher(bmlFiles, false, true, true);
  void vscode.workspace.findFiles(bmlFiles, "**/node_modules/**", 1).then((files) => files.length > 0 && foundBml());
  context.subscriptions.push(
    watcher,
    watcher.onDidCreate(foundBml),
    vscode.window.onDidChangeActiveTextEditor(refresh),
    vscode.workspace.onDidChangeConfiguration((e) => e.affectsConfiguration(`${SECTION}.${SETTING}`) && refresh()),
  );
  refresh();
}
