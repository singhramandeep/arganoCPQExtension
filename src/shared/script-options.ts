// The options of the Script panel: where each one is, and why it does not apply to a script. Every option runs the command of the menus.
// An option that does not apply stays in its place, grey, with the reason. A new script option of the menus must be added here (a test checks).

import { parse } from "./parser.ts";
import { activePrints } from "./debug-prints.ts";
import { canConvertStringConcatAt, commentUnusedVariables, hasConvertibleStringConcats } from "./code-transforms.ts";
import { symbolAt, variableOccurrences } from "./symbols.ts";
import { hasVerifyTagOnLine } from "./verify-tag.ts";
import { COMMAND_ACTIONS, permissionOf, type CommandAction } from "./permissions.ts";
import { READ_ONLY_REASON } from "./read-only.ts";
import type { PermissionId } from "./service-contract.ts";
import type { ScriptKind } from "./pathing.ts";

export const PANEL_TABS = ["metadata", "cpq", "code", "review", "document", "versions"] as const;
export type PanelTab = (typeof PANEL_TABS)[number];

export const TAB_TITLES: Record<PanelTab, string> = { metadata: "Metadata", cpq: "CPQ", code: "Code", review: "Review", document: "Document", versions: "Versions" };

/**
 * `library`: a script of the download. `loose`: a file outside the CPQ folders. `copy`: in the Open Workspace.
 * `readOnly`: in All Code. `result`: a search result, which exists only in memory.
 */
export type ScriptArea = "library" | "loose" | "copy" | "readOnly" | "result";

const TABS_OF: Record<ScriptArea, readonly PanelTab[]> = {
  library: PANEL_TABS,
  loose: ["metadata", "cpq", "code", "review", "document"],
  copy: PANEL_TABS,
  readOnly: PANEL_TABS,
  result: ["metadata", "code", "review"],
};

export const tabsOf = (area: ScriptArea): readonly PanelTab[] => TABS_OF[area];

/** The tab to show: the one the user chose, or the first when this script does not have it. */
export const shownTab = (chosen: PanelTab, area: ScriptArea): PanelTab => (tabsOf(area).includes(chosen) ? chosen : "metadata");

export const tabTitle = (tab: PanelTab, area: ScriptArea): string => (tab === "metadata" && area !== "library" ? "Details" : TAB_TITLES[tab]);

/** Whether the script can go to CPQ, so that Validate, Save and Deploy are not grey. */
export const canBeSent = (area: ScriptArea): boolean => area === "library" || area === "loose";

export type OptionPlace = PanelTab | "more";

export interface ScriptOption {
  /** The command without `argano.bml.`. */
  id: string;
  label: string;
  /** What it does, in one sentence. */
  about: string;
  place: OptionPlace;
  /** What the command gets: the file, a row as in the Explorer, or nothing because it works at the cursor of the active editor. */
  gets: "file" | "row" | "cursor";
}

const option = (place: OptionPlace, id: string, label: string, about: string, gets: ScriptOption["gets"] = "file"): ScriptOption => ({ id, label, about, place, gets });

export const SCRIPT_OPTIONS = [
  option("more", "copyVariableName", "Copy Variable Name", "Copies the name that code uses.", "row"),
  option("more", "revealScript", "Reveal in File Explorer", "Shows the file in its folder.", "row"),
  option("more", "exportZip", "Export as Zip", "Saves the script in a zip file where you choose.", "row"),
  option("more", "deleteModifications", "Delete This Copy", "Removes the script from the Open Workspace. It goes to the Recycle Bin."),
  option("metadata", "generateOrUpdateMetadata", "Generate / Update Metadata", "Makes the metadata file, or adds what the code uses."),
  option("cpq", "validateOnServer", "Validate", "CPQ checks the script. Nothing is saved there."),
  option("cpq", "prePublishCheck", "Pre-Publish Check", "Checks changed scripts on this computer before you send them."),
  option("cpq", "saveToServer", "Save", "Saves the script on CPQ, without deploying it."),
  option("cpq", "deployToServer", "Deploy", "Saves the script on CPQ and makes it live."),
  option("cpq", "getLatestFromServer", "Get Latest from CPQ", "Downloads this library again. Your changes are kept."),
  option("cpq", "openOnServer", "Open on CPQ Server", "Opens the page of the script in your browser."),
  option("cpq", "moveToLibrary", "Move to CPQ Library", "Moves a loose file into the folder of a library."),
  option("code", "convertSelectionToStringBuilder", "Convert This Line to stringbuilder", "Changes the text that is joined at the cursor.", "cursor"),
  option("code", "convertAllStringConcats", "Convert All to stringbuilder", "Changes every place in the script that joins text."),
  option("code", "commentAllPrints", "Comment All print Statements", "Turns every print that can run into a comment."),
  option("code", "commentUnusedVariables", "Comment Out Unused Variables", "Turns variables that are never used into comments."),
  option("code", "regenerateCode", "Regenerate Code", "An AI model rewrites the script. You compare it before it is used."),
  option("code", "selectOccurrences", "Select All Occurrences", "Selects every use of the variable at the cursor.", "cursor"),
  option("code", "markVariableVerified", "Mark Variable as Verified", "Removes the VERIFY_VARIABLE comment at the cursor.", "cursor"),
  option("code", "leaveOutOfChecks", "Leave Out of Checks", "Only syntax errors are reported in the script."),
  option("code", "includeInChecks", "Include in Checks", "All checks look at the script again."),
  option("review", "reviewScript", "Review Script", "An AI model looks for problems and suggests a better script."),
  option("document", "createDeveloperDocument", "Create Developer Document", "An AI model explains the script, part by part."),
  option("versions", "resolveConflicts", "Resolve Conflict", "Choose between your version and the one on CPQ."),
  option("versions", "compareWithFetched", "Compare with Last Fetched", "Shows your changes since the last download."),
  option("versions", "revertToFetched", "Revert to Last Fetched", "Goes back to the last download. Your version is stored first."),
] as const satisfies readonly ScriptOption[];

