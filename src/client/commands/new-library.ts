// "BML: New Library" - a page that asks for everything at once, then creates the folder, the script with its header and the metadata.

import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { join } from "node:path";
import * as vscode from "vscode";
import { ENV_MARKER, environmentFolderName } from "../../shared/environments.ts";
import type { Environment } from "../../shared/environments.ts";
import { libraryFiles, newLibraryProblem, readNewLibraryForm, suggestVariableName } from "../../shared/new-library.ts";
import type { NewLibraryForm, NewLibraryPreset, NewLibraryProblem } from "../../shared/new-library.ts";
import type { AiDescriptions } from "../ai-description.ts";
import { authorName } from "../author.ts";
import type { EnvironmentService } from "../environment-service.ts";
import { noteCreatedScript } from "../apply-download.ts";
import { fileExists, log, onShownAgain, writeTextFile } from "../files.ts";
import type { ScriptVersions } from "../script-versions.ts";
import { newLibraryHtml } from "../webviews/new-library-html.ts";
import { processOptions } from "./pick-process.ts";
import { PAGE_OPTIONS } from "../webviews/options.ts";

interface EnvironmentFolder {
  label: string;
  customer: string;
  path: string;
  env: Environment;
}

export interface NewLibraryDeps {
  versions: ScriptVersions;
  service: EnvironmentService;
  output: vscode.OutputChannel;
  aiDescriptions: AiDescriptions;
}

/** Environment folders: those with a marker, or `<workspace>/<customer>/<environment>` folders of known customers. */
function environmentFolders(service: EnvironmentService): EnvironmentFolder[] {
  const found: EnvironmentFolder[] = [];
  for (const folder of vscode.workspace.workspaceFolders ?? []) {
    for (const customer of service.customers()) {
      for (const env of customer.environments) {
        const path = join(folder.uri.fsPath, environmentFolderName(customer.name), environmentFolderName(env.name));
        if (existsSync(path) || existsSync(join(path, ENV_MARKER))) found.push({ label: `${customer.name} / ${env.name}`, customer: customer.name, path, env });
      }
    }
  }
  return found;
}

class NewLibraryPage {
  readonly panel: vscode.WebviewPanel;
  private readonly deps: NewLibraryDeps;
  private form: NewLibraryForm;
  private creating = false;

  constructor(panel: vscode.WebviewPanel, deps: NewLibraryDeps, preset: NewLibraryPreset | undefined) {
    this.panel = panel;
    this.deps = deps;
    this.form = { kind: "util", environment: "", process: "", name: "", description: "", aiDescription: false, varName: "", ownVarName: false, author: authorName() };
    panel.webview.onDidReceiveMessage((message: unknown) => this.handle(message));
    onShownAgain(panel, () => this.render(null, "name"));
    this.start(preset);
  }

  /** Fills in what the Explorer group already says and keeps everything that is typed. */
  start(preset: NewLibraryPreset | undefined): void {
    if (preset !== undefined) this.form = { ...this.form, kind: preset.kind, environment: `${preset.customerName} / ${preset.environmentName}`, process: preset.process ?? "" };
    this.render(null, "name");
  }

  private folder(): EnvironmentFolder | undefined {
    const folders = environmentFolders(this.deps.service);
    return folders.find((f) => f.label === this.form.environment) ?? folders[0];
  }

  private root(): string | undefined {
    return this.folder()?.path ?? vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
  }

  private render(problem: NewLibraryProblem | null, focus: string): void {
    const folder = this.folder();
    const processes = processOptions(this.root() ?? "", folder?.env, folder === undefined ? undefined : (name) => this.deps.service.processTitle(folder.customer, folder.env.name, name));
    const process = processes.find((p) => p.name === this.form.process) ?? processes[0];
    this.form = { ...this.form, environment: folder?.label ?? "", process: process.name };
    if (!this.form.ownVarName) this.form.varName = suggestVariableName(this.form.kind, this.form.name);
    this.panel.webview.html = newLibraryHtml({
      form: this.form,
      environments: environmentFolders(this.deps.service).map((f) => f.label),
      processes,
      place: folder === undefined ? null : { customer: folder.customer, environment: folder.env.name, type: folder.env.type },
      problem,
      focus,
      nonce: randomBytes(16).toString("hex"),
      cspSource: this.panel.webview.cspSource,
    });
  }

  private async handle(message: unknown): Promise<void> {
    const { type, form, focus } = (message ?? {}) as { type?: unknown; form?: unknown; focus?: unknown };
    if (this.creating) return;
    this.form = readNewLibraryForm(form, this.form);
    if (!this.form.ownVarName) this.form.varName = suggestVariableName(this.form.kind, this.form.name);
    if (type === "cancel") this.panel.dispose();
    else if (type === "redraw") this.render(null, typeof focus === "string" ? focus : "name");
    else if (type === "input" && !this.form.ownVarName) await this.panel.webview.postMessage({ type: "suggest", varName: this.form.varName });
    else if (type === "create") await this.create();
  }

  private async create(): Promise<void> {
    this.creating = true;
    try {
      const problem = newLibraryProblem(this.form) ?? (await this.write());
      if (problem !== null) this.render(problem, problem.field);
    } catch (error) {
      log(this.deps.output, `Could not create library ${this.form.varName}`, error);
      this.render({ field: "name", message: `Could not create the library: ${error instanceof Error ? error.message : String(error)}` }, "name");
    } finally {
      this.creating = false;
    }
  }

  private async write(): Promise<NewLibraryProblem | null> {
    const root = this.root();
    if (root === undefined) return { field: "environment", message: "Open a folder first." };
    const { kind, varName, name, description, author, process, aiDescription } = this.form;
    const files = libraryFiles({ kind, root, varName: varName.trim(), displayName: name.trim(), description: description.trim(), authorName: author.trim(), process });
    if (await fileExists(vscode.Uri.file(files.codePath))) return { field: "varName", message: "A library with this variable name already exists in this environment." };
    await writeTextFile(files.metaPath, files.metaText);
    await writeTextFile(files.codePath, files.codeText);
    await noteCreatedScript(files.codePath, this.deps.versions);
    if (aiDescription) await this.deps.aiDescriptions.remember(files.codePath);
    if (author.trim() !== authorName()) await vscode.workspace.getConfiguration("argano.bml").update("authorName", author.trim(), vscode.ConfigurationTarget.Global);
    this.panel.dispose();
    await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(vscode.Uri.file(files.codePath)));
    return null;
  }
}

let open: NewLibraryPage | undefined;

/** Shows the page; there is only one, so pressing the shortcut again never loses what was typed. */
export function newLibrary(deps: NewLibraryDeps, preset?: NewLibraryPreset): void {
  if (open !== undefined) {
    if (preset !== undefined) open.start(preset);
    open.panel.reveal();
    return;
  }
  const panel = vscode.window.createWebviewPanel("argano.bml.newLibrary", "New library", vscode.ViewColumn.Active, PAGE_OPTIONS);
  panel.onDidDispose(() => {
    open = undefined;
  });
  open = new NewLibraryPage(panel, deps, preset);
}
