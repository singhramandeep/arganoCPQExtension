// Extension entry point: starts the language server and registers the commands.

import * as vscode from "vscode";
import { LanguageClient, TransportKind } from "vscode-languageclient/node";
import { registerAiKnowledge, syncAiRulesCommand } from "./ai-setup.ts";
import { checkBmlAssociations } from "./association-check.ts";
import { registerBmlTasks } from "./bml-tasks.ts";
import { BmlTreeDataProvider } from "./bml-tree-view.ts";
import { registerMetadataEditor } from "./metadata-editor.ts";
import { registerMetadataPanel } from "./metadata-panel.ts";
import { registerLibrarySummaryHover } from "./library-directory.ts";
import { registerOnboarding } from "./onboarding.ts";
import { registerTopicsBrowser } from "./topics-tree-view.ts";
import { analyzeCodeCommand } from "./commands/analyze-code.ts";
import { commentAllPrintsCommand, registerCodeActionCommands } from "./commands/code-actions.ts";
import { downloadEnvironmentCode } from "./commands/download.ts";
import { manageEnvironments } from "./commands/environments.ts";
import { fetchCommerceAttributeDetailsCommand, fetchCommerceAttributesCommand } from "./commands/fetch-attributes.ts";
import { fetchDataTablesCommand } from "./commands/fetch-data-tables.ts";
import { moveToCpqLibraryCommand } from "./commands/move-library.ts";
import { openDataTableCommand } from "./commands/open-data-table.ts";
import type { OpenDataTableArgs } from "./commands/open-data-table.ts";
import { openUserGuide } from "./commands/guide.ts";
import { registerMetaCommands } from "./commands/meta-commands.ts";
import { newLibrary } from "./commands/new-library.ts";
import { prePublishCheckCommand } from "./commands/pre-publish.ts";
import { insertExample, searchDocs } from "./commands/resources.ts";
import { publishBmlCommand } from "./commands/publish.ts";
import { SHOW_VALIDATION_OUTPUT_CMD, autoValidateBmlFile, registerServerActionButtons, validateAllDirtyCommand, validateBmlCommand, ValidationStatusBar } from "./commands/validate.ts";
import type { SelectedEnvironment } from "./commands/download.ts";
import { EnvironmentService, registerEnvironmentStatusBar } from "./environment-service.ts";
import { registerLanguageStatus } from "./language-status-item.ts";
import { ValidationTracker } from "./validation-tracker.ts";

let client: LanguageClient | undefined;

/** Commands that hover links may run. */
const HOVER_COMMANDS = ["argano.bml.fetchDataTables", "argano.bml.fetchCommerceAttributes", "argano.bml.addAttributeToMeta"];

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
      synchronize: { fileEvents: vscode.workspace.createFileSystemWatcher("**/{*.bml,*-meta.json,.bmlenv.json,.bmlrules.json,attributes.json,dataTables.json}"), configurationSection: "argano.bml" },
      initializationOptions: { resourcesPath: context.asAbsolutePath("resources") },
      outputChannel: output,
      markdown: { isTrusted: { enabledCommands: HOVER_COMMANDS } },
    },
  );
  void languageClient.start();
  return languageClient;
}

