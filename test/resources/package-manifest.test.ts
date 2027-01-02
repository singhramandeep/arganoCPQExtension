import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { posix } from "node:path";
import { fileURLToPath } from "node:url";
import { INTERNAL_FILES } from "../../src/shared/internal-files.ts";
import { isDocumentPath } from "../../src/shared/developer-document.ts";
import { DEFAULT_OPTIONS, readDiagnosticOptions } from "../../src/shared/options.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));
const readJson = (relative: string): any => JSON.parse(readFileSync(new URL(`../../${relative}`, import.meta.url), "utf8"));
const manifest = readJson("package.json");

/** VS Code knows an extension by publisher and name. With another ID people would have two copies, and lose their passwords. */
test("the manifest has the confirmed identity", () => {
  assert.equal(manifest.name, "argano-oracle-cpq-bml");
  assert.equal(manifest.displayName, "Oracle CPQ BML Workbench");
  assert.equal(manifest.publisher, "argano");
  assert.equal(manifest.license, "UNLICENSED");
  assert.equal(manifest.author.name, "Ramandeep Singh");
});

test("every file the manifest points at exists", () => {
  const { contributes } = manifest;
  const iconPaths = contributes.languages.flatMap((l: { icon?: { light: string; dark: string } }) =>
    l.icon ? [l.icon.light, l.icon.dark] : [],
  );
  const paths = [
    contributes.languages[0].configuration,
    ...iconPaths,
    ...contributes.grammars.map((g: { path: string }) => g.path),
    ...contributes.snippets.map((s: { path: string }) => s.path),
  ];
  assert.equal(iconPaths.length, 4, "bml and bml-meta should each contribute light and dark icons");
  for (const path of paths) assert.ok(existsSync(`${root}${path}`), `${path} is missing`);
});

test("settings in the manifest match the options the server reads", () => {
  const props = manifest.contributes.configuration.properties;
  const raw = {
    commerceUndefinedAttributes: props["argano.bml.diagnostics.commerceUndefinedAttributes"].default,
    undefinedVariablesWithoutMetadata: props["argano.bml.diagnostics.undefinedVariablesWithoutMetadata"].default,
    undocumentedSyntax: props["argano.bml.diagnostics.undocumentedSyntax"].default,
    undocumentedSyntaxSeverity: props["argano.bml.diagnostics.undocumentedSyntaxSeverity"].default,
    standards: {
      unusedVariable: props["argano.bml.diagnostics.standards.unusedVariable"].default,
      unreachableCode: props["argano.bml.diagnostics.standards.unreachableCode"].default,
      deprecatedFunction: props["argano.bml.diagnostics.standards.deprecatedFunction"].default,
      printStatement: props["argano.bml.diagnostics.standards.printStatement"].default,
      duplicateDeclaration: props["argano.bml.diagnostics.standards.duplicateDeclaration"].default,
    },
  };
  assert.deepEqual(readDiagnosticOptions(raw), DEFAULT_OPTIONS);
  assert.equal(props["argano.bml.customers"].scope, "application");
});

test("every contributed command has the BML category and is implemented", () => {
  const files = ["client/extension.ts", "client/commands/meta-commands.ts", "client/commands/guide.ts", "client/commands/legend.ts", "client/commands/my-access.ts", "client/commands/tasks.ts", "client/commands/conflicts.ts", "client/commands/commerce-operations.ts", "client/commands/regenerate-code.ts", "client/commands/skipped-checks.ts", "client/metadata-editor.ts", "client/script-panel.ts", "client/internal-files.ts", "client/explorer-guide.ts", "client/onboarding.ts", "client/update-notice.ts", "client/topics-tree-view.ts", "client/script-review.ts", "shared/quick-fixes.ts", "shared/features/hover-commands.ts"];
  const source = files.map((f) => readFileSync(`${root}src/${f}`, "utf8")).join("\n");
  for (const command of manifest.contributes.commands) {
    assert.equal(command.category, "BML");
    assert.ok(source.includes(`"${command.command}"`), `${command.command} is not registered`);
  }
});

