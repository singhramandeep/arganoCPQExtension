// "BML: Manage Customer Environments" - the webview that edits `argano.bml.customers` and stores passwords securely.

import { randomBytes } from "node:crypto";
import { join } from "node:path";
import * as vscode from "vscode";
import { ENV_MARKER, environmentFolderName, markerFor, validateEnvironment } from "../../shared/environments.ts";
import type { Customer, Environment } from "../../shared/environments.ts";
import type { EnvironmentService } from "../environment-service.ts";
import { log, writeTextFile } from "../files.ts";
import { environmentsHtml } from "../webviews/environments-html.ts";
import { analyzeCodeCommand } from "./analyze-code.ts";
import { downloadEnvironmentCode } from "./download.ts";
import { fetchCommerceAttributesCommand } from "./fetch-attributes.ts";
import { fetchDataTablesCommand } from "./fetch-data-tables.ts";

interface Message {
  type: "saveEnvironment" | "deleteEnvironment" | "addCustomer" | "deleteCustomer" | "createFolder" | "downloadEnvironment" | "fetchAttributes" | "fetchDataTables" | "analyzeCode";
  customer?: string;
  name?: string;
  environment?: Partial<Environment>;
  password?: string;
}

function upsertEnvironment(customers: Customer[], customer: string, env: Environment): void {
  const target = customers.find((c) => c.name === customer);
  if (target === undefined) return;
  const index = target.environments.findIndex((e) => e.name === env.name);
  if (index === -1) target.environments.push(env);
  else target.environments[index] = env;
}

async function confirmDelete(what: string, prod: boolean): Promise<boolean> {
  const detail = prod ? "This is a PROD environment." : undefined;
  return (await vscode.window.showWarningMessage(`Delete ${what}?`, { modal: true, detail }, "Delete")) === "Delete";
}

async function createFolder(customer: string, env: Environment, output: vscode.OutputChannel): Promise<void> {
  const workspace = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
  if (workspace === undefined) {
    void vscode.window.showErrorMessage("Open a folder first; environment folders are created inside it.");
    return;
  }
  const root = join(workspace, environmentFolderName(customer), environmentFolderName(env.name));
  try {
    await writeTextFile(join(root, ENV_MARKER), `${JSON.stringify(markerFor(customer, env), null, 2)}\n`);
    void vscode.window.showInformationMessage(`Created ${root}. Put the extracted CPQ export (developerTools, commerceAndDocuments) inside it.`);
  } catch (error) {
    log(output, `Could not create ${root}`, error);
    void vscode.window.showErrorMessage("Could not create the environment folder.");
  }
}

class EnvironmentsPanel {
  private readonly panel: vscode.WebviewPanel;
  private readonly service: EnvironmentService;
  private readonly output: vscode.OutputChannel;

  constructor(panel: vscode.WebviewPanel, service: EnvironmentService, output: vscode.OutputChannel) {
    this.panel = panel;
    this.service = service;
    this.output = output;
  }

  async render(): Promise<void> {
    this.panel.webview.html = environmentsHtml({
      customers: this.service.customers(),
      passwordsSet: await this.service.passwordKeys(),
      nonce: randomBytes(16).toString("hex"),
      cspSource: this.panel.webview.cspSource,
    });
  }

  async handle(message: Message): Promise<void> {
    try {
      await this.apply(message);
    } catch (error) {
      log(this.output, `Environment action ${message.type} failed`, error);
      void vscode.window.showErrorMessage(`Action failed: ${error instanceof Error ? error.message : String(error)}`);
    }
    await this.render();
  }

  private async apply(message: Message): Promise<void> {
    const customers = this.service.customers();
    const customer = customers.find((c) => c.name === message.customer);
    switch (message.type) {
      case "addCustomer":
        return this.addCustomer(customers, message.name ?? "");
      case "deleteCustomer":
        if (customer !== undefined && (await confirmDelete(`customer ${customer.name} and all its environments`, customer.environments.some((e) => e.type === "prod")))) {
          for (const e of customer.environments) await this.service.deletePassword(customer.name, e.name);
          await this.service.saveCustomers(customers.filter((c) => c !== customer));
        }
        return;
      case "saveEnvironment":
        return this.saveEnvironment(customers, message);
      case "deleteEnvironment":
        return this.deleteEnvironment(customers, customer, message.environment?.name);
      case "createFolder": {
        const env = customer?.environments.find((e) => e.name === message.environment?.name);
        if (customer !== undefined && env !== undefined) await createFolder(customer.name, env, this.output);
        return;
      }
      case "downloadEnvironment": {
        const env = customer?.environments.find((e) => e.name === message.environment?.name);
        if (customer !== undefined && env !== undefined) await downloadEnvironmentCode(this.service, this.output, { customer: customer.name, environment: env });
        return;
      }
      case "fetchAttributes": {
        const env = customer?.environments.find((e) => e.name === message.environment?.name);
        if (customer !== undefined && env !== undefined) await fetchCommerceAttributesCommand(this.service, this.output, { customer: customer.name, environment: env });
        return;
      }
      case "fetchDataTables": {
        const env = customer?.environments.find((e) => e.name === message.environment?.name);
        if (customer !== undefined && env !== undefined) await fetchDataTablesCommand(this.service, this.output, { customer: customer.name, environment: env });
        return;
      }
      case "analyzeCode": {
        const env = customer?.environments.find((e) => e.name === message.environment?.name);
        if (customer !== undefined && env !== undefined) await analyzeCodeCommand(this.service, this.output, { customer: customer.name, environment: env });
      }
    }
  }

  private async addCustomer(customers: Customer[], name: string): Promise<void> {
    if (name === "" || customers.some((c) => c.name.toLowerCase() === name.toLowerCase())) {
      void vscode.window.showErrorMessage("Enter a customer name that does not exist yet.");
      return;
    }
    await this.service.saveCustomers([...customers, { name, environments: [] }]);
  }

  private async saveEnvironment(customers: Customer[], message: Message): Promise<void> {
    const problems = validateEnvironment(message.environment ?? {});
    if (problems.length > 0 || message.customer === undefined) {
      void vscode.window.showErrorMessage(problems.join(" ") || "Customer missing.");
      return;
    }
    const env = message.environment as Environment;
    upsertEnvironment(customers, message.customer, env);
    await this.service.saveCustomers(customers);
    if (message.password !== undefined && message.password !== "") await this.service.setPassword(message.customer, env.name, message.password);
  }

  private async deleteEnvironment(customers: Customer[], customer: Customer | undefined, name: string | undefined): Promise<void> {
    const env = customer?.environments.find((e) => e.name === name);
    if (customer === undefined || env === undefined || !(await confirmDelete(`${customer.name} / ${env.name}`, env.type === "prod"))) return;
    await this.service.deletePassword(customer.name, env.name);
    customer.environments = customer.environments.filter((e) => e !== env);
    await this.service.saveCustomers(customers);
  }
}

export async function manageEnvironments(context: vscode.ExtensionContext, service: EnvironmentService, output: vscode.OutputChannel): Promise<void> {
  const panel = vscode.window.createWebviewPanel("argano.bml.environments", "Customer environments", vscode.ViewColumn.Active, { enableScripts: true });
  const page = new EnvironmentsPanel(panel, service, output);
  panel.webview.onDidReceiveMessage((message: Message) => page.handle(message), undefined, context.subscriptions);
  await page.render();
}
