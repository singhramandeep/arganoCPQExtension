// Explorer Sidebar Tree View ("CPQ Workbench"): Customers -> Environments -> BML (Util Libraries, Commerce -> process, Inbuilt Functions -> type) /
// Data Tables / Commerce Attributes (-> process) / Metadata Files. Only selected commerce processes are shown.

import { existsSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import * as vscode from "vscode";
import { explorerAttributes, formatAttributeTooltip, isMenuAttribute, typeGroups, usageTypeGroups } from "../shared/attributes-explorer.ts";
import { ALL_CODE_STEP, setupStepNumber, setupStepTitle } from "../shared/environment-setup.ts";
import { ALL_CODE_INDEX_FILE } from "../shared/all-code.ts";
import { allCodeCount, arrangeAllCode, categoryOf, ruleRowName, scriptCount, shownNameOf } from "../shared/all-code-tree.ts";
import { counted } from "../shared/counted.ts";
import { previewText } from "../shared/search-preview.ts";
import { matcherOf } from "../shared/search-terms.ts";
import { isExcludedScript } from "../shared/server-scripts.ts";
import { UNKNOWN_TYPE_NOTE } from "../shared/script-types.ts";
import { readAllCodeIndex, readOrigin, textAt } from "./workspace-target.ts";
import type { AllCodeFolder, ShownScripts } from "../shared/all-code-tree.ts";
import { linesAbout, LOCAL_VERSION_WORDS, NOT_CERTAIN } from "../shared/bml-search.ts";
import type { BmlSearch, LocalVersion } from "../shared/bml-search.ts";
import type { SavedSearch } from "../shared/saved-searches.ts";
import type { BmlSearches } from "./commands/bml-search.ts";
import type { AttributeMetadataStatus, AttributeSortMode } from "../shared/attributes-explorer.ts";
import { environmentSystemAttributes } from "../shared/attribute-lists.ts";
import type { AccessMessage } from "../shared/service-contract.ts";
import type { ParsedAttribute, ParsedMenuItem, ProcessAttributesFile } from "../shared/attributes.ts";
import { dataTablesExplorerChildren, LARGE_TABLE_ICON, TABLE_LOOKS } from "../shared/data-tables-explorer.ts";
import type { DataTableIndexNode, DataTableNode } from "../shared/data-tables-explorer.ts";
import { documentsIn } from "./document-rows.ts";
import type { DocumentFile } from "./document-rows.ts";
import { metadataFileDescription, metadataFiles } from "../shared/metadata-files.ts";
import { INDEX_STATES } from "../shared/index-states.ts";
import { canRunCommerceOperation, lastDeploymentText, lastDeploymentTooltip } from "../shared/commerce-operations.ts";
import { asOfText, TASK_LOOKS, taskDescription, taskTooltip } from "../shared/cpq-tasks.ts";
import type { CpqTask } from "../shared/cpq-tasks.ts";
import { countsOf, isOpen, taskKey } from "../shared/task-table.ts";
import type { CpqTaskStore, TaskOwner } from "./cpq-tasks.ts";
import { loadDataTableUsage } from "./data-table-usage-store.ts";
import { environmentTitle } from "../shared/environment-tags.ts";
import { commerceProcessesOf, environmentFolderName } from "../shared/environments.ts";
import { kindWords } from "../shared/read-only.ts";
import { isBmlPath } from "../shared/file-kinds.ts";
import { isOpenWorkspacePath, NOT_IN_CPQ, originPathOf, pathIn, processVarNameOf, workspaceScriptOf } from "../shared/open-workspace.ts";
import { ALL_CODE_FOLDER, OPEN_WORKSPACE_FOLDER, scriptTargetOf, normalizePath } from "../shared/pathing.ts";
import { attributeCounts, bmlTypeOf, configTypeGroups, isMenu, productNamesIn } from "../shared/config-attributes.ts";
import type { ConfigAttribute, ProductAttributes } from "../shared/config-attributes.ts";
import { isConfigFileThere, productNamesOf, readConfigAttributes } from "./config-attributes.ts";
import { DownloadedMarks } from "./downloaded-marks.ts";
import type { DownloadedMark } from "./downloaded-marks.ts";
import { cpqNameIn } from "./local-libraries.ts";
import { productPathTitle, productTitle, withVariableName } from "../shared/cpq-names.ts";
import { readChosenTypes, readCopy, scriptFilesIn } from "./open-workspace.ts";
import { isSameProcess, selectedProcessesOf } from "../shared/selected-processes.ts";
import { processFolders } from "./commands/pick-process.ts";
import type { EnvironmentService } from "./environment-service.ts";
import { bundledFunctionGroups } from "./commands/open-function-doc.ts";
import type { SystemAttribute } from "../shared/system-attributes.ts";
import { isSystemAttributesDamaged, savedAttributes, savedSystemAttributes, savedTables } from "./environment-metadata.ts";
import { returnTextOf } from "../shared/return-text.ts";
import type { ReturnText } from "../shared/return-text.ts";
import type { ScriptSize } from "../shared/script-size.ts";
import { ScriptSizes } from "./script-sizes.ts";
import { addSizes, sizeText, sizeTooltip } from "../shared/script-size.ts";
import type { ScriptsSummary } from "../shared/script-size.ts";
import { statusThemeColor } from "./validation-tracker.ts";
import type { ScriptVersions } from "./script-versions.ts";
import type { ValidationTracker } from "./validation-tracker.ts";
import type { OpenDataTableArgs } from "./commands/open-data-table.ts";
import type { OpenedByLink } from "./commands/users-and-groups.ts";
import { personItem } from "./users-rows.ts";
import type { PersonLook, UserRows } from "./users-rows.ts";
import { NOT_CHECKED } from "../shared/language-status.ts";
import { scriptRules } from "./script-rules.ts";
import { problemBadgeCount, withProblemBadge } from "../shared/problems-view.ts";
import type { ProblemSeverity } from "../shared/problems-view.ts";
import { OPEN_FUNCTION_DOC_COMMAND } from "../shared/features/hover-commands.ts";
import { functionKey, oneLiner } from "../shared/function-library.ts";
import type { FunctionPageRef } from "../shared/function-library.ts";

function severityOf(severity: vscode.DiagnosticSeverity): ProblemSeverity {
  if (severity === vscode.DiagnosticSeverity.Error) return "error";
  if (severity === vscode.DiagnosticSeverity.Warning) return "warning";
  if (severity === vscode.DiagnosticSeverity.Information) return "info";
  return "hint";
}

/** Current LSP markers for a script path (empty when the file was never opened or was closed). */
function diagnosticsOf(path: string): { severity: ProblemSeverity }[] {
  return vscode.languages.getDiagnostics(vscode.Uri.file(path)).map((d) => ({ severity: severityOf(d.severity) }));
}

export interface BmlTreeNode {
  kind:
    | "accessMessage"
    | "customer"
    | "environment"
    | "group"
    | "script"
    | "globalWorkspace"
    | "allCode"
    | "allCodeMissing"
    | "configProduct"
    | "configMissing"
    | "allCodeFolder"
    | "allCodeScript"
    | "openWorkspace"
    | "openWorkspaceScript"
    | "bmlSearch"
    | "bmlSearchResult"
    | "bmlSearchVersion"
    | "savedSearches"
    | "savedSearch"
    | "dataTableFolder"
    | "dataTable"
    | "dataTableIndex"
    | "notFetched"
    | "invalidDataTables"
    | "notFetchedAttributes"
    | "invalidAttributes"
    | "notFetchedSystemAttributes"
    | "attributeSystem"
    | "attributeProcess"
    | "attributeLevel"
    | "attributeUsageType"
    | "attributeType"
    | "attribute"
    | "menuItem"
    | "metadataFile"
    | "document"
    | "inbuiltFunctions"
    | "functionFolder"
    | "inbuiltFunction"
    | "taskProblem"
    | "cpqTask"
    | "moreTasks"
    | "userGroupsTop"
    | "usersTop"
    | "userType"
    | "cpqUser"
    | "userGroup"
    | "moreUsers";
  label: string;
  description?: string;
  tooltip?: string;
  path?: string;
  customerName?: string;
  environmentName?: string;
  envPath?: string;
  /** The rows below All Code or one of its folders; `path` is then the `all-code` folder. */
  allCode?: AllCodeFolder;
  /** The folder of a rule, or that of a Script type below it. */
  inRule?: true;
  /** The label is "Script 2"; `getTreeItem` puts the return statement of the script in its place. */
  isNumbered?: true;
  /** The position of a result in the last BML Search. */
  resultIndex?: number;
  /** The ID of a saved search. */
  savedId?: string;
  /** The version of the result on this computer, when there is one. */
  localVersion?: LocalVersion;
  /** Which version of a result a row opens. */
  side?: "server" | "local";
  /** Variable names of family, line and model; empty for All Products. */
  configPath?: string[];
  /** The rows of an array set or a type of configuration attributes. */
  configAttributes?: ConfigAttribute[];
  groupKind?: "configAttributes" | "bml" | "util" | "commerce" | "commerceProcess" | "dataTables" | "commerceAttributes" | "metadataFiles" | "documents" | "tasks";
  tableName?: string;
  /** The tables of a Data table folder. */
  tables?: DataTableNode[];
  table?: DataTableNode;
  index?: DataTableIndexNode;
  /** A Data table folder with a table that needs attention. */
  warning?: boolean;
  processVarName?: string;
  attributes?: ParsedAttribute[];
  /** System node: the system attributes are not fetched, so it lists only the `_system_*` names of attributes.json. */
  incomplete?: true;
  menuItems?: ParsedMenuItem[];
  /** A Metadata File that is made from the attribute notes. */
  readOnly?: true;
  task?: CpqTask;
  /** Whether the task is watched; undefined when it has ended. */
  watching?: "on" | "off";
  /** The name of a downloaded library as BML uses it; its label is the CPQ name. */
  variableName?: string;
  /** The documentation page an Inbuilt Functions node opens. */
  functionPage?: FunctionPageRef;
  /** The ID of a row that has no path: the same for the same row after the rows were made again. */
  rowId?: string;
  /** `userKey` of a CPQ user, `groupKey` of a user group, and the type of the users below a row. */
  userKey?: string;
  groupKey?: string;
  userType?: string;
  /** The look of a row about CPQ users or user groups; only those have it. */
  person?: PersonLook;
}

/** A click on the row opens the Attributes panel; the arrow beside it still expands the row. */
const openAttributes = (node: BmlTreeNode): vscode.Command => ({ title: "Open Attributes Panel", command: "argano.bml.openAttributesPanel", arguments: [node] });

function themeIcon(icon: string, color?: string): vscode.ThemeIcon {
  return new vscode.ThemeIcon(icon, color === undefined ? undefined : new vscode.ThemeColor(color));
}

function listBmlScripts(dir: string): { label: string; path: string }[] {
  if (!existsSync(dir)) return [];
  const results: { label: string; path: string }[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const bmlPath = join(dir, entry.name, `${entry.name}.bml`);
    if (existsSync(bmlPath)) results.push({ label: entry.name, path: bmlPath });
  }
  return results.sort((a, b) => a.label.localeCompare(b.label));
}

/** A process and a product with the CPQ name and the variable name; any other folder as it is. */
function allCodeFolderTitle(envRoot: string, { label, products, isProcess }: AllCodeFolder): string {
  if (products !== undefined) return productTitle(products, productNamesOf(envRoot));
  const process = isProcess === true ? processVarNameOf(label, readAllCodeIndex(envRoot).processes) : null;
  return process === null ? label : withVariableName(label, process);
}

/** Folders first, then scripts. */
function allCodeRows(root: string, { folders, files, rule }: AllCodeFolder, inRule = rule !== undefined): BmlTreeNode[] {
  return [
    ...folders.map((folder): BmlTreeNode => ({
      kind: "allCodeFolder",
      label: allCodeFolderTitle(dirname(root), folder),
      // A rule with one Script type has no folder for it.
      description: [folder.rule?.type, counted(scriptCount(folder), "script")].filter((part) => part !== undefined).join(" · "),
      path: root,
      allCode: folder,
      ...((folder.rule !== undefined || inRule) && { inRule: true }),
      ...(folder.isUnknownType && { tooltip: `${folder.label}\n${UNKNOWN_TYPE_NOTE}` }),
    })),
    ...files.map((file): BmlTreeNode => scriptRow(join(root, ...file), file, inRule ? files.length : 0)),
  ];
}

/** The day CPQ changed the script, or empty. */
function modifiedOf(path: string): string {
  const script = workspaceScriptOf(path);
  if (script === null) return "";
  const { modified = "" } = (script.area === "openWorkspace" ? readOrigin(path) : readAllCodeIndex(script.root).files.get(script.segments.join("/"))) ?? {};
  return modified.replace(/^(\d{4}-\d{2}-\d{2})T.*$/, "$1");
}

/** `siblings`: how many scripts the rule has of this Script type, or 0 for a script that is not in the folder of a rule. */
function scriptRow(path: string, segments: readonly string[], siblings: number): BmlTreeNode {
  const file = segments[segments.length - 1];
  const label = siblings === 0 ? shownNameOf(file, segments) : ruleRowName(segments, siblings);
  const numbered = label !== shownNameOf(file, segments) && { isNumbered: true as const };
  if (!isOpenWorkspacePath(path)) return { kind: "allCodeScript", label, tooltip: `${file}\nRead-only copy from CPQ`, path, ...numbered };
  const state = readCopy(path)?.state;
  const script = workspaceScriptOf(path);
  const isNew = script !== null && !existsSync(originPathOf(path)) && !existsSync(pathIn("allCode", script));
  const marks = [isNew ? NOT_IN_CPQ : "", state?.edited === true ? "changed" : "", state?.changedInCpq === true ? "changed in CPQ" : ""].filter((mark) => mark !== "");
  return { kind: "openWorkspaceScript", label, description: marks.join(", "), tooltip: file, path, ...numbered };
}

/** The library scripts of one commerce process. */
function listProcessScripts(envRoot: string, process: string): { label: string; path: string }[] {
  return listBmlScripts(join(envRoot, "commerceAndDocuments", "processDefinition", environmentFolderName(process), "transaction", "libraries"));
}

/** The scripts of a process, or the util libraries without one. */
function scriptsOf(envPath: string, processVarName: string | undefined): { label: string; path: string }[] {
  return processVarName === undefined ? listBmlScripts(join(envPath, "developerTools", "bmlLibrary")) : listProcessScripts(envPath, processVarName);
}

function fetchDataTablesCommandArgs(
  service: EnvironmentService,
  customerName: string | undefined,
  environmentName: string | undefined,
) {
  if (customerName === undefined || environmentName === undefined) return undefined;
  const selected = service.findEnvironment(customerName, environmentName);
  return selected === null
    ? undefined
    : { title: "Fetch Data Tables Metadata", command: "argano.bml.fetchDataTables", arguments: [selected] };
}

function fetchAttributesCommandArgs(
  service: EnvironmentService,
  customerName: string | undefined,
  environmentName: string | undefined,
) {
  if (customerName === undefined || environmentName === undefined) return undefined;
  const selected = service.findEnvironment(customerName, environmentName);
  return selected === null
    ? undefined
    : { title: "Fetch Commerce Attributes", command: "argano.bml.fetchCommerceAttributes", arguments: [selected] };
}

function attributeProcessChildren(
  status: AttributeMetadataStatus,
  customerName: string | undefined,
  environmentName: string | undefined,
  envPath: string,
  system: readonly SystemAttribute[] | null,
): BmlTreeNode[] {
  if (status.status === "missing") {
    return [{
      kind: "notFetchedAttributes",
      label: "Not fetched",
      description: "Fetch commerce attributes metadata",
      customerName,
      environmentName,
      envPath,
    }];
  }
  if (status.status === "invalid") {
    return [{
      kind: "invalidAttributes",
      label: "Damaged file",
      description: "Fetch the commerce attributes again",
      customerName,
      environmentName,
      envPath,
    }];
  }
  const { header, line } = explorerAttributes(status.file, system);
  return [
    { kind: "attributeLevel", label: "Transaction", description: String(header.length), attributes: header },
    { kind: "attributeLevel", label: "Transaction Line", description: String(line.length), attributes: line },
  ];
}

/** Icon and context value of each group under an environment. The context values drive the group's right-click menu in package.json. */
const GROUP_DECORATION: Readonly<Record<NonNullable<BmlTreeNode["groupKind"]>, { icon: string; contextValue: string }>> = {
  bml: { icon: "file-code", contextValue: "bmlGroup" },
  util: { icon: "folder-library", contextValue: "utilLibrariesGroup" },
  commerce: { icon: "folder-library", contextValue: "commerceLibrariesGroup" },
  commerceProcess: { icon: "symbol-namespace", contextValue: "commerceProcessGroup" },
  dataTables: { icon: "table", contextValue: "dataTablesGroup" },
  commerceAttributes: { icon: "symbol-property", contextValue: "commerceAttributesGroup" },
  configAttributes: { icon: "symbol-property", contextValue: "configAttributesGroup" },
  metadataFiles: { icon: "book", contextValue: "metadataFilesGroup" },
  documents: { icon: "notebook", contextValue: "documentsGroup" },
  tasks: { icon: "checklist", contextValue: "tasksGroup" },
};

const FUNCTION_ICONS: Readonly<Partial<Record<BmlTreeNode["kind"], string>>> = {
  inbuiltFunctions: "library",
  functionFolder: "folder",
  inbuiltFunction: "symbol-function",
};

function functionFolderNodes(resources: string, output: vscode.OutputChannel): BmlTreeNode[] {
  return bundledFunctionGroups(resources, output).map((group) => ({
    kind: "functionFolder",
    label: group.folder,
    description: String(group.functions.length),
    tooltip: group.summary,
    functionPage: { folder: group.folder },
  }));
}

function functionNodes(resources: string, folder: string | undefined, output: vscode.OutputChannel): BmlTreeNode[] {
  const group = bundledFunctionGroups(resources, output).find((g) => g.folder === folder);
  return (group?.functions ?? []).map((fn) => ({ kind: "inbuiltFunction", label: functionKey(fn), tooltip: oneLiner(fn.description), functionPage: { fn: functionKey(fn) } }));
}

/** The rows and icons of Commerce Attributes: types, then attributes. */
function configTypeRows(attributes: readonly ConfigAttribute[]): BmlTreeNode[] {
  return configTypeGroups(attributes).map((g) => ({ kind: "attributeType", label: g.type, description: String(g.attributes.length), configAttributes: g.attributes }));
}

function configAttributeRow(attribute: ConfigAttribute): BmlTreeNode {
  const { variableName, label, displayType, required, description } = attribute;
  const lines = [label, `Type in BML: ${bmlTypeOf(attribute) ?? "not certain"}`, displayType === "" ? "" : `Shown as: ${displayType}`, `Required: ${required ? "Yes" : "No"}`, isMenu(attribute) ? "Its options are on the page of the product: Show Options." : "", description];
  return { kind: "attribute", label: variableName, description: label === "" ? undefined : label, tooltip: lines.filter((line) => line !== "").join("\n"), configAttributes: [attribute] };
}

/** The attributes of one product itself: its types, then its array sets. */
function ownConfigRows({ attributes, arraySets }: ProductAttributes): BmlTreeNode[] {
  const sets = arraySets.flatMap((set): BmlTreeNode[] => {
    const inSet = attributes.filter((a) => a.arraySet === set.variableName);
    // CPQ can repeat the array set of a level above, whose attributes are shown there.
    return inSet.length === 0 ? [] : [{ kind: "attributeUsageType", label: `Array set: ${set.label}`, description: String(inSet.length), tooltip: set.variableName, configAttributes: inSet }];
  });
  return [...configTypeRows(attributes.filter((a) => a.arraySet === null)), ...sets];
}

/** Below a product: the products of the next level, its own attributes, and those of every level above it. */
function configChildren(node: BmlTreeNode): BmlTreeNode[] {
  const { configPath, envPath } = node;
  const file = envPath === undefined ? null : readConfigAttributes(envPath);
  if (file === null) return [];
  const product = configPath === undefined ? undefined : file.products.find((p) => p.path.join("/") === configPath.join("/"));
  if (product === undefined) return configProductRows(node);
  if (node.kind === "attributeLevel") return ownConfigRows(product);
  // The nearest level first.
  const above = file.products.filter((p) => p.path.length < product.path.length && p.attributes.length > 0 && p.path.every((name, i) => name === product.path[i])).sort((a, b) => b.path.length - a.path.length);
  const levels = above.map((p): BmlTreeNode => ({ kind: "attributeLevel", label: `From ${productTitle(p.path, productNamesIn(file))}`, description: String(p.attributes.length), tooltip: "A level above this product. Its scripts can use these attributes too.", configPath: p.path, envPath }));
  return [...configProductRows(node), ...ownConfigRows(product), ...levels];
}

/** The products one level below a row; All Products and the families when the row is no product. */
function configProductRows({ configPath, customerName, environmentName, envPath }: BmlTreeNode): BmlTreeNode[] {
  const file = envPath === undefined ? null : readConfigAttributes(envPath);
  if (file === null || configPath?.length === 0) return [];
  const above = configPath ?? [];
  const isBelow = (path: readonly string[]): boolean => path.length === above.length + 1 && above.every((name, i) => path[i] === name);
  return file.products
    .filter(({ path }) => isBelow(path) || (configPath === undefined && path.length === 0))
    .map((p) => ({ p, ...attributeCounts(file, p.path) }))
    .map(({ p, own, above }) => ({
      kind: "configProduct",
      label: p.path.length === 0 ? p.label : withVariableName(p.label, p.path[p.path.length - 1]),
      // Most lines and models have none of their own, so the number a script can use comes first.
      description: `${counted(own + above, "attribute")}${above === 0 ? "" : `, ${own} own`}${p.isComplete ? "" : ", incomplete"}`,
      tooltip: [productPathTitle(p.path, productNamesIn(file)), ...(above === 0 ? [] : [`${own} belong to this product, ${above} to the levels above it. A script of this product can use all of them.`]), ...(p.isComplete ? [] : ["CPQ did not answer every request for this product."])].join("\n"),
      configPath: p.path,
      customerName,
      environmentName,
      envPath,
    }));
}

/** The System node beside Header and Line. The list belongs to the environment, so it appears once, not per process. */
function systemAttributesNode(system: readonly SystemAttribute[] | null, files: readonly ProcessAttributesFile[], element: BmlTreeNode): BmlTreeNode {
  const { customerName, environmentName, envPath } = element;
  const attributes = environmentSystemAttributes(system, files);
  const isDamaged = system === null && envPath !== undefined && isSystemAttributesDamaged(envPath);
  if (system === null && attributes.length === 0) {
    return { kind: "notFetchedSystemAttributes", label: "System", description: `${isDamaged ? "Damaged file" : "Not fetched"}. ${setupStepTitle("fetchSystemAttributes")}`, customerName, environmentName, envPath };
  }
  if (system === null) {
    return { kind: "attributeSystem", label: "System", description: `${attributes.length}, ${isDamaged ? "damaged file" : "incomplete"}`, attributes, incomplete: true, customerName, environmentName, envPath };
  }
  return { kind: "attributeSystem", label: "System", description: String(attributes.length), attributes, customerName, environmentName, envPath };
}

/** The last search; without `versionOf` the rows say nothing about this computer. */
type SearchSource = Pick<BmlSearches, "of"> & Partial<Pick<BmlSearches, "versionOf" | "savedOf">>;

const hasFile = ({ folders, files }: AllCodeFolder, target: string): boolean => files.some((file) => file.join("/").toLowerCase() === target) || folders.some((folder) => hasFile(folder, target));

export class BmlTreeDataProvider implements vscode.TreeDataProvider<BmlTreeNode> {
  private readonly emitter = new vscode.EventEmitter<BmlTreeNode | undefined>();
  private readonly service: EnvironmentService;
  private readonly output: vscode.OutputChannel;
  private readonly resources: string;
  private readonly statuses: Pick<ValidationTracker, "shownStatus">;
  private readonly sizes = new ScriptSizes();
  /** By the size that `sizes` gives, which is another object after the file changed. */
  private readonly returns = new WeakMap<ScriptSize, ReturnText | null>();
  /** Counts per environment and process, kept until the next full refresh, so typing never reads the scripts again. */
  private readonly summaries = new Map<string, Promise<ScriptsSummary>>();
  private readonly allCode = new Map<string, string[][]>();
  /** What the tooltip of a script row says above the code. */
  private readonly tooltips = new WeakMap<BmlTreeNode, string>();
  private attributesSortMode: AttributeSortMode = "name";
  readonly onDidChangeTreeData = this.emitter.event;

  private readonly tasks: CpqTaskStore;
  /** Per environment folder, and the CPQ name per downloaded library. Read again when a file changed. */
  private readonly marks = new Map<string, DownloadedMarks>();
  private readonly cpqNames = new Map<string, string>();
  private readonly leftOut = new Map<string, boolean>();
  private readonly searches: SearchSource;
  private messages: () => readonly Pick<AccessMessage, "title" | "text">[] = () => [];
  private readonly versions: Pick<ScriptVersions, "conflict">;
  private readonly people: UserRows | undefined;
  private readonly parents = new WeakMap<BmlTreeNode, BmlTreeNode | undefined>();

  constructor(service: EnvironmentService, output: vscode.OutputChannel, resources: string, statuses: Pick<ValidationTracker, "shownStatus">, tasks: CpqTaskStore, searches: SearchSource, versions: Pick<ScriptVersions, "conflict"> = { conflict: () => undefined }, people?: UserRows) {
    this.people = people;
    this.versions = versions;
    this.searches = searches;
    this.tasks = tasks;
    this.statuses = statuses;
    this.resources = resources;
    this.service = service;
    this.output = output;
  }

  /** Messages of the administrator that were not seen yet, at the top. */
  showMessages(messages: () => readonly Pick<AccessMessage, "title" | "text">[]): void {
    this.messages = messages;
    this.refresh({ keepCounts: true });
  }

  /** `keepCounts` only paints the rows again, for changes while the user types. */
  refresh({ keepCounts = false } = {}): void {
    if (!keepCounts) {
      this.summaries.clear();
      this.allCode.clear();
      this.marks.clear();
      this.cpqNames.clear();
    }
    this.emitter.fire(undefined);
  }

  toggleAttributesSort(): void {
    this.attributesSortMode = this.attributesSortMode === "name" ? "dateModified" : "name";
    this.refresh();
  }

  async getTreeItem(node: BmlTreeNode): Promise<vscode.TreeItem> {
    if (node.person !== undefined) return personItem(node, node.person);
    const item = this.itemOf(node);
    if (node.kind === "script" && node.path !== undefined) {
      const status = await this.statuses.shownStatus(node.path);
      if (status !== null) {
        item.iconPath = new vscode.ThemeIcon("file-code", statusThemeColor(status.color));
        const words = [node.description, status.words].filter((part) => part !== undefined && part !== "").join(" · ");
        item.description = withProblemBadge(words, problemBadgeCount(diagnosticsOf(node.path)));
        item.tooltip = status.tooltip;
        if (status.mark.startsWith("M")) item.contextValue += "Changed";
      }
      const conflict = this.versions.conflict(node.path);
      if (conflict !== undefined) {
        const words = conflict.cpq === null ? "Deleted on CPQ" : "Conflict: CPQ changed it too";
        item.iconPath = new vscode.ThemeIcon("warning", new vscode.ThemeColor("charts.red"));
        item.description = [words, item.description].filter((part) => part !== undefined && part !== "").join(" · ");
        item.tooltip = `${words}. Right-click and choose Resolve Conflicts with CPQ. Save and Deploy wait until then.\n${String(item.tooltip ?? "")}`;
        item.contextValue = `${scriptTargetOf(node.path)?.kind === "util" ? "bmlUtilScript" : "bmlScript"}Conflict`;
      }
      if (this.isLeftOut(node.path)) {
        item.description = [item.description, NOT_CHECKED].filter((part) => part !== undefined && part !== "").join(" · ");
        item.tooltip = [item.tooltip, "Not checked: a .bmlrules.json leaves it out, so only syntax errors are shown."].filter((part) => part !== undefined).join("\n");
      }
      const size = await this.sizes.of(node.path);
      if (size !== null) item.tooltip = [item.tooltip, sizeTooltip(size)].filter((part) => part !== undefined).join("\n");
      return item;
    }
    if ((node.kind === "allCodeScript" || node.kind === "openWorkspaceScript") && node.path !== undefined) {
      if (node.kind === "openWorkspaceScript") item.contextValue = node.description?.includes(NOT_IN_CPQ) === true ? "bmlWorkspaceNew" : "bmlWorkspaceCopy";
      const size = await this.sizes.of(node.path);
      const mark = node.kind === "allCodeScript" ? this.downloadedMark(node.path) : undefined;
      if (mark !== undefined) {
        item.description = mark.text;
        if (mark.library !== null) {
          item.tooltip = `${node.tooltip}\nAlso ${mark.text} as ${mark.library.variableName}`;
          item.contextValue = "bmlAllCodeDownloaded";
        }
      }
      if (size !== null) {
        const result = node.isNumbered === true ? this.returnOf(node.path, size) : null;
        if (result !== null) item.label = result.label;
        item.description = [result === null ? "" : node.label, counted(size.total, "line"), node.description, mark?.text].filter((part) => part !== undefined && part !== "").join(" · ");
        item.tooltip = `${item.tooltip}${result === null || result.full === result.label ? "" : `\n${result.full}`}\n${sizeTooltip(size)}`;
      }
      const modified = node.isNumbered === true ? modifiedOf(node.path) : "";
      if (modified !== "") item.description = [item.description, `modified ${modified}`].filter((part) => part !== undefined && part !== "").join(" · ");
      // VS Code asks for the tooltip when the mouse is on the row: `resolveTreeItem` adds the code to it.
      this.tooltips.set(node, String(item.tooltip ?? ""));
      item.tooltip = undefined;
      return item;
    }
    const summary = await this.summaryOf(node);
    if (summary !== null && summary.scripts > 0) {
      item.description = [node.description, sizeText(summary)].filter((part) => part !== undefined && part !== "").join(" · ");
      item.tooltip = `${sizeText(summary)}\n${sizeTooltip(summary.size)}`;
    }
    if (node.groupKind === "commerceProcess") this.addLastDeployment(item, node);
    return item;
  }

  private addLastDeployment(item: vscode.TreeItem, { customerName, environmentName, processVarName }: BmlTreeNode): void {
    const owner = customerName === undefined || environmentName === undefined ? null : this.service.findEnvironment(customerName, environmentName);
    const last = owner === null || processVarName === undefined ? undefined : this.tasks.lastDeployment(owner, processVarName);
    if (last === undefined) return;
    const now = Date.now();
    item.description = [item.description, lastDeploymentText(last, now)].filter((part) => part !== undefined && part !== "").join(" · ");
    item.tooltip = [item.tooltip, lastDeploymentTooltip(last, now)].filter((part) => part !== undefined && part !== "").join("\n\n");
  }

  /** Commerce Operations is not offered on production. An environment that is no longer in the settings gets nothing either. */
  private isForOperations({ customerName, environmentName }: BmlTreeNode): boolean {
    const found = customerName === undefined || environmentName === undefined ? null : this.service.findEnvironment(customerName, environmentName);
    return found !== null && canRunCommerceOperation(found.environment.type);
  }

  /** Kept until a rules file changes, because the rows are painted again while the user types. */
  private isLeftOut(path: string): boolean {
    const known = this.leftOut.get(path) ?? scriptRules(path, this.output).isLeftOut;
    this.leftOut.set(path, known);
    return known;
  }

  /** After a change of a rules file; the caller refreshes the rows. */
  forgetRules(): void {
    this.leftOut.clear();
  }

  /** The scripts below an environment, BML, Util Libraries, Commerce or process row, as the Explorer shows them; null for any other row. */
  private async summaryOf(node: BmlTreeNode): Promise<ScriptsSummary | null> {
    const { envPath } = node;
    if (envPath === undefined) return null;
    const one = (process: string | undefined): Promise<ScriptsSummary> => this.summaryOfFolder(envPath, process);
    const processes = (): Promise<ScriptsSummary>[] => this.libraryProcesses(node).map((p) => one(p.name));
    let parts: Promise<ScriptsSummary>[];
    if (node.kind === "environment" || (node.kind === "group" && node.groupKind === "bml")) parts = [one(undefined), ...processes()];
    else if (node.kind !== "group") return null;
    else if (node.groupKind === "commerce") parts = processes();
    else if (node.groupKind === "util") parts = [one(undefined)];
    else if (node.groupKind === "commerceProcess") parts = [one(node.processVarName)];
    else return null;
    const found = await Promise.all(parts);
    return {
      scripts: found.reduce((sum, s) => sum + s.scripts, 0),
      undeployed: found.reduce((sum, s) => sum + s.undeployed, 0),
      size: addSizes(found.map((s) => s.size)),
    };
  }

  /** The scripts of a process, or the util libraries without one. */
  private summaryOfFolder(envPath: string, process: string | undefined): Promise<ScriptsSummary> {
    const key = `${envPath}|${process ?? ""}`;
    const known = this.summaries.get(key);
    if (known !== undefined) return known;
    const read = async (): Promise<ScriptsSummary> => {
      const scripts = scriptsOf(envPath, process);
      const [statuses, sizes] = await Promise.all([
        Promise.all(scripts.map((s) => this.statuses.shownStatus(s.path))),
        Promise.all(scripts.map((s) => this.sizes.of(s.path))),
      ]);
      return { scripts: scripts.length, undeployed: statuses.filter((s) => s?.undeployed).length, size: addSizes(sizes.filter((s) => s !== null)) };
    };
    const summary = read();
    this.summaries.set(key, summary);
    return summary;
  }

  /** The scripts of All Code that the Explorer shows. Copies in the Open Workspace are always shown. */
  private shownInAllCode(path: string): ShownScripts {
    const selected = this.service.selectedProcesses(join(path, ALL_CODE_INDEX_FILE));
    const { processes } = readAllCodeIndex(dirname(path));
    return {
      hideLibraries: vscode.workspace.getConfiguration("argano.bml").get("globalWorkspace.hideLibraries", false),
      isExcluded: (segments) => isExcludedScript(segments, processes, selected),
    };
  }

  /** Named as in All Code, with the variable name that BML uses behind it. */
  private libraryRows(envPath: string, process: string | undefined): BmlTreeNode[] {
    const nameOfLibrary = (path: string): string => {
      const name = this.cpqNames.get(path) ?? cpqNameIn(path) ?? "";
      this.cpqNames.set(path, name);
      return name;
    };
    return scriptsOf(envPath, process)
      .map(({ label: variableName, path }): BmlTreeNode => {
        const name = nameOfLibrary(path) || variableName;
        return { kind: "script", label: `${name}.bml`, description: name === variableName ? "" : variableName, variableName, path };
      })
      .sort((a, b) => a.label.localeCompare(b.label));
  }

  private returnOf(path: string, size: ScriptSize): ReturnText | null {
    const known = this.returns.get(size);
    if (known !== undefined) return known;
    const found = returnTextOf(textAt(path) ?? "");
    this.returns.set(size, found);
    return found;
  }

  /** The downloaded library of a row of All Code; undefined when it was not downloaded. */
  downloadedMark(path: string): DownloadedMark | undefined {
    const root = workspaceScriptOf(path)?.root;
    if (root === undefined) return undefined;
    const marks = this.marks.get(root) ?? new DownloadedMarks(root, this.service.selectedProcesses(path));
    this.marks.set(root, marks);
    return marks.of(path);
  }

  /** The files of All Code change only when Get All Code runs, which refreshes everything. */
  private allCodeFiles(path: string): string[][] {
    const known = this.allCode.get(path);
    if (known !== undefined) return known;
    const files = scriptFilesIn(path);
    this.allCode.set(path, files);
    return files;
  }

  private allCodeRow(path: string): Pick<BmlTreeNode, "description" | "tooltip"> {
    const { text, reasons } = allCodeCount(this.allCodeFiles(path), this.shownInAllCode(path), readAllCodeIndex(dirname(path)).totals);
    return { description: text, tooltip: ["Every script of this environment, read-only", ...(reasons.length === 0 ? [] : ["Not shown:", ...reasons])].join("\n") };
  }

  private searchOf({ customerName, environmentName }: Pick<BmlTreeNode, "customerName" | "environmentName">): BmlSearch | undefined {
    return customerName === undefined || environmentName === undefined ? undefined : this.searches.of(customerName, environmentName);
  }

  private workspaceRows({ customerName, environmentName }: BmlTreeNode, envPath: string): BmlTreeNode[] {
    const path = join(envPath, ALL_CODE_FOLDER);
    const copies = join(envPath, OPEN_WORKSPACE_FOLDER);
    const hasCopies = scriptFilesIn(copies).length > 0;
    const row = { customerName, environmentName };
    const search = this.searchOf(row);
    return [
      existsSync(path)
        ? { ...row, kind: "allCode", label: "All Code [WIP]", ...this.allCodeRow(path), path }
        : { ...row, kind: "allCodeMissing", label: "All Code [WIP]", description: `run step ${setupStepNumber(ALL_CODE_STEP)}`, tooltip: `Open Manage Customer Environments and run ${setupStepTitle(ALL_CODE_STEP)}.` },
      { ...row, kind: "bmlSearch", label: "BML Search", description: search === undefined ? "" : `${search.text} (${search.results.length}${search.hidden === 0 ? "" : `, ${search.hidden} hidden`})`, tooltip: "Search the code of every script on the CPQ server" },
      { ...row, kind: "openWorkspace", label: "Open Workspace", description: hasCopies ? "" : "empty", tooltip: "Your copies, which you can edit. To add one, open a script of All Code or a search result and choose Edit in Open Workspace, or write a new script with the + button.", path: copies },
    ];
  }

  private savedOf({ customerName }: Pick<BmlTreeNode, "customerName">): SavedSearch[] {
    return customerName === undefined ? [] : (this.searches.savedOf?.(customerName) ?? []);
  }

  private savedRow({ customerName, environmentName }: BmlTreeNode): BmlTreeNode {
    const count = this.savedOf({ customerName }).length;
    return { kind: "savedSearches", label: "Saved Searches", description: count === 0 ? "none yet" : String(count), tooltip: "Searches that you saved for this customer, for all its environments. Right-click to import one.", customerName, environmentName };
  }

  private searchRows(node: BmlTreeNode): BmlTreeNode[] {
    const { customerName, environmentName } = node;
    if (customerName === undefined || environmentName === undefined) return [];
    return (this.searchOf(node)?.results ?? []).map((result, resultIndex): BmlTreeNode => {
      const label = shownNameOf(result.name, result.segments);
      // The row is not in a folder of its Rule group, so the group is beside the name.
      const { category, scriptType } = categoryOf(result.segments);
      const group = category === "Configuration" ? (scriptType?.group ?? "") : "";
      const about = [group, result.kind, result.place].filter((part) => part !== "").join(", ");
      const localVersion = this.searches.versionOf?.(customerName, environmentName, result) ?? undefined;
      const mark = result.onlyLocal !== undefined ? "only on this computer" : localVersion?.isUncertain === true ? "not certain" : localVersion?.isSame === false ? "different on this computer" : "";
      const where = localVersion === undefined ? "Not on this computer" : `On this computer: ${LOCAL_VERSION_WORDS[localVersion.kind]}${localVersion.isUncertain === true ? `\n${NOT_CERTAIN}` : ""}`;
      return {
        kind: "bmlSearchResult",
        label,
        description: [mark, result.size === undefined ? "" : counted(result.size.total, "line"), about].filter((part) => part !== "").join(" · "),
        tooltip: [result.name, about, where, ...linesAbout(result, localVersion)].join("\n"),
        customerName,
        environmentName,
        resultIndex,
        ...(localVersion === undefined ? {} : { localVersion }),
        // With the same code there is one version to open, and that is the one the user can work with.
        side: result.onlyLocal === undefined && localVersion?.isSame !== true ? "server" : "local",
      };
    });
  }

  /** Both versions of a result that differs. */
  private versionRows({ customerName, environmentName, resultIndex, localVersion }: BmlTreeNode): BmlTreeNode[] {
    if (localVersion?.isSame !== false) return [];
    const row = { kind: "bmlSearchVersion" as const, customerName, environmentName, resultIndex };
    return [
      { ...row, label: "On the CPQ server", tooltip: "Open the version of the CPQ server, read-only", side: "server" },
      { ...row, label: "On this computer", description: LOCAL_VERSION_WORDS[localVersion.kind], tooltip: "Open this version and select its row", side: "local", localVersion },
    ];
  }

  /** VS Code asks for this when the mouse is on a row without a tooltip: a preview, so the user need not open the script. */
  resolveTreeItem(item: vscode.TreeItem, node: BmlTreeNode): vscode.TreeItem {
    const about = this.tooltips.get(node);
    if (about !== undefined && node.path !== undefined) {
      const tooltip = new vscode.MarkdownString();
      tooltip.appendText(about);
      tooltip.appendCodeblock(previewText(textAt(node.path) ?? "", []), "bml");
      item.tooltip = tooltip;
      return item;
    }
    const search = node.kind === "bmlSearchResult" ? this.searchOf(node) : undefined;
    const result = search?.results[node.resultIndex ?? -1];
    if (search === undefined || result === undefined) return item;
    const tooltip = new vscode.MarkdownString();
    tooltip.appendText(node.tooltip ?? result.name);
    tooltip.appendCodeblock(previewText(result.code, matcherOf(search).ranges(result.code)), "bml");
    item.tooltip = tooltip;
    return item;
  }

  private itemOf(node: BmlTreeNode): vscode.TreeItem {
    const expandableAttribute = node.kind === "attribute" && node.menuItems !== undefined && node.menuItems.length > 0;
    const leaf =
      node.kind === "accessMessage" ||
      node.kind === "script" ||
      node.kind === "allCodeScript" ||
      node.kind === "openWorkspaceScript" ||
      (node.kind === "openWorkspace" && node.description === "empty") ||
      node.kind === "allCodeMissing" ||
      node.kind === "configMissing" ||
      (node.kind === "configProduct" && configChildren(node).length === 0) ||
      (node.kind === "bmlSearchResult" && node.localVersion?.isSame !== false) ||
      node.kind === "bmlSearchVersion" ||
      (node.kind === "savedSearches" && this.savedOf(node).length === 0) ||
      node.kind === "savedSearch" ||
      (node.kind === "dataTable" && (node.table?.indexes.length ?? 0) === 0) ||
      node.kind === "dataTableIndex" ||
      node.kind === "notFetched" ||
      node.kind === "invalidDataTables" ||
      node.kind === "notFetchedAttributes" ||
      node.kind === "invalidAttributes" ||
      node.kind === "notFetchedSystemAttributes" ||
      node.kind === "menuItem" ||
      node.kind === "metadataFile" ||
      node.kind === "document" ||
      node.kind === "inbuiltFunction" ||
      node.kind === "taskProblem" ||
      node.kind === "cpqTask" ||
      node.kind === "moreTasks" ||
      (node.kind === "attribute" && !expandableAttribute);
    const item = new vscode.TreeItem(
      node.label,
      leaf ? vscode.TreeItemCollapsibleState.None : vscode.TreeItemCollapsibleState.Collapsed,
    );
    item.description = node.description;
    // A search result gets its tooltip in `resolveTreeItem`, because that one has code in it.
    if (node.tooltip !== undefined && node.kind !== "bmlSearchResult") item.tooltip = node.tooltip;
    if (node.kind === "globalWorkspace") item.iconPath = new vscode.ThemeIcon("globe");
    else if (node.kind === "allCode") {
      item.iconPath = new vscode.ThemeIcon("files");
      item.contextValue = "bmlAllCode";
    }
    else if (node.kind === "allCodeFolder") {
      // Only in All Code: a rule of the Open Workspace is there already.
      const isRule = node.allCode?.rule !== undefined && !isOpenWorkspacePath(join(node.path ?? "", "x"));
      item.contextValue = `${isRule ? "bmlRule" : "bmlCodeFolder"}${node.inRule === true && (node.allCode?.files.length ?? 0) > 1 ? "Several" : ""}`;
      item.iconPath = node.allCode?.isUnknownType === true ? themeIcon("warning", "list.warningForeground") : new vscode.ThemeIcon(node.allCode?.isProduct === true ? "package" : node.allCode?.rule !== undefined ? "law" : "folder");
    }
    else if (node.kind === "configProduct") {
      item.iconPath = new vscode.ThemeIcon("package");
      item.command = { title: "Open Configuration Attributes", command: "argano.bml.openConfigAttributes", arguments: [node] };
    } else if (node.kind === "allCodeMissing" || node.kind === "configMissing") {
      item.iconPath = new vscode.ThemeIcon(node.kind === "allCodeMissing" ? "files" : "symbol-property");
      item.command = { title: "Manage Customer Environments", command: "argano.bml.manageEnvironments" };
    } else if (node.kind === "bmlSearch") {
      item.iconPath = new vscode.ThemeIcon("search");
      item.contextValue = "bmlSearch";
      item.command = { title: "BML Search", command: "argano.bml.searchCode", arguments: [node] };
      if (item.collapsibleState !== vscode.TreeItemCollapsibleState.None) item.collapsibleState = vscode.TreeItemCollapsibleState.Expanded;
    } else if (node.kind === "accessMessage") {
      item.iconPath = new vscode.ThemeIcon("megaphone");
      item.contextValue = "bmlAccessMessage";
      item.tooltip = `${node.label}\n${node.description ?? ""}`;
      item.command = { title: "Show My Access", command: "argano.bml.showMyAccess" };
    } else if (node.kind === "savedSearches") {
      item.iconPath = new vscode.ThemeIcon("bookmark");
      item.contextValue = "bmlSavedSearches";
    } else if (node.kind === "savedSearch") {
      item.iconPath = new vscode.ThemeIcon("search");
      item.contextValue = "bmlSavedSearch";
      item.command = { title: "Open Saved Search", command: "argano.bml.openSavedSearch", arguments: [node] };
    } else if (node.kind === "bmlSearchResult" || node.kind === "bmlSearchVersion") {
      item.iconPath = new vscode.ThemeIcon(node.kind === "bmlSearchResult" ? "file-code" : node.side === "local" ? "device-desktop" : "cloud");
      if (node.kind === "bmlSearchResult") item.contextValue = node.localVersion === undefined ? "bmlSearchResult" : "bmlSearchResultLocal";
      item.command = { title: "Show Search Result", command: "argano.bml.openSearchResult", arguments: [node] };
    }
    else if (node.kind === "openWorkspace") {
      item.iconPath = new vscode.ThemeIcon("edit");
      item.contextValue = "bmlOpenWorkspace";
    }
    else if ((node.kind === "allCodeScript" || node.kind === "openWorkspaceScript") && node.path !== undefined) {
      item.iconPath = new vscode.ThemeIcon(node.kind === "allCodeScript" ? "lock" : "file-code");
      item.command = { title: "Open BML Script", command: "argano.bml.openExplorerScript", arguments: [vscode.Uri.file(node.path)] };
      if (node.kind === "allCodeScript") item.contextValue = "bmlAllCodeScript";
    } else if (node.kind === "customer") {
      item.iconPath = new vscode.ThemeIcon("organization");
      item.contextValue = "bmlCustomer";
    } else if (node.kind === "environment") {
      item.iconPath = new vscode.ThemeIcon("server-environment");
      item.contextValue = "bmlEnvironment";
    } else if (node.kind === "group") {
      const decoration = node.groupKind === undefined ? undefined : GROUP_DECORATION[node.groupKind];
      item.iconPath = new vscode.ThemeIcon(decoration?.icon ?? "folder-library");
      if (decoration !== undefined) item.contextValue = decoration.contextValue;
      if (node.groupKind === "commerceAttributes") item.command = openAttributes(node);
      if (node.groupKind === "tasks") {
        item.command = { title: "Search Tasks", command: "argano.bml.searchTasks", arguments: [node] };
        if (this.taskRows(node).length === 0) item.collapsibleState = vscode.TreeItemCollapsibleState.None;
      }
      if (node.groupKind === "commerceProcess" && !this.isForOperations(node)) item.contextValue = "commerceProcessGroupProd";
    } else if (node.kind === "script" && node.path !== undefined) {
      item.contextValue = scriptTargetOf(node.path)?.kind === "util" ? "bmlUtilScript" : "bmlScript";
      item.iconPath = new vscode.ThemeIcon("file-code");
      item.resourceUri = vscode.Uri.file(node.path);
      item.description = withProblemBadge(node.description, problemBadgeCount(diagnosticsOf(node.path)));
      item.command = { title: "Open BML Script", command: "argano.bml.openExplorerScript", arguments: [vscode.Uri.file(node.path)] };
    } else if (node.kind === "dataTable" && node.envPath !== undefined && node.customerName !== undefined && node.environmentName !== undefined && node.tableName !== undefined) {
      const look = TABLE_LOOKS[node.table?.severity ?? "none"];
      item.iconPath = themeIcon(node.table?.large ? LARGE_TABLE_ICON : look.icon, look.color);
      item.contextValue = "bmlDataTable";
      const args: OpenDataTableArgs = {
        customer: node.customerName,
        environmentName: node.environmentName,
        envPath: node.envPath,
        tableName: node.tableName,
      };
      item.command = { title: "Open Data Table", command: "argano.bml.openDataTable", arguments: [args] };
    } else if (node.kind === "dataTableFolder") {
      item.iconPath = node.warning ? themeIcon(TABLE_LOOKS.warning.icon, TABLE_LOOKS.warning.color) : themeIcon("folder");
    } else if (node.kind === "dataTableIndex" && node.index !== undefined) {
      item.iconPath = themeIcon("list-ordered", INDEX_STATES[node.index.state].color);
      item.contextValue = "bmlDataTableIndex";
    } else if (node.kind === "notFetched" || node.kind === "invalidDataTables") {
      item.iconPath = new vscode.ThemeIcon(node.kind === "invalidDataTables" ? "warning" : "cloud-download");
      item.command = fetchDataTablesCommandArgs(this.service, node.customerName, node.environmentName);
    } else if (node.kind === "notFetchedAttributes" || node.kind === "invalidAttributes") {
      item.iconPath = new vscode.ThemeIcon(node.kind === "invalidAttributes" ? "warning" : "cloud-download");
      item.command = fetchAttributesCommandArgs(this.service, node.customerName, node.environmentName);
    } else if (node.kind === "notFetchedSystemAttributes") {
      item.iconPath = new vscode.ThemeIcon("cloud-download");
      const selected = node.customerName === undefined || node.environmentName === undefined ? null : this.service.findEnvironment(node.customerName, node.environmentName);
      if (selected !== null) item.command = { title: "Fetch System Attributes", command: "argano.bml.fetchSystemAttributes", arguments: [selected] };
    } else if (node.kind === "attributeProcess" || node.kind === "attributeLevel" || node.kind === "attributeSystem") {
      item.iconPath = new vscode.ThemeIcon("symbol-namespace");
      if (node.kind !== "attributeLevel") {
        item.contextValue = "bmlAttributeList";
        item.command = openAttributes(node);
      }
    } else if (node.kind === "attributeUsageType") {
      item.iconPath = new vscode.ThemeIcon("symbol-class");
    } else if (node.kind === "attributeType") {
      item.iconPath = new vscode.ThemeIcon("symbol-type-parameter");
    } else if (node.kind === "attribute") {
      item.iconPath = new vscode.ThemeIcon(expandableAttribute || node.configAttributes?.some(isMenu) === true ? "symbol-enum" : "symbol-field");
      item.contextValue = "bmlAttribute";
    } else if (node.kind === "metadataFile") {
      item.iconPath = themeIcon(node.path === undefined ? "circle-slash" : "markdown");
      // "default" is the text editor, also when the user opens Markdown files as a preview.
      item.command = node.path === undefined
        ? { title: "Manage Customer Environments", command: "argano.bml.manageEnvironments", arguments: [{ customerName: node.customerName, environmentName: node.environmentName }] }
        : node.readOnly
          ? { title: "Open Metadata File", command: "argano.bml.openGeneratedFile", arguments: [node.path] }
          : { title: "Open Metadata File", command: "vscode.openWith", arguments: [vscode.Uri.file(node.path), "default"] };
    } else if (node.kind === "document") {
      item.iconPath = themeIcon("file-text");
      item.contextValue = "bmlDocument";
      item.command = { title: "Open Developer Document", command: "argano.bml.openDeveloperDocument", arguments: [node] };
    } else if (node.kind === "taskProblem") {
      item.iconPath = themeIcon("warning");
    } else if (node.kind === "cpqTask" && node.task !== undefined) {
      item.iconPath = themeIcon(TASK_LOOKS[node.task.outcome].icon);
      item.contextValue = node.watching === "on" ? "cpqTaskWatched" : node.watching === "off" ? "cpqTaskOpen" : "cpqTask";
      item.command = { title: "Show Task", command: "argano.bml.searchTasks", arguments: [node] };
    } else if (node.kind === "moreTasks") {
      item.iconPath = themeIcon("ellipsis");
      item.command = { title: "Show More Tasks", command: "argano.bml.showMoreTasks", arguments: [node] };
    } else if (node.functionPage !== undefined) {
      item.iconPath = new vscode.ThemeIcon(FUNCTION_ICONS[node.kind] ?? "book");
      item.command = { title: "Open Documentation", command: OPEN_FUNCTION_DOC_COMMAND, arguments: [node.functionPage] };
    } else if (node.kind === "menuItem") {
      item.iconPath = new vscode.ThemeIcon("symbol-enum-member");
    }
    return item;
  }

  getChildren(element?: BmlTreeNode): BmlTreeNode[] {
    const children = this.childrenOf(element);
    for (const child of children) this.parents.set(child, element);
    return children;
  }

  /** VS Code asks for it to select a row. */
  getParent(node: BmlTreeNode): BmlTreeNode | undefined {
    return this.parents.get(node);
  }

  /** The row of a script, or null when the Explorer does not show it. */
  rowOf(path: string): BmlTreeNode | null {
    const target = normalizePath(path).toLowerCase();
    const isBelow = (folder: string | undefined): boolean => folder !== undefined && target.startsWith(`${normalizePath(folder).toLowerCase()}/`);
    const canHold = ({ kind, groupKind, envPath, path: root, allCode }: BmlTreeNode): boolean => {
      if (kind === "customer" || kind === "environment") return envPath === undefined || isBelow(envPath);
      if (kind === "group") return isBelow(envPath) && (groupKind === "bml" || groupKind === "util" || groupKind === "commerce" || groupKind === "commerceProcess");
      if (kind === "globalWorkspace") return isBelow(envPath);
      if (kind === "allCodeFolder") return isBelow(root) && allCode !== undefined && hasFile(allCode, target.slice(normalizePath(root ?? "").length + 1));
      return (kind === "allCode" || kind === "openWorkspace") && isBelow(root);
    };
    const visit = (parent: BmlTreeNode | undefined): BmlTreeNode | null => {
      for (const child of this.getChildren(parent)) {
        const isScript = child.kind === "script" || child.kind === "allCodeScript" || child.kind === "openWorkspaceScript";
        if (isScript && child.path !== undefined && normalizePath(child.path).toLowerCase() === target) return child;
        const found = canHold(child) ? visit(child) : null;
        if (found !== null) return found;
      }
      return null;
    };
    return visit(undefined);
  }

  /** Draws the rows again when a user or group is beyond the first rows of its list, so that it gets one. */
  addPerson(opened: OpenedByLink): void {
    if (this.people?.ask(opened) === true) this.refresh({ keepCounts: true });
  }

  /** The row of a user or a group, or null when the Explorer does not show it. */
  rowOfPerson({ customer, environment, kind, key }: OpenedByLink): BmlTreeNode | null {
    const top = this.getChildren().filter((row) => row.kind === "customer" && row.customerName === customer)
      .flatMap((row) => this.getChildren(row)).filter((row) => row.environmentName === environment)
      .flatMap((row) => this.getChildren(row)).filter((row) => row.kind === (kind === "user" ? "usersTop" : "userGroupsTop"))
      .flatMap((row) => this.getChildren(row));
    const rows = kind === "group" ? top : top.flatMap((type) => this.getChildren(type));
    return rows.find((row) => (kind === "user" ? row.userKey : row.groupKey) === key) ?? null;
  }

  private childrenOf(element?: BmlTreeNode): BmlTreeNode[] {
    if (element === undefined) {
      const customers = this.service.customers().map((c): BmlTreeNode => ({
        kind: "customer",
        label: c.name,
        description: `${c.environments.length} env${c.environments.length === 1 ? "" : "s"}`,
        customerName: c.name,
      }));
      // Without a customer the Explorer shows how to add one, and a row would take its place.
      return customers.length === 0 ? [] : [...this.messages().map(({ title, text }): BmlTreeNode => ({ kind: "accessMessage", label: title, description: text.replace(/\s+/g, " ").trim() })), ...customers];
    }
    if (element.kind === "customer" && element.customerName !== undefined) {
      const customer = this.service.customers().find((c) => c.name === element.customerName);
      if (customer === undefined) return [];
      return customer.environments.map((e) => ({
        kind: "environment",
        label: environmentTitle(e),
        description: kindWords(e),
        customerName: customer.name,
        environmentName: e.name,
        envPath: this.service.folderOrNew(customer.name, e.name) ?? undefined,
      }));
    }
    if (element.kind === "environment" && element.envPath !== undefined) {
      return [
        {
          kind: "group",
          label: "BML",
          envPath: element.envPath,
          customerName: element.customerName,
          environmentName: element.environmentName,
          groupKind: "bml",
        },
        {
          kind: "group",
          label: "Data Tables",
          envPath: element.envPath,
          customerName: element.customerName,
          environmentName: element.environmentName,
          groupKind: "dataTables",
        },
        {
          kind: "group",
          label: "Commerce Attributes",
          description: this.attributesSortMode === "dateModified" ? "by Date Modified" : undefined,
          envPath: element.envPath,
          customerName: element.customerName,
          environmentName: element.environmentName,
          groupKind: "commerceAttributes",
        },
        {
          kind: "group",
          label: "Configuration Attributes",
          envPath: element.envPath,
          customerName: element.customerName,
          environmentName: element.environmentName,
          groupKind: "configAttributes",
        },
        {
          kind: "group",
          label: "Metadata Files",
          envPath: element.envPath,
          customerName: element.customerName,
          environmentName: element.environmentName,
          groupKind: "metadataFiles",
        },
        ...this.documentsGroup(element),
        {
          kind: "group",
          label: "Tasks",
          description: this.tasksText(element),
          tooltip: "Search the tasks on the CPQ server: data table imports, exports and deploys, and migrations",
          envPath: element.envPath,
          customerName: element.customerName,
          environmentName: element.environmentName,
          groupKind: "tasks",
        },
        ...(this.people?.topRows(element) ?? []),
      ];
    }
    if (element.person !== undefined) return this.people?.childrenOf(element) ?? [];
    if (element.kind === "globalWorkspace" && element.envPath !== undefined) return this.workspaceRows(element, element.envPath);
    if ((element.kind === "allCode" || element.kind === "openWorkspace") && element.path !== undefined) return existsSync(element.path) ? allCodeRows(element.path, element.kind === "allCode" ? arrangeAllCode(this.allCodeFiles(element.path), this.shownInAllCode(element.path)) : arrangeAllCode(scriptFilesIn(element.path), { hideLibraries: false, chosenTypes: readChosenTypes(dirname(element.path)) })) : [];
    if (element.kind === "allCodeFolder" && element.path !== undefined && element.allCode !== undefined) return allCodeRows(element.path, element.allCode, element.inRule === true);
    if (element.kind === "configProduct" || (element.kind === "attributeLevel" && element.configPath !== undefined)) return configChildren(element);
    if (element.kind === "attributeUsageType" && element.configAttributes !== undefined) return configTypeRows(element.configAttributes);
    if (element.kind === "attributeType" && element.configAttributes !== undefined) return element.configAttributes.map(configAttributeRow);
    if (element.kind === "bmlSearch") return [this.savedRow(element), ...this.searchRows(element)];
    if (element.kind === "savedSearches") return this.savedOf(element).map(({ id, name, description }) => ({ kind: "savedSearch", label: name, description: description.replace(/\s+/g, " ").trim(), tooltip: [name, description.trim(), "Click to open and run it."].filter((text) => text !== "").join("\n"), customerName: element.customerName, environmentName: element.environmentName, savedId: id }));
    if (element.kind === "bmlSearchResult") return this.versionRows(element);
    if (element.kind === "group" && element.groupKind === "tasks") return this.taskRows(element);
    if (element.kind === "inbuiltFunctions") return functionFolderNodes(this.resources, this.output);
    if (element.kind === "functionFolder") return functionNodes(this.resources, element.functionPage?.folder, this.output);
    if (element.kind === "group" && element.envPath !== undefined) {
      const { envPath, customerName, environmentName } = element;
      if (element.groupKind === "bml") {
        const group = { kind: "group" as const, envPath, customerName, environmentName };
        return [
          { ...group, label: "Util Libraries", groupKind: "util" },
          { ...group, label: "Commerce", groupKind: "commerce" },
          { kind: "globalWorkspace", label: "Global BML Workspace", tooltip: "The code of the whole site, to read and search", envPath, customerName, environmentName },
          { kind: "inbuiltFunctions", label: "Inbuilt Functions", tooltip: "Oracle's built-in BML functions, by type", functionPage: {} },
        ];
      }
      if (element.groupKind === "commerce") {
        return this.libraryProcesses(element).map((process) => ({
          kind: "group",
          label: this.titleOf(element, process.name),
          processVarName: process.name,
          envPath,
          customerName,
          environmentName,
          groupKind: "commerceProcess",
        }));
      }
      if (element.groupKind === "util" || element.groupKind === "commerceProcess") {
        return this.libraryRows(envPath, element.processVarName);
      }
      if (element.groupKind === "dataTables") {
        const usage = loadDataTableUsage(element.envPath, this.output, this.service.selectedProcessesIn(element.envPath));
        const children = dataTablesExplorerChildren(savedTables(element.envPath, this.output), usage);
        return children.map((child) => {
          if (child.kind === "not-fetched") {
            return {
              kind: "notFetched" as const,
              label: "Not fetched",
              description: "Fetch data tables metadata",
              customerName: element.customerName,
              environmentName: element.environmentName,
              envPath: element.envPath,
            };
          }
          if (child.kind === "invalid") {
            return {
              kind: "invalidDataTables" as const,
              label: "Damaged file",
              description: "Fetch the data tables again",
              customerName: element.customerName,
              environmentName: element.environmentName,
              envPath: element.envPath,
            };
          }
          return {
            kind: "dataTableFolder" as const,
            label: child.name,
            description: child.description,
            tooltip: child.tooltip,
            warning: child.warning,
            tables: child.tables,
            customerName: element.customerName,
            environmentName: element.environmentName,
            envPath: element.envPath,
          };
        });
      }
      if (element.groupKind === "commerceAttributes") {
        return this.commerceAttributesChildren(element);
      }
      if (element.groupKind === "configAttributes") {
        const row = { customerName, environmentName, envPath };
        if (readConfigAttributes(envPath) !== null) return configProductRows({ ...element, configPath: undefined });
        const step = setupStepTitle("fetchConfigAttributes");
        return [{ ...row, kind: "configMissing", label: isConfigFileThere(envPath) ? "Damaged file" : "Not fetched yet", description: `run step ${setupStepNumber("fetchConfigAttributes")}`, tooltip: `Open Manage Customer Environments and run ${step}.` }];
      }
      if (element.groupKind === "documents") {
        return this.documentsOf(element).map(({ path, title, process }) => ({ kind: "document", label: title, description: process === null ? "Util" : this.titleOf(element, process), tooltip: path, path, envPath, customerName, environmentName }));
      }
      if (element.groupKind === "metadataFiles") {
        return metadataFiles(this.libraryProcesses(element).map((p) => p.name)).map((file) => {
          const path = join(envPath, ...file.segments);
          const exists = existsSync(path);
          const tooltip = exists ? path : `Run ${setupStepTitle(file.step)} in Manage Customer Environments to create this file.`;
          return { kind: "metadataFile", label: file.name, description: metadataFileDescription(file.process === undefined ? file : { ...file, process: this.titleOf(element, file.process) }, exists), tooltip, readOnly: file.readOnly, ...(exists ? { path } : {}), customerName, environmentName };
        });
      }
    }
    if (element.kind === "dataTableFolder") {
      const { customerName, environmentName, envPath } = element;
      return (element.tables ?? []).map((table) => ({ kind: "dataTable", label: table.name, tableName: table.name, description: table.description, tooltip: table.tooltip, table, customerName, environmentName, envPath }));
    }
    if (element.kind === "dataTable") {
      return (element.table?.indexes ?? []).map((index) => ({ kind: "dataTableIndex", label: index.name, description: index.description, tooltip: index.tooltip, index }));
    }
    if (element.kind === "attributeProcess" && element.envPath !== undefined && element.processVarName !== undefined) {
      const status = savedAttributes(element.envPath, element.processVarName, this.output);
      return attributeProcessChildren(status, element.customerName, element.environmentName, element.envPath, savedSystemAttributes(element.envPath, this.output));
    }
    if (element.kind === "attributeLevel" && element.attributes !== undefined) {
      return usageTypeGroups(element.attributes).map((g) => ({
        kind: "attributeUsageType" as const,
        label: g.usageType,
        description: String(g.attributes.length),
        attributes: g.attributes,
      }));
    }
    if ((element.kind === "attributeUsageType" || element.kind === "attributeSystem") && element.attributes !== undefined) {
      const { customerName, environmentName, envPath } = element;
      const fetchNode: BmlTreeNode[] = element.incomplete ? [{ kind: "notFetchedSystemAttributes", label: setupStepTitle("fetchSystemAttributes"), customerName, environmentName, envPath }] : [];
      const groups = typeGroups(element.attributes, this.attributesSortMode).map((g) => ({
        kind: "attributeType" as const,
        label: g.type,
        description: String(g.attributes.length),
        attributes: g.attributes,
      }));
      return [...fetchNode, ...groups];
    }
    if (element.kind === "attributeType" && element.attributes !== undefined) {
      return element.attributes.map((attr) => ({
        kind: "attribute" as const,
        label: attr.variableName,
        description: attr.label !== "" ? attr.label : undefined,
        tooltip: formatAttributeTooltip(attr),
        menuItems: isMenuAttribute(attr) ? attr.menuItems : undefined,
      }));
    }
    if (element.kind === "attribute" && element.menuItems !== undefined) {
      return element.menuItems.map((m) => ({
        kind: "menuItem" as const,
        label: m.displayText,
        description: m.value !== m.displayText ? m.value : undefined,
      }));
    }
    return [];
  }

  /** Only with a document in it. */
  private documentsGroup(element: BmlTreeNode): BmlTreeNode[] {
    const { length } = this.documentsOf(element);
    if (length === 0) return [];
    return [{ kind: "group", label: "Developer Documents", description: counted(length, "document"), envPath: element.envPath, customerName: element.customerName, environmentName: element.environmentName, groupKind: "documents" }];
  }

  private documentsOf(element: BmlTreeNode): DocumentFile[] {
    if (element.envPath === undefined || element.customerName === undefined || element.environmentName === undefined) return [];
    const environment = this.service.findEnvironment(element.customerName, element.environmentName)?.environment;
    const isEvery = selectedProcessesOf(environment) === null;
    const saved = environment === undefined ? [] : commerceProcessesOf(environment);
    return documentsIn(element.envPath, (process) => isEvery || saved.some((p) => isSameProcess(p.processVarName, process)));
  }

  /** The selected processes. Until a selection is saved: the default process and every process folder on disk. */
  private libraryProcesses(element: BmlTreeNode): { name: string }[] {
    if (element.envPath === undefined || element.customerName === undefined || element.environmentName === undefined) return [];
    const environment = this.service.findEnvironment(element.customerName, element.environmentName)?.environment;
    const saved = environment === undefined ? [] : commerceProcessesOf(environment).map((p) => ({ name: p.processVarName }));
    if (selectedProcessesOf(environment) !== null) return saved;
    const onDisk = processFolders(element.envPath).filter((name) => !saved.some((p) => isSameProcess(p.name, name)));
    return [...saved, ...onDisk.map((name) => ({ name }))];
  }

  /** The CPQ name and the variable name of a process. */
  private titleOf({ customerName, environmentName }: BmlTreeNode, process: string): string {
    return customerName === undefined || environmentName === undefined ? process : this.service.processTitle(customerName, environmentName, process);
  }

  private taskOwner({ customerName, environmentName }: BmlTreeNode): TaskOwner | null {
    return customerName === undefined || environmentName === undefined ? null : this.service.findEnvironment(customerName, environmentName);
  }

  /** `2 running, 1 failed · as of 14:32`. */
  private tasksText(element: BmlTreeNode): string {
    const owner = this.taskOwner(element);
    const list = owner === null ? undefined : this.tasks.listOf(owner);
    if (owner === null || list === undefined) return "";
    const { running, failed } = countsOf(this.tasks.recordsOf(owner));
    const counts = [running === 0 ? "" : `${running} running`, failed === 0 ? "" : `${failed} failed`].filter((text) => text !== "").join(", ");
    return [counts, asOfText(list.fetchedAt, Date.now())].filter((text) => text !== "").join(" · ");
  }

  /** The tasks of the last search, with the filters of the page. */
  private taskRows(element: BmlTreeNode): BmlTreeNode[] {
    const { customerName, environmentName } = element;
    const place = { customerName, environmentName };
    const owner = this.taskOwner(element);
    const list = owner === null ? undefined : this.tasks.listOf(owner);
    if (owner === null || list === undefined) return [];
    const now = Date.now();
    const { shown, more } = this.tasks.rowsOf(owner);
    const problems = list.problems.map((problem): BmlTreeNode => ({ kind: "taskProblem", label: "Not complete", description: problem, tooltip: problem }));
    const rows = shown.map(({ task, goneAt }): BmlTreeNode => ({
      kind: "cpqTask",
      label: task.name,
      description: [taskDescription(task, now), task.category, goneAt === null ? "" : "no longer on CPQ"].filter((text) => text !== "").join(" · "),
      tooltip: taskTooltip(task, now),
      task,
      watching: this.tasks.isWatched(owner, taskKey(task)) ? "on" : isOpen({ task, goneAt, detailsAt: null }) ? "off" : undefined,
      ...place,
    }));
    return [...problems, ...rows, ...(more === 0 ? [] : [{ kind: "moreTasks" as const, label: "Show More", description: `${more} older`, ...place }])];
  }

  private commerceAttributesChildren(element: BmlTreeNode): BmlTreeNode[] {
    if (element.envPath === undefined || element.customerName === undefined || element.environmentName === undefined) return [];
    const selected = this.service.findEnvironment(element.customerName, element.environmentName);
    if (selected === null) return [];
    const processes = commerceProcessesOf(selected.environment);
    const system = savedSystemAttributes(element.envPath, this.output);
    const { envPath } = element;
    const statuses = processes.map((proc) => savedAttributes(envPath, proc.processVarName, this.output));
    const systemNode = systemAttributesNode(system, statuses.flatMap((s) => (s.status === "ok" ? [s.file] : [])), element);
    return [systemNode, ...processes.map((proc) => ({
      kind: "attributeProcess" as const,
      label: this.titleOf(element, proc.processVarName),
      processVarName: proc.processVarName,
      customerName: element.customerName,
      environmentName: element.environmentName,
      envPath: element.envPath,
    }))];
  }
}