test("the command palette hides exactly the agreed commands and keeps them registered", () => {
  const hidden = manifest.contributes.menus.commandPalette
    .filter((m: { when?: string }) => m.when === "false")
    .map((m: { command: string }) => m.command)
    .sort();
  assert.deepEqual(hidden, [
    "argano.bml.activateUser",
    "argano.bml.analyzeCode",
    "argano.bml.compareLibraries",
    "argano.bml.compareScripts",
    "argano.bml.compareSelected",
    "argano.bml.convertSelectionToStringBuilder",
    "argano.bml.copyName",
    "argano.bml.copyVariableName",
    "argano.bml.createSimilarUser",
    "argano.bml.deleteCustomer",
    "argano.bml.deleteEnvironment",
    "argano.bml.deleteEnvironmentFolder",
    "argano.bml.deleteModifications",
    "argano.bml.deleteSavedSearch",
    "argano.bml.deleteUsersAndGroups",
    "argano.bml.deleteWorkspaceScript",
    "argano.bml.deployProcess",
    "argano.bml.deployToServer",
    "argano.bml.downloadEnvironment",
    "argano.bml.duplicateSavedSearch",
    "argano.bml.editRule",
    "argano.bml.editUser",
    "argano.bml.exportSavedSearch",
    "argano.bml.exportZip",
    "argano.bml.fetchAttributeDetails",
    "argano.bml.fetchCommerceAttributes",
    "argano.bml.fetchConfigAttributes",
    "argano.bml.fetchDataTables",
    "argano.bml.fetchSystemAttributes",
    "argano.bml.generateMetadata",
    "argano.bml.getAllCode",
    "argano.bml.getUsersAndGroups",
    "argano.bml.importSavedSearch",
    "argano.bml.inactivateUser",
    "argano.bml.moveToLibrary",
    "argano.bml.newWorkspaceScript",
    "argano.bml.openDataTable",
    "argano.bml.openDeveloperDocument",
    "argano.bml.openDownloadedLibrary",
    "argano.bml.openExplorerScript",
    "argano.bml.openFunctionDoc",
    "argano.bml.openLocalVersion",
    "argano.bml.openMetadataUi",
    "argano.bml.openSavedSearch",
    "argano.bml.openTopic",
    "argano.bml.prePublishCheck",
    "argano.bml.refreshExplorer",
    "argano.bml.regenerateMetadata",
    "argano.bml.renameSavedSearch",
    "argano.bml.repopulateColumnData",
    "argano.bml.resetUserPassword",
    "argano.bml.revealScript",
    "argano.bml.revertAllToFetched",
    "argano.bml.saveToServer",
    "argano.bml.stopWatchingTask",
    "argano.bml.toggleAttributesSort",
    "argano.bml.validateOnServer",
    "argano.bml.watchTask",
  ]);
  const contributed = new Set(manifest.contributes.commands.map((c: { command: string }) => c.command));
  for (const command of hidden) assert.ok(contributed.has(command), `${command} must stay contributed for buttons and keys`);
  for (const command of hidden) {
    const entries = manifest.contributes.menus.commandPalette.filter((m: { command: string }) => m.command === command);
    assert.equal(entries.length, 1, `${command} needs a single when:false palette entry; any other entry shows it again`);
  }
});

test("Validate, Save and Deploy are hidden for All Code, and only there", () => {
  const { menus } = manifest.contributes;
  for (const menu of ["argano.bml.contextMenu", "editor/title"]) {
    for (const command of ["validateOnServer", "saveToServer", "deployToServer"]) {
      const { when } = menus[menu].find((m: { command?: string }) => m.command === `argano.bml.${command}`);
      const pattern = new RegExp(/!\(resourcePath =~ \/(.+)\/\)$/.exec(when)?.[1] ?? "missing");
      assert.match("c:\\ws\\acme\\dev\\all-code\\Kind\\a.bml", pattern);
      assert.match("/ws/acme/dev/all-code/a.bml", pattern);
      assert.doesNotMatch("/ws/acme/dev/developerTools/bmlLibrary/a/a.bml", pattern);
    }
  }
});

