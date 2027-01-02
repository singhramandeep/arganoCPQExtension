// Every action that the extension records, with the permission it needs. A command, a page action or an AI tool that is not
// here does not compile, or fails test/shared/permissions.test.ts. What a level refuses comes from cpq-calls.ts, not from here.

import type { PermissionId } from "./service-contract.ts";

interface ActionInfo {
  /** Null: always allowed, because it only shows something or changes only files on this computer. */
  permission: PermissionId | null;
  /** Without an argument it works on the script in the editor, so that script is recorded. */
  usesActiveScript?: true;
}

const FREE = { permission: null } as const;
const SCRIPT = { permission: null, usesActiveScript: true } as const;
const SEARCH = { permission: "bmlSearch" } as const;
const DOWNLOAD = { permission: "downloadCode" } as const;

/** The commands, without `argano.bml.`. */
export const COMMAND_ACTIONS = {
  addAttributeToMeta: SCRIPT,
  addLibraryToMeta: SCRIPT,
  addParameterToMeta: SCRIPT,
  analyzeCode: FREE,
  checkForUpdates: FREE,
  clearSavedReviews: FREE,
  clearTaskCache: FREE,
  commentAllPrints: SCRIPT,
  commentPrintStatement: SCRIPT,
  commentUnusedVariables: SCRIPT,
  compareLibraries: FREE,
  compareScripts: FREE,
  compareSelected: FREE,
  compareWithFetched: SCRIPT,
  convertAllStringConcats: SCRIPT,
  convertJsonArrayLoop: SCRIPT,
  convertSelectionToStringBuilder: SCRIPT,
  convertToStringBuilder: SCRIPT,
  copyName: FREE,
  copyVariableName: FREE,
  createDeveloperDocument: { permission: "documentsZip", usesActiveScript: true },
  deleteCustomer: FREE,
  deleteEnvironment: FREE,
  deleteEnvironmentFolder: FREE,
  deleteModifications: SCRIPT,
  deleteSavedSearch: SEARCH,
  deleteUsersAndGroups: FREE,
  deleteWorkspaceScript: SCRIPT,
  deployProcess: { permission: "commerceOperations" },
  deployToServer: { permission: "deploy", usesActiveScript: true },
  describeCopy: SCRIPT,
  downloadEnvironment: DOWNLOAD,
  duplicateSavedSearch: SEARCH,
  editMetadata: SCRIPT,
  editRule: FREE,
  editUser: { permission: "manageCpqUsers" },
  exportSavedSearch: SEARCH,
  exportZip: { permission: "documentsZip" },
  fetchAttributeDetails: FREE,
  fetchCommerceAttributes: FREE,
  fetchConfigAttributes: FREE,
  fetchDataTables: FREE,
  fetchSystemAttributes: FREE,
  generateDataTablesReport: FREE,
  generateMetadata: SCRIPT,
  generateOrUpdateMetadata: SCRIPT,
  getAllCode: DOWNLOAD,
  getUsersAndGroups: FREE,
  getLatestFromServer: { permission: "downloadCode", usesActiveScript: true },
  getStarted: FREE,
  hideInternalFiles: FREE,
  importSavedSearch: SEARCH,
  includeInChecks: SCRIPT,
  insertExample: FREE,
  leaveOutOfChecks: SCRIPT,
  manageEnvironments: FREE,
  markVariableVerified: SCRIPT,
  moveToLibrary: SCRIPT,
  newLibrary: FREE,
  newWorkspaceScript: FREE,
  openAttributesPanel: FREE,
  openConfigAttributes: FREE,
  openDataTable: FREE,
  openDeveloperDocument: SCRIPT,
  openDownloadedLibrary: FREE,
  openExplorer: FREE,
  openExplorerScript: FREE,
  openFunctionDoc: FREE,
  openGeneratedFile: FREE,
  openGuidePage: FREE,
  openInExplorer: FREE,
  openLocalVersion: FREE,
  openMetadataUi: SCRIPT,
  openOnServer: SCRIPT,
  openSavedAttribute: FREE,
  openSavedSearch: SEARCH,
  openScriptLine: FREE,
  openSearchResult: SEARCH,
  openTopic: FREE,
  openUserGuide: FREE,
  prePublishCheck: SCRIPT,
  refreshExplorer: FREE,
  regenerateCode: { permission: "aiExtension", usesActiveScript: true },
  regenerateMetadata: SCRIPT,
  renameSavedSearch: SEARCH,
  renameSecondDeclaration: SCRIPT,
  repopulateColumnData: { permission: "commerceOperations" },
  resolveConflicts: FREE,
  restoreCpqVersion: SCRIPT,
  restoreMyVersion: SCRIPT,
  revealScript: SCRIPT,
  revertAllToFetched: FREE,
  revertToFetched: SCRIPT,
  reviewScript: { permission: "aiExtension", usesActiveScript: true },
  saveDocumentAsPdf: { permission: "documentsZip", usesActiveScript: true },
  saveToServer: { permission: "save", usesActiveScript: true },
  searchCode: SEARCH,
  searchDocs: FREE,
  searchGuides: FREE,
  searchTasks: FREE,
  showUsersAndGroups: FREE,
  selectOccurrences: SCRIPT,
  setupClaudeCode: FREE,
  showAllFiles: FREE,
  showLastReview: SCRIPT,
  showLegend: FREE,
  showMyAccess: FREE,
  showMoreTasks: FREE,
  showSkippedChecks: SCRIPT,
  showValidationOutput: FREE,
  showWatchedTasks: FREE,
  stopWatchingTask: FREE,
  syncAiRules: FREE,
  toggleAttributesSort: FREE,
  validateAllDirty: FREE,
  validateOnServer: SCRIPT,
  watchTask: FREE,
} as const satisfies Record<string, ActionInfo>;

