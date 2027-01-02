// Extension entry point: starts the language server and registers the commands.

import { dirname } from "node:path";
import * as vscode from "vscode";
import { LanguageClient, TransportKind } from "vscode-languageclient/node";
import { hasAccessService, registerAccessService, type AccessService } from "./access-service.ts";
import { registerMyAccess } from "./commands/my-access.ts";
import { knowledgeToolHandlers, registerAiKnowledge, syncAiRulesCommand } from "./ai-setup.ts";
import { agentToolHandlers, registerAiTools } from "./ai-tools.ts";
import { registerClaudeCode, setupClaudeCodeCommand } from "./claude-code.ts";
import { registerOpenCreatedBml } from "./open-created-bml.ts";
import { checkBmlAssociations } from "./association-check.ts";
import { registerBmlTasks } from "./bml-tasks.ts";
import { BmlTreeDataProvider } from "./bml-tree-view.ts";
import { parseSetupRecords, SETUP_RECORD_STATE_KEY } from "../shared/environment-setup.ts";
import { parsePendingSteps, PENDING_STEPS_KEY, withoutPending } from "../shared/pending-steps.ts";
import { tellAboutNestedFolders } from "./nested-folder-notice.ts";
import { registerCommand } from "./register-command.ts";
import { steadyState } from "./steady-state.ts";
import { asStep, stepLock } from "./step-lock.ts";
import type { BmlTreeNode } from "./bml-tree-view.ts";
import { registerMetadataEditor } from "./metadata-editor.ts";
import { saveDocumentAsPdfCommand } from "./commands/document-pdf.ts";
import { openDeveloperDocument } from "./document-rows.ts";
import { DOCUMENT_FOLDER } from "../shared/pathing.ts";
import { createDeveloperDocumentCommand } from "./commands/developer-document.ts";
import { openOnServerCommand } from "./server-link.ts";
import { registerConflicts } from "./commands/conflicts.ts";
import { registerGetLatest } from "./commands/get-latest.ts";
import { ScriptVersions } from "./script-versions.ts";
import { registerCommerceOperations } from "./commands/commerce-operations.ts";
import { registerTasks } from "./commands/tasks.ts";
import { CpqTaskStore } from "./cpq-tasks.ts";
import { TaskCache } from "./task-cache.ts";
import { LIBRARY_USE_REQUEST } from "../shared/library-users.ts";
import type { LibraryUse, LibraryUseParams } from "../shared/library-users.ts";
import type { CommandId } from "../shared/permissions.ts";
import { registerScriptPanel } from "./script-panel.ts";
import { registerLibrarySummaryHover } from "./library-directory.ts";
import { registerOnboarding } from "./onboarding.ts";
import { COMMANDS } from "../shared/quick-fixes.ts";
import { HOVER_COMMANDS, OPEN_SAVED_ATTRIBUTE_COMMAND, OPEN_SCRIPT_LINE_COMMAND } from "../shared/features/hover-commands.ts";
import type { SavedAttributeArg, ScriptLineArg } from "../shared/features/hover-commands.ts";
import { registerTopicsBrowser } from "./topics-tree-view.ts";
import { registerUpdates } from "./update-notice.ts";
import { registerCurrentFileProblems } from "./problems-view.ts";
import { analyzeCodeCommand } from "./commands/analyze-code.ts";
import { generateDataTablesReportCommand } from "./commands/data-tables-report.ts";
import { commentAllPrintsCommand, commentUnusedVariablesCommand, registerCodeActionCommands } from "./commands/code-actions.ts";
import { registerRegenerateCode } from "./commands/regenerate-code.ts";
import { BmlSearches } from "./commands/bml-search.ts";
import { deleteSavedSearch, duplicateSavedSearch, exportSavedSearch, importSavedSearch, renameSavedSearch } from "./commands/saved-searches.ts";
import { SavedSearches } from "./saved-searches-store.ts";
import type { SavedSearch } from "../shared/saved-searches.ts";
import { SelectedScripts } from "./commands/selected-scripts.ts";
import { getAllCodeCommand } from "./commands/get-all-code.ts";
import { getUsersAndGroupsCommand, onDidFindUserChanges } from "./commands/get-users-and-groups.ts";
import { EditUserPages } from "./commands/edit-user.ts";
import { CreateUserPages } from "./commands/create-user.ts";
import { ResetPasswordPages } from "./commands/reset-password.ts";
import type { UserRowArgument } from "./user-page-opener.ts";
import { onDidChangeUser } from "./change-user.ts";
import { deleteUsersAndGroups } from "./commands/delete-users-and-groups.ts";
import { onDidOpenByLink, UserPages } from "./commands/users-and-groups.ts";
import type { UserPagesRow } from "./commands/users-and-groups.ts";
import { downloadEnvironmentCode } from "./commands/download.ts";
import { manageEnvironments } from "./commands/environments.ts";
import { copyRowName, revealScript } from "./commands/explorer-names.ts";
import { ConfigAttributesPages } from "./commands/config-attributes-panel.ts";
import { fetchConfigAttributesCommand } from "./commands/fetch-config-attributes.ts";
import { fetchSystemAttributesCommand } from "./commands/fetch-system-attributes.ts";
import { fetchCommerceAttributeDetailsCommand, fetchCommerceAttributesCommand } from "./commands/fetch-attributes.ts";
import { fetchDataTablesCommand } from "./commands/fetch-data-tables.ts";
import { moveToCpqLibraryCommand } from "./commands/move-library.ts";
import { openDataTableCommand, refreshDataTablePages } from "./commands/open-data-table.ts";
import type { OpenDataTableArgs } from "./commands/open-data-table.ts";
import { registerFunctionDocs } from "./commands/open-function-doc.ts";
import { openSavedAttributeCommand } from "./commands/open-saved-attribute.ts";
import { openScriptLineCommand } from "./commands/open-script-line.ts";
import { registerGuides } from "./commands/guide.ts";
import { includeInChecksCommand, leaveOutOfChecksCommand } from "./commands/left-out.ts";
import type { LeftOutSource } from "./commands/left-out.ts";
import { log } from "./files.ts";
import { personSelector } from "./select-person.ts";
import { selectRow } from "./select-row.ts";
import { compareLibrariesCommand } from "./commands/compare-libraries.ts";
import { deleteEnvironmentFolder } from "./commands/delete-environment-folder.ts";
import { deleteFromSettings } from "./commands/delete-customer.ts";
import type { DeleteDeps } from "./commands/delete-customer.ts";
import { UserReferenceSearches } from "./user-reference-searches.ts";
import { inactiveUserColor, UserRows } from "./users-rows.ts";
import { keepUsersTidy, UsersStore } from "./users-store.ts";
import { registerExplorerGuide } from "./explorer-guide.ts";
import { registerInternalFiles } from "./internal-files.ts";
import { registerGuidesButton } from "./guides-button.ts";
import { registerMetadataButton } from "./metadata-button.ts";
import { registerLegend } from "./commands/legend.ts";
import { registerMetaCommands } from "./commands/meta-commands.ts";
import { registerRenameSecondDeclaration } from "./commands/rename-second-declaration.ts";
import { registerSkippedChecks } from "./commands/skipped-checks.ts";
import { AiDescriptions } from "./ai-description.ts";
import { newWorkspaceScript } from "./script-type-commands.ts";
import { isOpenWorkspacePath } from "../shared/open-workspace.ts";
import { useSelectedProcesses } from "./meta-context.ts";
import { deleteCopyCommand, onDidChangeCopies, registerCpqVersions } from "./open-workspace.ts";
import { editRule, registerSearchResults } from "./script-details.ts";
import { scriptsBelow } from "../shared/all-code-tree.ts";
import { openAttributesPanel, openForReading, refreshAttributesPanel } from "./commands/attributes-panel.ts";
import { newLibrary } from "./commands/new-library.ts";
import { selectOccurrences } from "./commands/select-occurrences.ts";
import { prePublishCheckCommand } from "./commands/pre-publish.ts";
import { insertExample, searchDocs } from "./commands/resources.ts";
import { publishBmlCommand } from "./commands/publish.ts";
import { SHOW_VALIDATION_OUTPUT_CMD, autoValidateBmlFile, registerServerActionButtons, validateAllDirtyCommand, validateBmlCommand, ValidationStatusBar } from "./commands/validate.ts";
import { setCpqRequestLogger } from "./cpq-api.ts";
import { onDidFetch } from "./environment-fetch.ts";
import { EnvironmentService, registerEnvironmentStatusBar } from "./environment-service.ts";
import { registerScriptReview } from "./script-review.ts";
import { registerLanguageStatus } from "./language-status-item.ts";
import { onDidChangeRulesFiles, registerRulesFileWatcher } from "./rules-files.ts";
import { ValidationTracker } from "./validation-tracker.ts";
import { SerialQueue } from "../shared/auto-validate.ts";
import { isBmlPath, isMetaPath } from "../shared/file-kinds.ts";
import { readUserChanges } from "../shared/user-changes.ts";
import type { UserChanges } from "../shared/user-changes.ts";
import { libraryPresetForGroup } from "../shared/new-library.ts";
import type { LibraryGroupNode } from "../shared/new-library.ts";
import { registerActiveEditorSync } from "./active-editor-sync.ts";