test("every command hidden from the palette still has another entry point", () => {
  const { menus, keybindings } = manifest.contributes;
  const fromMenusOrKeys = new Set<string>([
    ...Object.entries(menus)
      .filter(([name]) => name !== "commandPalette")
      .flatMap(([, entries]) => (entries as { command?: string }[]).map((m) => m.command).filter((c): c is string => c !== undefined)),
    ...keybindings.map((k: { command: string }) => k.command),
  ]);
  const fromCode: Record<string, string> = {
    "argano.bml.downloadEnvironment": "Manage Customer Environments button",
    "argano.bml.getAllCode": "Manage Customer Environments button",
    "argano.bml.fetchSystemAttributes": "Manage Customer Environments button and Explorer tree",
    "argano.bml.fetchCommerceAttributes": "Manage Customer Environments button and Explorer tree",
    "argano.bml.fetchAttributeDetails": "Manage Customer Environments button",
    "argano.bml.fetchConfigAttributes": "Manage Customer Environments button",
    "argano.bml.fetchDataTables": "Manage Customer Environments button and Explorer tree",
    "argano.bml.analyzeCode": "Manage Customer Environments button",
    "argano.bml.getUsersAndGroups": "Manage Customer Environments button",
    "argano.bml.openDataTable": "Explorer tree data table node",
    "argano.bml.openExplorerScript": "Explorer tree Util/Commerce script node",
    "argano.bml.openTopic": "BML Topics sidebar view",
    "argano.bml.openFunctionDoc": "Explorer tree Inbuilt Functions and hover link",
    "argano.bml.generateMetadata": "missing-metadata quick fix",
    "argano.bml.regenerateMetadata": "shortcuts made before Generate / Update Metadata replaced it",
  };
  const hidden = menus.commandPalette.filter((m: { when?: string }) => m.when === "false").map((m: { command: string }) => m.command);
  for (const command of hidden) {
    assert.ok(fromMenusOrKeys.has(command) || command in fromCode, `${command} is hidden from the palette and has no other entry point`);
  }
});

/** The kinds of row in the CPQ Explorer that show a command on a right-click. */
/** Rows of the Explorer that can have a menu. A script row has more names: with local changes, and with an open conflict. */
const ROW_KINDS = [
  "bmlScript", "bmlUtilScript", "bmlScriptChanged", "bmlUtilScriptChanged", "bmlScriptConflict", "bmlUtilScriptConflict",
  "bmlAllCodeScript", "bmlAllCodeDownloaded", "bmlCustomer",
  "bmlAttribute", "bmlDataTable", "bmlDataTableIndex", "bmlEnvironment", "bmlWorkspaceCopy", "bmlWorkspaceNew",
  "bmlSearchResult", "bmlSearchResultLocal", "bmlSearch", "bmlAllCode", "bmlOpenWorkspace", "bmlCodeFolder", "bmlCodeFolderSeveral", "bmlRule", "bmlRuleSeveral",
  "utilLibrariesGroup", "commerceLibrariesGroup", "commerceProcessGroup", "commerceProcessGroupProd", "tasksGroup",
  "usersGroup", "userGroupsGroup", "cpqUserActive", "cpqUserInactive", "cpqUserStatusNotKnown", "cpqUserGroup",
];
const ALL_SCRIPT_ROWS = ROW_KINDS.slice(0, 6);

/** The rows on which VS Code shows the command: every "viewItem" test of its condition is tried on every row. */
function rowsWith(command: string): string[] {
  const entry = manifest.contributes.menus["view/item/context"].find((m: { command: string }) => m.command === `argano.bml.${command}`);
  assert.match(entry?.when ?? "", /^view == argano\.bml\.explorer && /);
  const equal = [...entry.when.matchAll(/viewItem == (\w+)/g)].map((m: RegExpMatchArray) => m[1]);
  const patterns = [...entry.when.matchAll(/viewItem =~ \/(.+?)\/(?= |\)|$)/g)].map((m: RegExpMatchArray) => new RegExp(m[1]));
  for (const row of equal) assert.ok(ROW_KINDS.includes(row), `${row} is not in ROW_KINDS`);
  return ROW_KINDS.filter((row) => equal.includes(row) || patterns.some((pattern) => pattern.test(row)));
}

