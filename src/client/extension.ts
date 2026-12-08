// Extension entry point: starts the language server and registers the commands.

import * as vscode from "vscode";
import { LanguageClient, TransportKind } from "vscode-languageclient/node";
import { registerAiKnowledge } from "./ai-setup.ts";
import { analyzeCodeCommand } from "./commands/analyze-code.ts";
import { downloadEnvironmentCode } from "./commands/download.ts";
import { manageEnvironments } from "./commands/environments.ts";
import { fetchCommerceAttributesCommand } from "./commands/fetch-attributes.ts";
import { openUserGuide } from "./commands/guide.ts";
import { registerMetaCommands } from "./commands/meta-commands.ts";
import { newLibrary } from "./commands/new-library.ts";
import { insertExample, searchDocs } from "./commands/resources.ts";
import { validateBmlCommand } from "./commands/validate.ts";
import { EnvironmentService, registerEnvironmentStatusBar } from "./environment-service.ts";

let client: LanguageClient | undefined;

function startLanguageClient(context: vscode.ExtensionContext, output: vscode.LogOutputChannel): LanguageClient {
  const module = context.asAbsolutePath("dist/server.cjs");
  const languageClient = new LanguageClient(
    "argano-bml",
    "BML Language Server",
    {
      run: { module, transport: TransportKind.ipc },
      debug: { module, transport: TransportKind.ipc, options: { execArgv: ["--nolazy", "--inspect=6009"] } },
    },
    {
      documentSelector: [{ language: "bml" }],
      synchronize: { fileEvents: vscode.workspace.createFileSystemWatcher("**/{*.bml,*-meta.json,.bmlenv.json}"), configurationSection: "argano.bml" },
      initializationOptions: { resourcesPath: context.asAbsolutePath("resources") },
      outputChannel: output,
    },
  );
  void languageClient.start();
  return languageClient;
}

export function activate(context: vscode.ExtensionContext): void {
  const output = vscode.window.createOutputChannel("Argano BML", { log: true });
  const validateDiagnostics = vscode.languages.createDiagnosticCollection("argano-bml-cpq-validate");
  const environments = new EnvironmentService(context.secrets, output);
  const resources = context.asAbsolutePath("resources");
  client = startLanguageClient(context, output);
  registerMetaCommands(context, output);
  registerEnvironmentStatusBar(context, environments);
  registerAiKnowledge(context, output);
  context.subscriptions.push(
    output,
    validateDiagnostics,
    vscode.commands.registerCommand("argano.bml.newLibrary", () => newLibrary(environments, output)),
    vscode.commands.registerCommand("argano.bml.manageEnvironments", () => manageEnvironments(context, environments, output)),
    vscode.commands.registerCommand("argano.bml.downloadEnvironment", () => downloadEnvironmentCode(environments, output)),
    vscode.commands.registerCommand("argano.bml.fetchCommerceAttributes", () => fetchCommerceAttributesCommand(environments, output)),
    vscode.commands.registerCommand("argano.bml.analyzeCode", () => analyzeCodeCommand(environments, output)),
    vscode.commands.registerCommand("argano.bml.validateOnServer", (uri?: vscode.Uri) => validateBmlCommand(environments, output, validateDiagnostics, uri)),
    vscode.commands.registerCommand("argano.bml.insertExample", () => insertExample(resources, output)),
    vscode.commands.registerCommand("argano.bml.searchDocs", () => searchDocs(resources, output)),
    vscode.commands.registerCommand("argano.bml.openUserGuide", () => openUserGuide(context, output)),
  );
}

export async function deactivate(): Promise<void> {
  await client?.stop();
}