let client: LanguageClient | undefined;
let accessService: AccessService | undefined;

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
      synchronize: { fileEvents: vscode.workspace.createFileSystemWatcher("**/{*.bml,*-meta.json,.bmlenv.json,.bmlrules.json,attributes.json,system-attributes.json,attribute-notes.json,configuration-attributes.json,configuration-attribute-uses.json,dataTables.json,all-code-index.json,script-types.json,*-cpq.json,open-workspace,open-workspace/**}"), configurationSection: "argano.bml" },
      initializationOptions: { resourcesPath: context.asAbsolutePath("resources") },
      outputChannel: output,
      markdown: { isTrusted: { enabledCommands: [...HOVER_COMMANDS] } },
    },
  );
  void languageClient.start();
  return languageClient;
}

export function activate(context: vscode.ExtensionContext): void {
  const output = vscode.window.createOutputChannel("Oracle CPQ BML Workbench", { log: true });
  const validateDiagnostics = vscode.languages.createDiagnosticCollection("argano-bml-cpq-validate");
  const validationStatus = new ValidationStatusBar();
  setCpqRequestLogger((line) => output.appendLine(line));
  const environments = new EnvironmentService(context.secrets, output, (key) => parseSetupRecords(steadyState(context.globalState).get(SETUP_RECORD_STATE_KEY))[key]?.processes ?? []);
  stepLock.labelOf = (customer, name) => environments.labelOf(customer, name);
  const validationTracker = new ValidationTracker(context.workspaceState, environments);
  const versions = new ScriptVersions((context.storageUri ?? context.globalStorageUri).fsPath);
  void versions.deleteOldBackups().catch((error: unknown) => log(output, "Deleting old backups failed", error));
  const serverDeps = { service: environments, output, diagnostics: validateDiagnostics, statusBar: validationStatus, tracker: validationTracker, versions };
  const conflictDeps = { service: environments, output, tracker: validationTracker, versions };
  const aiDescriptions = new AiDescriptions(context.workspaceState, context.globalState, output);
  const publishDeps = { ...serverDeps, aiDescriptions };
  const resources = context.asAbsolutePath("resources");
  const languageClient = startLanguageClient(context, output);
  client = languageClient;
  const libraryUse = (params: LibraryUseParams): Promise<LibraryUse> => languageClient.sendRequest<LibraryUse>(LIBRARY_USE_REQUEST, params);
  registerActiveEditorSync(context, client, output);
  registerMetaCommands(context, output, environments);
  registerCodeActionCommands(context, output);
  registerRegenerateCode(context, output, environments);
  registerEnvironmentStatusBar(context, environments);
  registerRulesFileWatcher(context);
  registerLanguageStatus(context, environments, output);
  registerAiKnowledge(context, environments, output);
  registerAiTools(context, serverDeps);
  registerOpenCreatedBml(context, output, versions);
  registerClaudeCode(context, { ...knowledgeToolHandlers(context.asAbsolutePath("resources"), environments), ...agentToolHandlers(serverDeps) }, output, hasAccessService(context));
  const linkDeps = { service: environments, tracker: validationTracker };
  registerGetLatest(context, conflictDeps);
  registerConflicts(context, conflictDeps);
  const taskCache = new TaskCache(context.globalStorageUri.fsPath);
  const tasks = new CpqTaskStore(context.globalState, taskCache, (error) => log(output, "The task cache could not be written", error));
  taskCache.prune().catch((error: unknown) => log(output, "The task cache could not be cleaned up", error));
  const users = new UsersStore<UserChanges>({ service: environments, state: steadyState(context.globalState), output, readSummary: readUserChanges });
  context.subscriptions.push(users);
  void keepUsersTidy(context, users, output);
  const userReferences = new UserReferenceSearches({ service: environments, users, output });
  const userPages = new UserPages({ service: environments, users, references: userReferences, lock: stepLock, output });
  const editPages = new EditUserPages({ service: environments, users, output });
  const createPages = new CreateUserPages({ service: environments, users, output, resources });
  const passwordPages = new ResetPasswordPages({ service: environments, users, output, resources });
  const taskWatcher = registerTasks(context, { service: environments, output, tasks });
  registerCommerceOperations(context, { service: environments, output, tasks });
  registerMetadataEditor(context, output, linkDeps);
  registerScriptPanel(context, output, { ...conflictDeps, libraryUse, reviews: registerScriptReview(context, environments, output) });
  registerOnboarding(context, environments, output);
  registerUpdates(context, output);
  const access = registerAccessService(context, output, environments);
  accessService = access?.service;
  registerMyAccess(context, environments, access);
  void vscode.commands.executeCommand("setContext", "argano.bml.hasAccessService", access !== undefined);
  registerLibrarySummaryHover(context, output);
  registerBmlTasks(context, output);
  registerTopicsBrowser(context, resources, output);
  registerFunctionDocs(context, resources, output);
  registerGuides(context, resources, output);
  registerLegend(context);
  registerSkippedChecks(context, { service: environments, output, server: client });
  registerRenameSecondDeclaration(context, { output, server: client });
  registerCurrentFileProblems(context);
  registerServerActionButtons(context);
  useSelectedProcesses((path) => environments.selectedProcesses(path));
  registerCpqVersions(context);
  registerSearchResults(context);
  // Auto-validate only files the user saves in the editor. A file watcher would also fire for downloads,
  // git checkouts and other bulk writes and send hundreds of requests at once (REVIEW.md B1).
  // Saves are debounced per file and sent through one serial queue, so the server sees one request at a time.
  const autoValidateQueue = new SerialQueue();
  const autoValidateTimers = new Map<string, ReturnType<typeof setTimeout>>();
  const scheduleAutoValidate = (uri: vscode.Uri): void => {
    const key = uri.fsPath;
    const prev = autoValidateTimers.get(key);
    if (prev !== undefined) clearTimeout(prev);
    autoValidateTimers.set(key, setTimeout(() => {
      autoValidateTimers.delete(key);
      autoValidateQueue.enqueue(key, () => autoValidateBmlFile(serverDeps, uri));
    }, 1500));
  };
  context.subscriptions.push(
    vscode.workspace.onDidSaveTextDocument((document) => {
      if (document.uri.scheme === "file" && isBmlPath(document.uri.fsPath)) scheduleAutoValidate(document.uri);
    }),
    { dispose: () => autoValidateTimers.forEach((timer) => clearTimeout(timer)) },
  );
  void checkBmlAssociations(output);
  const savedSearches = new SavedSearches(steadyState(context.globalState));
  const searches = new BmlSearches(environments, output, steadyState(context.globalState), savedSearches);
  const configPages = new ConfigAttributesPages(environments, output);
  const treeProvider = new BmlTreeDataProvider(environments, output, resources, validationTracker, tasks, searches, versions, new UserRows({ service: environments, users, references: userReferences }));
  if (access !== undefined) {
    treeProvider.showMessages(() => access.messages.open());
    context.subscriptions.push(access.messages.onDidChange(() => treeProvider.refresh({ keepCounts: true })));
  }
  const selectedScripts = new SelectedScripts(environments, searches, (node) => treeProvider.getChildren(node), output);
  const explorer = vscode.window.createTreeView("argano.bml.explorer", { treeDataProvider: treeProvider, canSelectMany: true });
  const tellAboutNested = (): void => void tellAboutNestedFolders(environments, steadyState(context.globalState));
  tellAboutNested();
  context.subscriptions.push(vscode.workspace.onDidChangeWorkspaceFolders(tellAboutNested));
  registerExplorerGuide(context, { service: environments, state: steadyState(context.globalState), explorer });
  registerInternalFiles(context, output);
  registerGuidesButton(context);
  registerMetadataButton(context);
  context.subscriptions.push(
    searches,
    savedSearches,
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration("argano.bml.globalWorkspace")) treeProvider.refresh({ keepCounts: true });
    }),
  );
  let countsChanged = false;
  let treeTimer: ReturnType<typeof setTimeout> | undefined;
  const refreshTreeSoon = (): void => {
    if (treeTimer !== undefined) clearTimeout(treeTimer);
    treeTimer = setTimeout(() => {
      if (countsChanged) searches.forgetVersions();
      treeProvider.refresh({ keepCounts: !countsChanged });
      countsChanged = false;
    }, 200);
  };
  // After a save, a download or a change outside the editor. Typing only paints the rows again.
  const recountTreeSoon = (): void => {
    countsChanged = true;
    refreshTreeSoon();
  };
  // Only repaints the Script status after changes made outside the editor, such as by an AI assistant or git. It never validates (REVIEW.md B1).
  const scriptWatcher = vscode.workspace.createFileSystemWatcher("**/{*.bml,*-meta.json}");
  const documentWatcher = vscode.workspace.createFileSystemWatcher(`**/${DOCUMENT_FOLDER}/**/*.md`, false, true);
  const repaint = (uri: vscode.Uri): void => {
    validationTracker.notifyFileChanged(uri.fsPath);
    recountTreeSoon();
  };
  context.subscriptions.push(
    output,
    validateDiagnostics,
    validationStatus,
    validationTracker,
    explorer,
    documentWatcher,
    documentWatcher.onDidCreate(refreshTreeSoon),
    documentWatcher.onDidDelete(refreshTreeSoon),
    registerCommand("argano.bml.refreshExplorer", () => {
      searches.forgetVersions();
      treeProvider.refresh();
    }),
    registerCommand("argano.bml.openInExplorer", async (uri: vscode.Uri) => {
      await vscode.commands.executeCommand("argano.bml.openExplorerScript", uri);
      // The script is open already, so a row that cannot be selected is no reason for an error message.
      if (!(await selectRow(explorer, () => treeProvider.rowOf(uri.fsPath)))) log(output, `The Explorer has no row to select for ${uri.fsPath}`);
    }),
    registerCommand("argano.bml.openLocalVersion", ({ customerName, environmentName, resultIndex }: BmlTreeNode) => {
      if (customerName !== undefined && environmentName !== undefined && resultIndex !== undefined) return searches.openResult(customerName, environmentName, resultIndex, "local");
    }),
    registerCommand("argano.bml.compareLibraries", (row?: BmlTreeNode) => compareLibrariesCommand({ service: environments, statuses: validationTracker, state: steadyState(context.globalState) }, row)),
    // Every status change also refreshes the tree.
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (!e.affectsConfiguration("argano.bml.customers")) return;
      validationTracker.notifyAllChanged();
      recountTreeSoon();
    }),
    validationTracker.onDidChangeRecords(recountTreeSoon),
    versions,
    versions.onDidChange(refreshTreeSoon),
    registerCommand("argano.bml.deleteModifications", (source?: vscode.Uri | { path?: string }) => deleteCopyCommand(source, output)),
    registerCommand("argano.bml.deleteWorkspaceScript", (source?: vscode.Uri | { path?: string }) => deleteCopyCommand(source, output)),
    tasks,
    tasks.onDidChange(refreshTreeSoon),
    taskWatcher.onDidChange(refreshTreeSoon),
    onDidChangeRulesFiles(() => {
      treeProvider.forgetRules();
      refreshTreeSoon();
    }),
    vscode.languages.onDidChangeDiagnostics(refreshTreeSoon),
    validationTracker.onDidChangeFileDecorations(refreshTreeSoon),
    { dispose: () => clearTimeout(treeTimer) },
    scriptWatcher,
    scriptWatcher.onDidCreate(repaint),
    scriptWatcher.onDidChange(repaint),
    scriptWatcher.onDidDelete(repaint),
    vscode.window.registerFileDecorationProvider(validationTracker),
    vscode.languages.registerCodeLensProvider({ language: "bml" }, validationTracker),
    vscode.workspace.onDidChangeTextDocument((event) => {
      if (isBmlPath(event.document.uri.fsPath)) {
        validateDiagnostics.delete(event.document.uri);
        validationStatus.clearFor(event.document.uri.fsPath);
      }
      validationTracker.notifyFileChanged(event.document.uri.fsPath);
    }),
    vscode.workspace.onDidSaveTextDocument((document) => {
      validationTracker.notifyFileChanged(document.uri.fsPath);
      if (isBmlPath(document.uri.fsPath) || isMetaPath(document.uri.fsPath)) recountTreeSoon();
    }),
    registerCommand(SHOW_VALIDATION_OUTPUT_CMD, () => output.show(true)),
    registerCommand("argano.bml.newLibrary", (node?: LibraryGroupNode) => newLibrary({ service: environments, output, aiDescriptions, versions }, libraryPresetForGroup(node))),
    registerCommand("argano.bml.selectOccurrences", () => selectOccurrences()),
    registerCommand("argano.bml.manageEnvironments", (row?: { customerName?: string; environmentName?: string }) => manageEnvironments(context, environments, output, row)),
    registerCommand("argano.bml.copyVariableName", copyRowName),
    registerCommand("argano.bml.copyName", copyRowName),
    registerCommand("argano.bml.revealScript", revealScript),
    // What the user sees after a fetch, in one place: the steps only save files.
    userReferences,
    userPages,
    editPages,
    createPages,
    passwordPages,
    onDidChangeUser(({ place, isRenamed }) => {
      if (isRenamed) void userReferences.start(place);
    }),
    registerCommand("argano.bml.editUser", (row?: UserRowArgument) => editPages.show(row)),
    registerCommand("argano.bml.createSimilarUser", (row?: UserRowArgument) => createPages.show(row)),
    registerCommand("argano.bml.resetUserPassword", (row?: UserRowArgument) => passwordPages.show(row)),
    registerCommand("argano.bml.inactivateUser", (row?: UserRowArgument) => userPages.changeStatus(row, false)),
    registerCommand("argano.bml.activateUser", (row?: UserRowArgument) => userPages.changeStatus(row, true)),
    users.onDidChange(refreshTreeSoon),
    userReferences.onDidChange(refreshTreeSoon),
    onDidOpenByLink(personSelector(explorer, treeProvider, environments, output)),
    vscode.window.registerFileDecorationProvider(inactiveUserColor),
    registerCommand("argano.bml.deleteUsersAndGroups", (row?: BmlTreeNode) => deleteUsersAndGroups({ service: environments, users, lock: stepLock, output }, row)),
    onDidFindUserChanges((place) => void userPages.show({ customerName: place.customer, environmentName: place.environment, target: { tab: "changes" } })),
    registerCommand("argano.bml.showUsersAndGroups", async (row?: UserPagesRow) => userPages.show(row)),
    onDidFetch(({ step, root }) => {
      if (step === "downloadEnvironment" || step === "getAllCode") searches.forgetVersions();
      treeProvider.refresh();
      if (step === "fetchConfigAttributes") configPages.refresh();
      if (step === "fetchSystemAttributes" || step === "fetchAttributes" || step === "fetchAttributeDetails") void refreshAttributesPanel();
      if (step === "fetchDataTables" || step === "downloadEnvironment") refreshDataTablePages(root, step === "fetchDataTables");
      if (step === "getUsersAndGroups" || step === "downloadEnvironment" || step === "getAllCode") void userReferences.startIn(root);
    }),
    registerCommand("argano.bml.downloadEnvironment", asStep("downloadEnvironment", async (preselected, options) => downloadEnvironmentCode(environments, output, conflictDeps, preselected, options))),
    registerCommand("argano.bml.getAllCode", asStep("getAllCode", async (source, options) => getAllCodeCommand(environments, output, source, options))),
    stepLock,
    stepLock.onDidSucceed(({ action, place }) => {
      const state = steadyState(context.globalState);
      void state.update(PENDING_STEPS_KEY, withoutPending(parsePendingSteps(state.get(PENDING_STEPS_KEY)), place, action));
    }),
    ...([
      ["argano.bml.deleteEnvironmentFolder", deleteEnvironmentFolder],
      ["argano.bml.deleteEnvironment", (deps, row) => deleteFromSettings(deps, { customerName: row?.customerName, environmentName: row?.environmentName ?? "" })],
      ["argano.bml.deleteCustomer", (deps, row) => deleteFromSettings(deps, { customerName: row?.customerName })],
    ] satisfies [CommandId, (deps: DeleteDeps, row?: BmlTreeNode) => Promise<boolean>][]).map(([id, run]) =>
      registerCommand(id, async (row?: BmlTreeNode) => {
        const forgetTasks = (customer: string, environment: string): Promise<void> => {
          taskWatcher.stopAll(customer, environment);
          return tasks.forget(customer, environment);
        };
        const ok = await run({ service: environments, tracker: validationTracker, versions, users, state: steadyState(context.globalState), lock: stepLock, output, forgetTasks }, row);
        if (!ok) return false;
        // The customer is gone, and its searches with it.
        if (row?.customerName !== undefined && !environments.customers().some(({ name }) => name === row.customerName)) await savedSearches.forget(row.customerName);
        searches.forgetVersions();
        treeProvider.refresh();
        return true;
      }),
    ),
    registerCommand("argano.bml.openDownloadedLibrary", (row?: BmlTreeNode) => {
      const library = row?.path === undefined ? undefined : treeProvider.downloadedMark(row.path)?.library;
      if (library) return vscode.commands.executeCommand("argano.bml.openInExplorer", vscode.Uri.file(library.path));
    }),
    registerCommand("argano.bml.describeCopy", (uri: vscode.Uri) => aiDescriptions.describe(uri.fsPath)),
    onDidChangeCopies(() => {
      searches.forgetVersions();
      treeProvider.refresh({ keepCounts: true });
    }),
    // The row of a copy says whether it was changed.
    vscode.workspace.onDidSaveTextDocument(({ uri }) => isOpenWorkspacePath(uri.fsPath) && treeProvider.refresh({ keepCounts: true })),
    registerCommand("argano.bml.compareSelected", (row?: BmlTreeNode, rows?: BmlTreeNode[]) => selectedScripts.compare(row, rows)),
    registerCommand("argano.bml.compareScripts", (row?: BmlTreeNode) => selectedScripts.compareFolder(row)),
    registerCommand("argano.bml.editRule", async (row?: BmlTreeNode) => {
      if (row?.path !== undefined && row.allCode !== undefined) await editRule(dirname(row.path), scriptsBelow(row.allCode), output);
    }),
    registerCommand("argano.bml.exportZip", (row?: BmlTreeNode, rows?: BmlTreeNode[]) => selectedScripts.exportZip(row, rows)),
    registerCommand("argano.bml.searchCode", (source?: unknown) => searches.run(source)),
    registerCommand("argano.bml.newWorkspaceScript", (node?: BmlTreeNode) => {
      if (node?.path === undefined) return false;
      return newWorkspaceScript(dirname(node.path), environments.selectedProcesses(node.path), output);
    }),
    searches.onDidSearch(() => treeProvider.refresh({ keepCounts: true })),
    savedSearches.onDidChange(() => treeProvider.refresh({ keepCounts: true })),
    registerCommand("argano.bml.openSavedSearch", ({ customerName, environmentName, savedId }: BmlTreeNode) => {
      if (customerName !== undefined && environmentName !== undefined && savedId !== undefined) return searches.runSaved(customerName, environmentName, savedId);
    }),
    registerCommand("argano.bml.importSavedSearch", async (row?: BmlTreeNode) => {
      if (row?.customerName !== undefined) await importSavedSearch(savedSearches, row.customerName);
    }),
    ...([
      ["argano.bml.renameSavedSearch", renameSavedSearch],
      ["argano.bml.duplicateSavedSearch", duplicateSavedSearch],
      ["argano.bml.exportSavedSearch", (_store, _customer, search) => exportSavedSearch(search)],
      ["argano.bml.deleteSavedSearch", deleteSavedSearch],
    ] satisfies [CommandId, (store: SavedSearches, customer: string, search: SavedSearch) => Promise<void>][]).map(([id, run]) =>
      registerCommand(id, async (row?: BmlTreeNode) => {
        const search = row?.customerName === undefined ? undefined : savedSearches.find(row.customerName, row.savedId);
        if (row?.customerName !== undefined && search !== undefined) await run(savedSearches, row.customerName, search);
      }),
    ),
    registerCommand("argano.bml.openSearchResult", ({ customerName, environmentName, resultIndex, side }: BmlTreeNode) => {
      if (customerName !== undefined && environmentName !== undefined && resultIndex !== undefined) return searches.openResult(customerName, environmentName, resultIndex, side);
    }),
    configPages,
    registerCommand("argano.bml.openConfigAttributes", (row?: BmlTreeNode) => configPages.open(row)),
    registerCommand("argano.bml.fetchConfigAttributes", asStep("fetchConfigAttributes", async (source, options) => fetchConfigAttributesCommand(environments, output, source, options))),
    registerCommand("argano.bml.fetchSystemAttributes", asStep("fetchSystemAttributes", async (preselected, options) => fetchSystemAttributesCommand(environments, output, preselected, options))),
    registerCommand("argano.bml.fetchCommerceAttributes", asStep("fetchAttributes", async (preselected, options) => fetchCommerceAttributesCommand(environments, output, preselected, options))),
    registerCommand("argano.bml.fetchAttributeDetails", asStep("fetchAttributeDetails", async (preselected, options) => fetchCommerceAttributeDetailsCommand(environments, output, preselected, options))),
    registerCommand(OPEN_SAVED_ATTRIBUTE_COMMAND, (arg?: Partial<SavedAttributeArg>) => openSavedAttributeCommand(environments, output, arg)),
    registerCommand(OPEN_SCRIPT_LINE_COMMAND, (arg?: Partial<ScriptLineArg>) => openScriptLineCommand(output, arg)),
    registerCommand("argano.bml.openAttributesPanel", (node?: BmlTreeNode) => openAttributesPanel(environments, output, node)),
    registerCommand("argano.bml.openGeneratedFile", openForReading),
    registerCommand("argano.bml.toggleAttributesSort", () => treeProvider.toggleAttributesSort()),
    registerCommand("argano.bml.fetchDataTables", asStep("fetchDataTables", async (preselected, options) => fetchDataTablesCommand(environments, output, preselected, options))),
    registerCommand("argano.bml.openDataTable", (args: OpenDataTableArgs) => openDataTableCommand(environments, output, args, () => treeProvider.refresh())),
    registerCommand("argano.bml.generateDataTablesReport", async (node?: { customerName?: string; environmentName?: string }) => {
      const preselected = node?.customerName && node?.environmentName
        ? { customer: node.customerName, environmentName: node.environmentName }
        : undefined;
      await generateDataTablesReportCommand(environments, output, preselected);
      // The report can save new record counts and a new scan.
      treeProvider.refresh();
    }),
    registerCommand("argano.bml.moveToLibrary", (uri?: vscode.Uri) => moveToCpqLibraryCommand(versions, environments, output, uri)),
    registerCommand("argano.bml.analyzeCode", asStep("analyzeCode", async (preselected) => {
      const ok = await analyzeCodeCommand(environments, output, preselected);
      if (ok) configPages.refresh();
      treeProvider.refresh();
      await refreshAttributesPanel();
      return ok;
    })),
    registerCommand("argano.bml.getUsersAndGroups", asStep("getUsersAndGroups", async (preselected, options) => getUsersAndGroupsCommand({ service: environments, output, users, state: steadyState(context.globalState) }, preselected, options))),
    registerCommand("argano.bml.syncAiRules", () => syncAiRulesCommand(context, output)),
    registerCommand("argano.bml.setupClaudeCode", () => setupClaudeCodeCommand(context, output, hasAccessService(context))),
    registerCommand("argano.bml.validateOnServer", (uri?: vscode.Uri) => validateBmlCommand(serverDeps, uri)),
    registerCommand("argano.bml.saveToServer", (uri?: vscode.Uri) => publishBmlCommand("save", publishDeps, uri)),
    registerCommand("argano.bml.deployToServer", (uri?: vscode.Uri) => publishBmlCommand("deploy", publishDeps, uri)),
    registerCommand("argano.bml.createDeveloperDocument", (source?: vscode.Uri | { path?: string }) => createDeveloperDocumentCommand({ service: environments, output, state: context.globalState, libraryUse }, source)),
    registerCommand("argano.bml.openDeveloperDocument", openDeveloperDocument),
    registerCommand("argano.bml.saveDocumentAsPdf", (source?: vscode.Uri | { path?: string }) => saveDocumentAsPdfCommand({ service: environments, output }, source)),
    registerCommand("argano.bml.openOnServer", (source?: vscode.Uri | { path?: string }) => openOnServerCommand(linkDeps, source)),
    registerCommand("argano.bml.validateAllDirty", () => validateAllDirtyCommand(serverDeps)),
    registerCommand("argano.bml.prePublishCheck", (uri?: vscode.Uri) => prePublishCheckCommand(environments, output, validationTracker, uri)),
    registerCommand(COMMANDS.leaveOutOfChecks, (source?: LeftOutSource) => leaveOutOfChecksCommand(environments, output, source)),
    registerCommand(COMMANDS.includeInChecks, (source?: LeftOutSource) => includeInChecksCommand(output, source)),
    registerCommand("argano.bml.commentAllPrints", (uri?: vscode.Uri) => commentAllPrintsCommand(environments, output, uri)),
    registerCommand("argano.bml.commentUnusedVariables", (uri?: vscode.Uri) => commentUnusedVariablesCommand(output, uri)),
    registerCommand("argano.bml.insertExample", () => insertExample(resources, output)),
    registerCommand("argano.bml.searchDocs", () => searchDocs(resources, output)),
  );
}

export async function deactivate(): Promise<void> {
  await Promise.all([client?.stop(), accessService?.close()]);
}