test("the copy, reveal and environment entries show only on the right rows of the Explorer", () => {
  assert.deepEqual(rowsWith("copyVariableName"), [...ALL_SCRIPT_ROWS, "bmlAttribute"]);
  assert.deepEqual(rowsWith("copyName"), ["bmlDataTable", "bmlDataTableIndex"]);
  assert.deepEqual(rowsWith("generateOrUpdateMetadata"), ALL_SCRIPT_ROWS);
  assert.deepEqual(rowsWith("getLatestFromServer"), ["bmlUtilScript", "bmlUtilScriptChanged", "bmlUtilScriptConflict"]);
  assert.deepEqual(rowsWith("revealScript"), ALL_SCRIPT_ROWS);
  assert.deepEqual(rowsWith("manageEnvironments"), ["bmlEnvironment"]);
  assert.deepEqual(rowsWith("editMetadata"), [...ALL_SCRIPT_ROWS, "bmlAllCodeScript", "bmlAllCodeDownloaded", "bmlWorkspaceCopy", "bmlWorkspaceNew"]);
  assert.deepEqual(rowsWith("deleteCustomer"), ["bmlCustomer"]);
  assert.deepEqual(rowsWith("deleteEnvironment"), ["bmlEnvironment"]);
  assert.deepEqual(rowsWith("deleteUsersAndGroups"), ["usersGroup", "userGroupsGroup"]);
  for (const command of ["editUser", "createSimilarUser", "resetUserPassword"]) assert.deepEqual(rowsWith(command), ["cpqUserActive", "cpqUserInactive", "cpqUserStatusNotKnown"]);
  // Without a status it is not known which of the two would be right, so that row has neither.
  assert.deepEqual([rowsWith("inactivateUser"), rowsWith("activateUser")], [["cpqUserActive"], ["cpqUserInactive"]]);
});

test("nothing that changes a CPQ user has a key or an AI tool", () => {
  const { keybindings, languageModelTools } = manifest.contributes;
  assert.ok(!keybindings.some(({ command }: { command: string }) => ["editUser", "createSimilarUser", "resetUserPassword", "inactivateUser", "activateUser"].includes(command.replace("argano.bml.", ""))));
  assert.ok(!languageModelTools.some(({ name }: { name: string }) => /user/i.test(name)));
});

test("with several rows selected the menu has only the commands that use all of them", () => {
  const SELECTABLE = [...ALL_SCRIPT_ROWS, "bmlAllCodeScript", "bmlAllCodeDownloaded", "bmlWorkspaceCopy", "bmlWorkspaceNew", "bmlSearchResult", "bmlSearchResultLocal"];
  assert.deepEqual(rowsWith("compareSelected"), SELECTABLE);
  assert.deepEqual(rowsWith("compareScripts"), ["bmlCodeFolderSeveral", "bmlRuleSeveral"]);
  assert.deepEqual(rowsWith("editRule"), ["bmlRule", "bmlRuleSeveral"]);
  assert.deepEqual(rowsWith("exportZip"), [...SELECTABLE, "bmlSearch", "bmlAllCode", "bmlOpenWorkspace", "bmlCodeFolder", "bmlCodeFolderSeveral", "bmlRule", "bmlRuleSeveral", "utilLibrariesGroup", "commerceLibrariesGroup", "commerceProcessGroup", "commerceProcessGroupProd"]);
  const entries = manifest.contributes.menus["view/item/context"] as { command?: string; when: string; group?: string }[];
  for (const { command, when, group } of entries) {
    if (group?.startsWith("inline") || command === "argano.bml.exportZip") continue;
    assert.match(when, command === "argano.bml.compareSelected" ? /&& listMultiSelection/ : /&& !listMultiSelection$/, `${command} works on one row`);
  }
});