/** Script commands of the menus that are no option of the panel, with the reason. */
export const NOT_IN_PANEL: Readonly<Record<string, string>> = {
  editMetadata: "It opens the panel.",
  compareSelected: "It needs two or more selected rows.",
  restoreMyVersion: "It opens the Versions tab, where each version has Restore.",
  deleteWorkspaceScript: "Delete This Copy does the same.",
  openDownloadedLibrary: "The Details tab has Open Downloaded Library.",
  openLocalVersion: "The Details tab opens the version on this computer.",
  saveDocumentAsPdf: "The Document tab has Save as PDF.",
  restoreCpqVersion: "It opens the Versions tab, where each version has Restore.",
};

/** A script of All Code or the Open Workspace, which CPQ cannot receive from here. */
export const isOfWorkspace = (area: ScriptArea): boolean => area === "copy" || area === "readOnly";

/** The options that a script shows. A few would only say that they are not for it. */
export function optionsFor(place: OptionPlace, area: ScriptArea): readonly ScriptOption[] {
  return optionsAt(place).filter(({ id }) => (id === "deleteModifications" ? area === "copy" : id !== "prePublishCheck" || !isOfWorkspace(area)));
}

export const optionsAt = (place: OptionPlace): readonly ScriptOption[] => SCRIPT_OPTIONS.filter((o) => o.place === place);
export const optionById = (id: unknown): ScriptOption | undefined => SCRIPT_OPTIONS.find((o) => o.id === id);

/** What the code says about the options that change it. */
export interface CodeFacts {
  prints: number;
  /** Variables that can be commented out: never used, and without a function call in their value. */
  unusedVariables: number;
  hasConcats: boolean;
  /** At the last position of the cursor in the script; null when it was not there yet. */
  cursor: { line: number; variable: string | null; canConvert: boolean; hasVerifyTag: boolean } | null;
}

export function codeFacts(code: string, offset: number | null): CodeFacts {
  const { program } = parse(code);
  const symbol = offset === null ? null : symbolAt(program, offset);
  const cursor = offset === null ? null : {
    line: code.slice(0, offset).split("\n").length,
    variable: symbol?.type === "variable" && variableOccurrences(program, symbol.name).length > 0 ? symbol.name : null,
    canConvert: canConvertStringConcatAt(code, offset),
    hasVerifyTag: hasVerifyTagOnLine(code, offset),
  };
  return { prints: activePrints(program).length, unusedVariables: commentUnusedVariables(code).count, hasConcats: hasConvertibleStringConcats(code), cursor };
}

/** What the administrator does not allow for this script, with the reason. */
export interface AccessFacts {
  /** Why nothing may be asked from the CPQ site. */
  site: string | null;
  permissions: Partial<Record<PermissionId, string>>;
}

export interface ScriptFacts {
  area: ScriptArea;
  kind: ScriptKind | null;
  /** The script belongs to a commerce process that is not selected in the settings. */
  isUnselected: boolean;
  isLeftOut: boolean;
  /** The mode of the environment is Read-only. */
  isReadOnlySite: boolean;
  access: AccessFacts;
  /** Why there is no page on the CPQ server; null when there is one. */
  noServerPage: string | null;
  hasConflict: boolean;
  /** The version last fetched from CPQ: not stored, the same as the file, or different. */
  fetched: "unknown" | "same" | "changed";
  code: CodeFacts;
}

/** They ask CPQ, and need no permission of their own or only for a part of the work. */
const ASKS_CPQ: ReadonlySet<string> = new Set(["validateOnServer", "saveToServer", "deployToServer", "getLatestFromServer"]);
const CHANGES_CODE: ReadonlySet<string> = new Set(["convertSelectionToStringBuilder", "convertAllStringConcats", "commentAllPrints", "commentUnusedVariables", "regenerateCode", "markVariableVerified"]);
const FOR_ANY_SCRIPT: ReadonlySet<string> = new Set(["copyVariableName", "revealScript"]);