/** What a button of a page does without a command, as `page.message`, and what happens without a click. */
export const PAGE_ACTIONS = {
  /** Claude Code or Copilot writes a script. */
  assistantWrite: { permission: "aiWritesBml" },
  "myAccess.savePerson": FREE,
  "attributes.mark": FREE,
  "attributes.describe": FREE,
  "attributes.copy": FREE,
  autoValidate: FREE,
  "bmlSearch.compare": SEARCH,
  "bmlSearch.copy": SEARCH,
  "bmlSearch.createDocument": { permission: "documentsZip" },
  "bmlSearch.edit": SEARCH,
  "bmlSearch.export": SEARCH,
  "bmlSearch.generate": { permission: "aiExtension" },
  "bmlSearch.import": SEARCH,
  "bmlSearch.improve": { permission: "aiExtension" },
  "bmlSearch.openLocal": SEARCH,
  "bmlSearch.openServer": SEARCH,
  "bmlSearch.save": SEARCH,
  "bmlSearch.saveAs": SEARCH,
  "bmlSearch.search": SEARCH,
  "dataTable.exportCsv": FREE,
  "dataTable.exportXlsx": FREE,
  "editUser.save": { permission: "manageCpqUsers" },
  "environments.addCustomer": FREE,
  "environments.createFolder": FREE,
  "environments.runAllSteps": FREE,
  "environments.saveEnvironment": FREE,
  "environments.saveProcesses": FREE,
  "newLibrary.create": FREE,
  "tasks.cancel": { permission: "cancelDeleteTasks" },
  "tasks.deleteTasks": { permission: "cancelDeleteTasks" },
  "tasks.downloadFile": FREE,
  "tasks.downloadZip": FREE,
  "tasks.openFile": FREE,
  "tasks.refresh": FREE,
  "tasks.search": FREE,
  "users.addGroup": { permission: "manageCpqUsers" },
  "users.addUser": { permission: "manageCpqUsers" },
  "users.deleteData": FREE,
  "users.export": FREE,
  "users.loadAllAccess": FREE,
  "users.readAccess": FREE,
  "users.removeGroup": { permission: "manageCpqUsers" },
  "users.removeUser": { permission: "manageCpqUsers" },
  "users.showAllDetails": FREE,
} as const satisfies Record<string, ActionInfo>;

/** The tools of `package.json` for Copilot and Claude Code. */
export const TOOL_ACTIONS = {
  argano_bml_find_attribute: { permission: "aiTools" },
  argano_bml_find_data_table: { permission: "aiTools" },
  argano_bml_find_library: { permission: "aiTools" },
  argano_bml_find_metadata: { permission: "aiTools" },
  argano_bml_get_diagnostics: { permission: "aiTools" },
  argano_bml_get_rules: { permission: "aiTools" },
  argano_bml_get_settings: { permission: "aiTools" },
  argano_bml_lookup_function: { permission: "aiTools" },
  argano_bml_search_docs: { permission: "aiTools" },
  argano_bml_validate: { permission: "aiTools" },
} as const satisfies Record<string, ActionInfo>;

export type CommandAction = keyof typeof COMMAND_ACTIONS;
export type CommandId = `argano.bml.${CommandAction}`;
export type PageAction = keyof typeof PAGE_ACTIONS;
export type ToolAction = keyof typeof TOOL_ACTIONS;
export type ActionId = CommandAction | PageAction | ToolAction;

const ACTIONS: Readonly<Record<ActionId, ActionInfo>> = { ...COMMAND_ACTIONS, ...PAGE_ACTIONS, ...TOOL_ACTIONS };

export const permissionOf = (action: ActionId): PermissionId | null => ACTIONS[action].permission;
export const usesActiveScript = (action: ActionId): boolean => ACTIONS[action].usesActiveScript === true;
export const isPageAction = (name: string): name is PageAction => Object.hasOwn(PAGE_ACTIONS, name);
export const isToolAction = (name: string): name is ToolAction => Object.hasOwn(TOOL_ACTIONS, name);