test("the File Explorer hides exactly the internal files, and none that the AI rules tell AI to open", () => {
  assert.deepEqual(manifest.contributes.configurationDefaults["files.exclude"], Object.fromEntries(INTERNAL_FILES.map((pattern) => [pattern, true])));
  // A hidden folder hides everything below it.
  const isHidden = (path: string): boolean => path.split("/").some((_, at, parts) => INTERNAL_FILES.some((pattern) => posix.matchesGlob(parts.slice(0, at + 1).join("/"), pattern)));
  const forAi = ["library-directory.md", "dataTables.json", "system-attributes.md", "oraclecpqo/common-variables.md", "oraclecpqo/attributes.json", "oraclecpqo/attribute-notes.json"];
  for (const file of forAi) assert.ok(!isHidden(`acme/dev/metadata/${file}`), file);
  for (const path of ["acme/dev/developerTools/bmlLibrary/a/a.bml", "acme/dev/open-workspace/Kind/a.bml", "acme/dev/.bmlrules.json", "acme/dev/bml-developer-docs/a.md", "other/project-meta.json"]) assert.ok(!isHidden(path), path);
  for (const path of ["acme/dev/developerTools/bmlLibrary/a/a-meta.json", "acme/dev/commerceAndDocuments/processDefinition/q/transaction/libraries/a/a-meta.json", "acme/dev/all-code/Kind/a.bml", "acme/dev/open-workspace/Kind/a-cpq.json", "acme/dev/.bmlenv.json", "acme/dev/users-and-groups/changes.json"]) assert.ok(isHidden(path), path);
});

test("a script row offers to undo changes only when it has changes, and to resolve only when it has a conflict", () => {
  assert.deepEqual(rowsWith("revertToFetched"), ["bmlScriptChanged", "bmlUtilScriptChanged"]);
  assert.deepEqual(rowsWith("compareWithFetched"), ["bmlScriptChanged", "bmlUtilScriptChanged"]);
  assert.deepEqual(rowsWith("resolveConflicts"), ["bmlScriptConflict", "bmlUtilScriptConflict", "bmlEnvironment"]);
  assert.deepEqual(rowsWith("restoreMyVersion"), ALL_SCRIPT_ROWS);
  assert.deepEqual(rowsWith("restoreCpqVersion"), ALL_SCRIPT_ROWS);
  assert.deepEqual(rowsWith("deleteModifications"), ["bmlWorkspaceCopy"]);
  assert.deepEqual(rowsWith("deleteWorkspaceScript"), ["bmlWorkspaceNew"]);
});

test("the title bar of the Explorer has the legend, guide, environments and refresh buttons, in that order", () => {
  const buttons = manifest.contributes.menus["view/title"].filter((m: { when: string }) => m.when === "view == argano.bml.explorer");
  assert.deepEqual(buttons.map((m: { command: string; group: string }) => [m.command, m.group]), [["argano.bml.showLegend", "navigation@1"], ["argano.bml.openUserGuide", "navigation@2"], ["argano.bml.manageEnvironments", "navigation@3"], ["argano.bml.refreshExplorer", "navigation@4"]]);
  assert.equal(manifest.contributes.commands.find((c: { command: string }) => c.command === "argano.bml.showLegend").icon, "$(info)");
});

test("the gear button is in the title bar of the Explorer only", () => {
  const { menus, commands } = manifest.contributes;
  const titles = menus["view/title"].filter((m: { command: string }) => m.command === "argano.bml.manageEnvironments");
  assert.deepEqual(titles.map((m: { when: string }) => m.when), ["view == argano.bml.explorer"]);
  assert.ok(!menus["editor/title"].some((m: { command: string }) => m.command === "argano.bml.manageEnvironments"));
  assert.equal(commands.find((c: { command: string }) => c.command === "argano.bml.manageEnvironments").icon, "$(gear)");
});