function needsWritableSite(facts: ScriptFacts): string | null {
  return needsLibrary(facts) ?? (facts.isReadOnlySite ? READ_ONLY_REASON : null);
}

const REASONS: Readonly<Record<string, (facts: ScriptFacts) => string | null>> = {
  copyVariableName: ({ area }) => (area === "library" ? null : area === "loose" ? "A file outside a library has no variable name." : "CPQ gives no variable name for this script."),
  deleteModifications: ({ area }) => (area === "copy" ? null : "Only for a copy in the Open Workspace."),
  revealScript: ({ area }) => (area === "result" ? "This search result is only in memory." : null),
  exportZip: ({ area }) => (area === "result" ? "Export a search result from the CPQ Explorer." : null),
  validateOnServer: needsLibrary,
  saveToServer: needsWritableSite,
  deployToServer: needsWritableSite,
  prePublishCheck: ({ area, isLeftOut }) => isOfWorkspace(area) ? NOT_RECEIVED : (isLeftOut ? "The script is left out of the checks." : null),
  getLatestFromServer: ({ area, kind }) => (isOfWorkspace(area) ? "Run Get All Code for the newest version." : area === "loose" ? "Only for a library." : kind === "util" ? null : "Only for Util libraries. For Commerce, run Download Code."),
  openOnServer: ({ noServerPage }) => noServerPage,
  moveToLibrary: ({ area }) => (area === "loose" ? null : isOfWorkspace(area) ? "Only for a file outside the environment." : "The script is already in a library."),
  generateOrUpdateMetadata: ({ area }) => (area === "library" || area === "copy" ? null : "Only for a script in a library."),
  convertSelectionToStringBuilder: ({ code }) => (code.cursor?.canConvert === true ? null : "Put the cursor on a line that joins text with +."),
  convertAllStringConcats: ({ code }) => (code.hasConcats ? null : "No text to convert."),
  commentAllPrints: ({ code }) => (code.prints > 0 ? null : "No print statements that can run."),
  commentUnusedVariables: ({ code }) => (code.unusedVariables > 0 ? null : "No unused variables."),
  selectOccurrences: ({ code }) => (code.cursor?.variable != null ? null : "Put the cursor on a variable."),
  markVariableVerified: ({ code }) => (code.cursor?.hasVerifyTag === true ? null : "Put the cursor on a line with a VERIFY_VARIABLE comment."),
  leaveOutOfChecks: ({ area, isLeftOut }) => (area === "result" ? "Only for a file." : isLeftOut ? "Already left out." : null),
  includeInChecks: ({ isLeftOut }) => (isLeftOut ? null : "Already checked."),
  resolveConflicts: ({ hasConflict }) => (hasConflict ? null : "No conflict with CPQ."),
  compareWithFetched: fetchedReason,
  revertToFetched: fetchedReason,
};

const NOT_RECEIVED = "CPQ can only receive libraries from here. Use Copy BML and paste it in CPQ.";

function needsLibrary({ area }: ScriptFacts): string | null {
  if (isOfWorkspace(area)) return NOT_RECEIVED;
  return area === "loose" ? "Move the script to a CPQ library first." : null;
}

function fetchedReason({ fetched }: ScriptFacts): string | null {
  if (fetched === "unknown") return "The last fetched version is not known. Run Download Code.";
  return fetched === "same" ? "No changes since the last download." : null;
}

/** Why the option does not apply now, as a short sentence; null when it does. */
export function whyNot(id: string, facts: ScriptFacts): string | null {
  if (facts.isUnselected && !FOR_ANY_SCRIPT.has(id)) return "The commerce process of this script is not selected.";
  if (CHANGES_CODE.has(id) && (facts.area === "readOnly" || facts.area === "result")) return "This script is read-only.";
  return REASONS[id]?.(facts) ?? notAllowed(id, facts.access);
}

function notAllowed(id: string, { site, permissions }: AccessFacts): string | null {
  const permission = Object.hasOwn(COMMAND_ACTIONS, id) ? permissionOf(id as CommandAction) : null;
  return (permission === null ? undefined : permissions[permission]) ?? (ASKS_CPQ.has(id) ? site : null);
}

/** The label, with the number or the variable it is about. */
export function optionLabel({ id, label }: ScriptOption, { code }: ScriptFacts): string {
  if (id === "selectOccurrences" && code.cursor?.variable != null) return `${label} of ${code.cursor.variable}`;
  if (id === "commentAllPrints" && code.prints > 0) return `${label} (${code.prints})`;
  if (id === "commentUnusedVariables" && code.unusedVariables > 0) return `${label} (${code.unusedVariables})`;
  return label;
}
