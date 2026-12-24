// Customers/environments from settings, passwords from secret storage, and the status-bar badge.

import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import * as vscode from "vscode";
import { ENV_MARKER, detectEnvironment, environmentKey, parseCustomers, parseMarker } from "../shared/environments.ts";
import type { Customer, DetectedEnvironment, Environment, EnvironmentPlace } from "../shared/environments.ts";
import { isInUnselectedProcess, selectedProcessesOf } from "../shared/selected-processes.ts";
import type { SelectedProcesses } from "../shared/selected-processes.ts";
import { log } from "./files.ts";

const SETTING = "customers";
const SECTION = "argano.bml";

export class EnvironmentService {
  private readonly secrets: vscode.SecretStorage;
  private readonly output: vscode.OutputChannel;

  constructor(secrets: vscode.SecretStorage, output: vscode.OutputChannel) {
    this.secrets = secrets;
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
    const folders = (vscode.workspace.workspaceFolders ?? []).map((f) => f.uri.fsPath);
    return detectEnvironment(path, folders, customers);
  }

  /** The environment a path is in, for the band of a page. */
  placeOf(path: string): EnvironmentPlace | null {
    const found = this.detect(path);
    return found === null ? null : { customer: found.customer.name, environment: found.environment.name, type: found.environment.type };
  }

  /** The selected commerce processes of the environment a path is in; null means every process is used. */
  selectedProcesses(path: string): SelectedProcesses {
    return selectedProcessesOf(this.detect(path)?.environment);
  }

  /** Names of the saved selected processes of an environment folder; empty when none were saved. */
  selectedProcessNames(environmentFolder: string): string[] {
    return (this.detect(join(environmentFolder, "metadata", "dataTables.json"))?.environment.commerceProcesses ?? []).map((p) => p.processVarName);
  }

  /** True for the code and metadata of a commerce process that is not selected in its environment. */
  isUnselected(path: string): boolean {
    return isInUnselectedProcess(path, this.selectedProcesses(path));
  }

  private detectFromMarker(path: string, customers: readonly Customer[]): DetectedEnvironment | null {
    for (let dir = dirname(path); dirname(dir) !== dir; dir = dirname(dir)) {
      const marker = join(dir, ENV_MARKER);
      if (!existsSync(marker)) continue;
      const parsed = parseMarker(readFileSync(marker, "utf8"));
      const customer = customers.find((c) => c.name === parsed?.customer);
      const environment = customer?.environments.find((e) => e.name === parsed?.environment);
      return customer !== undefined && environment !== undefined ? { customer, environment } : null;
    }
    return null;
  }
}

export function registerEnvironmentStatusBar(context: vscode.ExtensionContext, service: EnvironmentService): void {
  const item = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 100);
  item.command = "argano.bml.manageEnvironments";
  context.subscriptions.push(item);
  const refresh = (): void => {
    const editor = vscode.window.activeTextEditor;
    const detected = editor?.document.languageId === "bml" ? service.detect(editor.document.uri.fsPath) : null;
    if (detected === null) {
      item.hide();
      return;
    }
    const prod = detected.environment.type === "prod";
    item.text = `$(server-environment) ${detected.customer.name} / ${detected.environment.name}${prod ? " (PROD)" : ""}`;
    item.tooltip = `${detected.environment.url}\nClick to manage environments`;
    item.backgroundColor = prod ? new vscode.ThemeColor("statusBarItem.errorBackground") : undefined;
    item.show();
  };
  context.subscriptions.push(
    vscode.window.onDidChangeActiveTextEditor(refresh),
    vscode.workspace.onDidChangeConfiguration((e) => e.affectsConfiguration(`${SECTION}.${SETTING}`) && refresh()),
  );
  refresh();
}