test("the Problems in Current File view sits in the CPQ Workbench container", () => {
  const ids = (manifest.contributes.views["argano-cpq"] as { id: string }[]).map((v) => v.id);
  assert.ok(ids.includes("argano.bml.currentFileProblems"));
});

test("right-click BML operations are grouped under one BML submenu in the explorer and editor", () => {
  const { menus, submenus } = manifest.contributes;
  assert.deepEqual(submenus, [{ id: "argano.bml.contextMenu", label: "BML" }, { id: "argano.bml.commerceOperations", label: "Commerce Operations" }]);
  const submenuEntries = menus["argano.bml.contextMenu"].map((m: { command: string }) => m.command).sort();
  assert.deepEqual(submenuEntries, [
    "argano.bml.commentAllPrints",
    "argano.bml.commentUnusedVariables",
    "argano.bml.convertAllStringConcats",
    "argano.bml.convertSelectionToStringBuilder",
    "argano.bml.createDeveloperDocument",
    "argano.bml.deployToServer",
    "argano.bml.generateOrUpdateMetadata",
    "argano.bml.includeInChecks",
    "argano.bml.leaveOutOfChecks",
    "argano.bml.markVariableVerified",
    "argano.bml.moveToLibrary",
    "argano.bml.openOnServer",
    "argano.bml.prePublishCheck",
    "argano.bml.regenerateCode",
    "argano.bml.reviewScript",
    "argano.bml.saveDocumentAsPdf",
    "argano.bml.saveToServer",
    "argano.bml.selectOccurrences",
    "argano.bml.validateOnServer",
  ]);
  for (const command of ["argano.bml.commentAllPrints", "argano.bml.commentUnusedVariables", "argano.bml.convertAllStringConcats", "argano.bml.regenerateCode", "argano.bml.generateOrUpdateMetadata"]) {
    const entry = menus["argano.bml.contextMenu"].find((m: { command: string }) => m.command === command);
    assert.ok(entry?.when?.includes("resourceExtname == .bml"), `${command} must appear in explorer right-click for .bml files`);
  }
  const newLibBinding = manifest.contributes.keybindings.find((k: { command: string }) => k.command === "argano.bml.newLibrary");
  assert.equal(newLibBinding?.key, "ctrl+n");
  assert.equal(newLibBinding?.mac, "cmd+n");
  assert.match(newLibBinding?.when ?? "", /editorLangId == bml/);
  for (const context of ["explorer/context", "editor/context"]) {
    const entries = menus[context].filter((m: { command?: string }) => m.command !== "argano.bml.saveDocumentAsPdf");
    assert.deepEqual(entries.map((m: { submenu?: string }) => m.submenu), ["argano.bml.contextMenu"], `${context} must hold only the BML submenu`);
  }
});

test("the file of a developer document offers Save as PDF in the File Explorer, the editor and its title", () => {
  for (const context of ["explorer/context", "editor/context", "editor/title"]) {
    const { when } = manifest.contributes.menus[context].find((m: { command?: string }) => m.command === "argano.bml.saveDocumentAsPdf");
    const pattern = new RegExp(/^resourcePath =~ \/(.+)\/i$/.exec(when)?.[1] ?? "missing", "i");
    for (const path of ["c:\\ws\\acme\\dev\\bml-developer-docs\\tax.md", "/ws/acme/dev/bml-developer-docs/quotes/sum.md", "/ws/acme/dev/metadata/attributes.md", "/ws/bml-developer-docs/a.bml"]) {
      assert.equal(pattern.test(path), isDocumentPath(path), path);
      assert.equal(isDocumentPath(path), /(tax|sum)\.md$/.test(path), path);
    }
  }
});