export function activate(context: vscode.ExtensionContext): void {
  const output = vscode.window.createOutputChannel("Argano BML", { log: true });
  const validateDiagnostics = vscode.languages.createDiagnosticCollection("argano-bml-cpq-validate");
  const validationStatus = new ValidationStatusBar();
  const validationTracker = new ValidationTracker(context.workspaceState);
  const environments = new EnvironmentService(context.secrets, output);
  const serverDeps = { service: environments, output, diagnostics: validateDiagnostics, statusBar: validationStatus, tracker: validationTracker };
  const resources = context.asAbsolutePath("resources");
  client = startLanguageClient(context, output);
  registerMetaCommands(context, output);
  registerCodeActionCommands(context, output);
  registerEnvironmentStatusBar(context, environments);
  registerLanguageStatus(context, environments);
  registerAiKnowledge(context, output);
  registerMetadataEditor(context, output);
  registerMetadataPanel(context, output);
  registerOnboarding(context, environments, output);
  registerLibrarySummaryHover(context);
  registerBmlTasks(context, output);
  registerTopicsBrowser(context, resources, output);
  registerServerActionButtons(context);
  const autoValidateTimers = new Map<string, ReturnType<typeof setTimeout>>();
  const scheduleAutoValidate = (uri: vscode.Uri): void => {
    const key = uri.fsPath;
    const prev = autoValidateTimers.get(key);
    if (prev !== undefined) clearTimeout(prev);
    autoValidateTimers.set(key, setTimeout(() => {
      autoValidateTimers.delete(key);
      void autoValidateBmlFile(serverDeps, uri);
    }, 1500));
  };
  const bmlWatcher = vscode.workspace.createFileSystemWatcher("**/*.bml");
  context.subscriptions.push(
    bmlWatcher,
    bmlWatcher.onDidCreate(scheduleAutoValidate),
    bmlWatcher.onDidChange(scheduleAutoValidate),
  );
  void checkBmlAssociations(output);
  const treeProvider = new BmlTreeDataProvider(environments, output);
  context.subscriptions.push(
    output,
    validateDiagnostics,
    validationStatus,
    validationTracker,
    vscode.window.registerTreeDataProvider("argano.bml.explorer", treeProvider),
    vscode.commands.registerCommand("argano.bml.refreshExplorer", () => treeProvider.refresh()),
    vscode.window.registerFileDecorationProvider(validationTracker),
    vscode.languages.registerCodeLensProvider({ language: "bml" }, validationTracker),
    vscode.workspace.onDidChangeTextDocument((event) => {
      if (event.document.uri.fsPath.endsWith(".bml")) {
        validateDiagnostics.delete(event.document.uri);
        validationStatus.clearFor(event.document.uri.fsPath);
      }
      validationTracker.notifyFileChanged(event.document.uri.fsPath);
    }),
    vscode.workspace.onDidSaveTextDocument((document) => {
      validationTracker.notifyFileChanged(document.uri.fsPath);
    }),
    vscode.commands.registerCommand(SHOW_VALIDATION_OUTPUT_CMD, () => output.show(true)),
    vscode.commands.registerCommand("argano.bml.newLibrary", () => newLibrary(environments, output)),
    vscode.commands.registerCommand("argano.bml.manageEnvironments", () => manageEnvironments(context, environments, output)),
    vscode.commands.registerCommand("argano.bml.downloadEnvironment", (preselected?: SelectedEnvironment) => downloadEnvironmentCode(environments, output, preselected, validationTracker)),
    vscode.commands.registerCommand("argano.bml.fetchCommerceAttributes", async (preselected?: SelectedEnvironment) => {
      await fetchCommerceAttributesCommand(environments, output, preselected);
      treeProvider.refresh();
    }),
    vscode.commands.registerCommand("argano.bml.fetchAttributeDetails", async (preselected?: SelectedEnvironment) => {
      await fetchCommerceAttributeDetailsCommand(environments, output, preselected);
      treeProvider.refresh();
    }),
    vscode.commands.registerCommand("argano.bml.toggleAttributesSort", () => treeProvider.toggleAttributesSort()),
    vscode.commands.registerCommand("argano.bml.fetchDataTables", async (preselected?: SelectedEnvironment) => {
      await fetchDataTablesCommand(environments, output, preselected);
      treeProvider.refresh();
    }),
    vscode.commands.registerCommand("argano.bml.openDataTable", (args: OpenDataTableArgs) => openDataTableCommand(environments, output, args)),
    vscode.commands.registerCommand("argano.bml.moveToLibrary", (uri?: vscode.Uri) => moveToCpqLibraryCommand(environments, output, uri)),
    vscode.commands.registerCommand("argano.bml.analyzeCode", (preselected?: SelectedEnvironment) => analyzeCodeCommand(environments, output, preselected)),
    vscode.commands.registerCommand("argano.bml.syncAiRules", () => syncAiRulesCommand(context, output)),
    vscode.commands.registerCommand("argano.bml.validateOnServer", (uri?: vscode.Uri) => validateBmlCommand(serverDeps, uri)),
    vscode.commands.registerCommand("argano.bml.saveToServer", (uri?: vscode.Uri) => publishBmlCommand("save", serverDeps, uri)),
    vscode.commands.registerCommand("argano.bml.deployToServer", (uri?: vscode.Uri) => publishBmlCommand("deploy", serverDeps, uri)),
    vscode.commands.registerCommand("argano.bml.validateAllDirty", () => validateAllDirtyCommand(serverDeps)),
    vscode.commands.registerCommand("argano.bml.prePublishCheck", () => prePublishCheckCommand(output, validationTracker)),
    vscode.commands.registerCommand("argano.bml.commentAllPrints", () => commentAllPrintsCommand(output)),
    vscode.commands.registerCommand("argano.bml.insertExample", () => insertExample(resources, output)),
    vscode.commands.registerCommand("argano.bml.searchDocs", () => searchDocs(resources, output)),
    vscode.commands.registerCommand("argano.bml.openUserGuide", () => openUserGuide(context, output)),
  );
}

export async function deactivate(): Promise<void> {
  await client?.stop();
}