test("Leave Out of Checks and Include in Checks are offered for scripts and folders, script rows and the active script", () => {
  const { commands, menus } = manifest.contributes;
  const whenIn = (menu: string, id: string): string => menus[menu].find((m: { command?: string; submenu?: string }) => (m.command ?? m.submenu) === `argano.bml.${id}`)?.when;
  assert.equal(whenIn("explorer/context", "contextMenu"), "resourceExtname == .bml || explorerResourceIsFolder");
  for (const [id, title] of [["leaveOutOfChecks", "Leave Out of Checks"], ["includeInChecks", "Include in Checks"]]) {
    assert.equal(commands.find((c: { command: string }) => c.command === `argano.bml.${id}`)?.title, title);
    assert.equal(whenIn("argano.bml.contextMenu", id), "resourceExtname == .bml || editorLangId == bml || explorerResourceIsFolder");
    assert.deepEqual(rowsWith(id), ALL_SCRIPT_ROWS);
    assert.equal(whenIn("commandPalette", id), "editorLangId == bml");
  }
});

test("Show Skipped Checks is in the Command Palette everywhere and on an environment row of the Explorer", () => {
  const { commands, menus } = manifest.contributes;
  assert.equal(commands.find((c: { command: string }) => c.command === "argano.bml.showSkippedChecks")?.title, "Show Skipped Checks");
  assert.deepEqual(rowsWith("showSkippedChecks"), ["bmlEnvironment"]);
  assert.ok(!menus.commandPalette.some((m: { command: string }) => m.command === "argano.bml.showSkippedChecks"), "an entry there would limit it");
});

test("the BML menu of a folder has only the commands that work on a folder", () => {
  const forFolders = manifest.contributes.menus["argano.bml.contextMenu"].filter((m: { when: string }) => m.when.includes("explorerResourceIsFolder"));
  assert.deepEqual(forFolders.map((m: { command: string }) => m.command), ["argano.bml.leaveOutOfChecks", "argano.bml.includeInChecks"]);
});

test("-meta.json opens in the metadata form by default and the form is registered", () => {
  assert.deepEqual(manifest.contributes.customEditors, [
    { viewType: "argano.bml.metadataEditor", displayName: "BML Metadata Form", selector: [{ filenamePattern: "*-meta.json" }], priority: "default" },
  ]);
  assert.match(readFileSync(`${root}src/client/metadata-editor.ts`, "utf8"), /registerCustomEditorProvider\(METADATA_EDITOR_VIEW_TYPE/);
  assert.match(readFileSync(`${root}src/client/metadata-editor.ts`, "utf8"), /METADATA_EDITOR_VIEW_TYPE = "argano\.bml\.metadataEditor"/);
});

test("the Metadata panel opens beside scripts by default and has an editor-title button", () => {
  const setting = manifest.contributes.configuration.properties["argano.bml.showMetadataBeside"];
  assert.equal(setting.type, "boolean");
  assert.equal(setting.default, true);
  const title = manifest.contributes.menus["editor/title"].find((m: { command: string }) => m.command === "argano.bml.editMetadata");
  assert.ok(title, "Edit Metadata needs an editor-title button");
  assert.equal(title.when, "editorLangId == bml");
  assert.ok(manifest.contributes.commands.find((c: { command: string }) => c.command === "argano.bml.editMetadata").icon);
});

test("Validate and Pre-Publish Check are offered as bml tasks", () => {
  const [definition] = manifest.contributes.taskDefinitions;
  assert.equal(definition.type, "bml");
  assert.deepEqual(definition.properties.action.enum, ["validate", "prePublishCheck"]);
  assert.deepEqual(definition.required, ["action"]);
});

test("the TextMate grammar and snippets are valid, and every grammar regex compiles", () => {
  const grammar = readJson("resources/bml.tmLanguage.json");
  const patterns: string[] = [];
  const collect = (node: unknown): void => {
    if (Array.isArray(node)) node.forEach(collect);
    else if (typeof node === "object" && node !== null) {
      for (const [key, value] of Object.entries(node)) {
        if ((key === "match" || key === "begin" || key === "end") && typeof value === "string") patterns.push(value);
        else collect(value);
      }
    }
  };
  collect(grammar);
  assert.ok(patterns.length > 10);
  for (const pattern of patterns) assert.doesNotThrow(() => new RegExp(pattern.replace(/^\(\?i\)/, "")), pattern);
  assert.equal(typeof readJson("resources/bml.snippets.json"), "object");
});

test("the number pattern accepts .01 and rejects digits inside identifiers", () => {
  const grammar = readJson("resources/bml.tmLanguage.json");
  const regex = new RegExp(grammar.repository.numbers.match, "g");
  assert.deepEqual("x = .01 + 2.5 + a1 + 7".match(regex), [".01", "2.5", "7"]);
});

test("Ctrl+N opens New Library from every CPQ Workbench list and page, and keeps its normal job elsewhere", () => {
  const { keybindings, views, customEditors } = manifest.contributes;
  const when: string = keybindings.find((k: { command: string }) => k.command === "argano.bml.newLibrary").when;
  const patternAfter = (key: string): RegExp => new RegExp(new RegExp(`${key} =~ /(.+?)/(?: |\\))`).exec(when)?.[1] ?? "no pattern");
  const listIds = Object.values(views as Record<string, { id: string }[]>).flat().map((v) => v.id);
  for (const id of listIds) assert.match(id, patternAfter("focusedView"));
  const client = new URL("../../src/client/", import.meta.url);
  const pageIds = readdirSync(client, { recursive: true, encoding: "utf8" })
    .filter((file) => file.endsWith(".ts"))
    .map((file) => readFileSync(new URL(file.replaceAll("\\", "/"), client), "utf8"))
    .filter((text) => text.includes("createWebviewPanel("))
    .flatMap((text) => [...text.matchAll(/(?:createWebviewPanel\(\s*|VIEW_TYPE = )"([^"]+)"/g)].map((m) => m[1]));
  assert.ok(pageIds.length >= 7, `found only ${pageIds.join(", ")}`);
  for (const id of ["argano.bml.skippedChecks", "argano.bml.attributes", "argano.bml.newLibrary"]) assert.ok(pageIds.includes(id), id);
  for (const id of pageIds) assert.match(id, patternAfter("activeWebviewPanelId"));
  for (const editor of customEditors) assert.ok(when.includes(`activeCustomEditorId == ${editor.viewType}`), editor.viewType);
  // A page can stay the active editor while the File Explorer or the terminal has the focus.
  for (const place of ["sideBarFocus", "auxiliaryBarFocus", "panelFocus"]) assert.ok(when.includes(`!${place}`));
});

test("Commerce Operations is only on a process row of a test environment, and nothing else starts one", () => {
  const { commands, menus, keybindings, configuration, languageModelTools } = manifest.contributes;
  assert.deepEqual(menus["argano.bml.commerceOperations"].map((m: { command: string }) => m.command), ["argano.bml.deployProcess", "argano.bml.repopulateColumnData"]);
  const places = Object.entries(menus as Record<string, { submenu?: string; when?: string }[]>).flatMap(([menu, entries]) => entries.filter((e) => e.submenu === "argano.bml.commerceOperations").map((e) => [menu, e.when]));
  assert.deepEqual(places, [["view/item/context", "view == argano.bml.explorer && viewItem == commerceProcessGroup && !listMultiSelection"]]);
  for (const id of ["deployProcess", "repopulateColumnData"]) {
    assert.ok(commands.some((c: { command: string }) => c.command === `argano.bml.${id}`));
    assert.equal(menus.commandPalette.find((m: { command: string }) => m.command === `argano.bml.${id}`)?.when, "false");
    assert.ok(!keybindings.some((k: { command: string }) => k.command === `argano.bml.${id}`));
  }
  assert.doesNotMatch(JSON.stringify(configuration), /commerceOperations|deployProcess/, "there is no setting for production");
  assert.doesNotMatch(JSON.stringify(languageModelTools), /migrationTasks|deployProcess|repopulate|task file|CPQ task/i, "no AI tool lists tasks or starts an operation");
});

test("New Library is still offered on the process rows of a production environment", () => {
  assert.deepEqual(rowsWith("newLibrary"), ["utilLibrariesGroup", "commerceLibrariesGroup", "commerceProcessGroup", "commerceProcessGroupProd"]);
  assert.deepEqual(rowsWith("searchTasks"), ["tasksGroup"]);
});
