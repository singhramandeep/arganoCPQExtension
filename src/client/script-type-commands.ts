// The Script type of a script in the Open Workspace: choosing another one, and writing a new script of a type.
// Nothing here calls CPQ, and no file moves: the chosen types are in `script-types.json` of the Open Workspace.

import { existsSync } from "node:fs";
import { join } from "node:path";
import * as vscode from "vscode";
import { diskName } from "../shared/all-code.ts";
import { categoryOf, productsIn, unknownTypesIn } from "../shared/all-code-tree.ts";
import { setupStepTitle } from "../shared/environment-setup.ts";
import { categoryOfFile, pathIn, workspaceScriptOf } from "../shared/open-workspace.ts";
import type { WorkspaceScript } from "../shared/open-workspace.ts";
import { ALL_CODE_FOLDER, OPEN_WORKSPACE_FOLDER } from "../shared/pathing.ts";
import { CHOSEN_TYPES_FILE, isSameType, parseChosenTypes, productLevelOf, SCRIPT_TYPES, serializeChosenTypes, startOf, typeKey } from "../shared/script-types.ts";
import type { ChosenTypes, FoundScriptType, ScriptTypeArea } from "../shared/script-types.ts";
import { isExcludedScript } from "../shared/server-scripts.ts";
import type { SelectedProcesses } from "../shared/selected-processes.ts";
import { serializeMeta } from "../shared/meta.ts";
import { log, metaPathOf, writeTextFile } from "./files.ts";
import { copiesChanged, metadataFor, scriptFilesIn } from "./open-workspace.ts";
import { readAllCodeIndex, textAt, workspaceTargetOf } from "./workspace-target.ts";

const typesPath = (root: string): string => join(root, OPEN_WORKSPACE_FOLDER, CHOSEN_TYPES_FILE);

export const readChosenTypes = (root: string): ChosenTypes => parseChosenTypes(textAt(typesPath(root)) ?? "");

export function chosenTypeOf({ area, root, segments }: WorkspaceScript): FoundScriptType | null {
  return area === "openWorkspace" ? (readChosenTypes(root).get(typeKey(segments)) ?? null) : null;
}

interface TypeItem extends vscode.QuickPickItem {
  value?: FoundScriptType;
}

/** The types of the master list by Rule group, then the unknown ones of this environment. */
function typeItems(area: ScriptTypeArea | null, unknown: readonly FoundScriptType[]): TypeItem[] {
  const known = SCRIPT_TYPES.filter((t) => area === null || t.area === area);
  const items: TypeItem[] = [];
  let heading = "";
  for (const { area: of, group, type } of known) {
    const label = `${of}: ${group}`;
    if (label !== heading) items.push({ label, kind: vscode.QuickPickItemKind.Separator });
    heading = label;
    items.push({ label: type, description: group, value: { group, type, isKnown: true } });
  }
  if (unknown.length > 0) items.push({ label: "Only in this environment: checked for syntax only", kind: vscode.QuickPickItemKind.Separator });
  return [...items, ...unknown.map((value): TypeItem => ({ label: `$(warning) ${value.type}`, description: value.group, value }))];
}

const areaOf = (segments: readonly string[]): ScriptTypeArea | null => {
  const { category } = categoryOfFile(segments);
  return category === "Commerce" || category === "Configuration" ? category : null;
};

function unknownTypesOf(root: string, area: ScriptTypeArea | null): FoundScriptType[] {
  return unknownTypesIn([...readAllCodeIndex(root).files.keys()].map((file) => file.split("/")).filter((file) => area === null || areaOf(file) === area));
}

/** Changes how the script is checked and where the Explorer shows it, never its file or its path in CPQ. */
export async function changeScriptType(path: string): Promise<void> {
  const script = workspaceScriptOf(path);
  const ofPath = script === null ? null : categoryOfFile(script.segments).scriptType;
  if (script?.area !== "openWorkspace" || ofPath === null) return;
  const area = areaOf(script.segments);
  const others = typeItems(area, unknownTypesOf(script.root, area)).filter(({ value }) => value === undefined || !isSameType(value, ofPath));
  const original: TypeItem = { label: ofPath.type, description: `${ofPath.group} (the type in CPQ)`, value: ofPath };
  const choice = await vscode.window.showQuickPick([original, ...others], { title: "Change Script Type", placeHolder: "The file and its path in CPQ stay the same", matchOnDescription: true });
  if (choice?.value === undefined) return;
  // Read again: another script can have got its type while the list was open.
  const chosen = new Map(readChosenTypes(script.root));
  if (choice.value === ofPath) chosen.delete(typeKey(script.segments));
  else chosen.set(typeKey(script.segments), choice.value);
  await writeTextFile(typesPath(script.root), serializeChosenTypes(chosen));
  copiesChanged();
}

interface PlaceItem extends vscode.QuickPickItem {
  folders: string[];
}

function placeItems(root: string, area: ScriptTypeArea, selected: SelectedProcesses): PlaceItem[] {
  const { files, processes } = readAllCodeIndex(root);
  if (area === "Commerce") {
    return [...processes]
      .filter(([name]) => !isExcludedScript(["Commerce Process", diskName(name), "Validations", "x"], processes, selected))
      .map(([name, varName]) => ({ label: name, description: varName, folders: [diskName(name)] }));
  }
  return productsIn([...files.keys()].map((file) => file.split("/"))).map((folders) => ({ label: folders.join(" > "), description: productLevelOf(folders.length - 1) ?? "", folders }));
}

/** Asks for a type, a process or product and a name, and opens the new script. False when the user stopped. */
export async function newWorkspaceScript(root: string, selected: SelectedProcesses, output: vscode.OutputChannel): Promise<boolean> {
  if (!existsSync(join(root, ALL_CODE_FOLDER))) {
    void vscode.window.showInformationMessage(`Run ${setupStepTitle("getAllCode")} in BML: Manage Customer Environments first. It gets the names of the processes and products.`);
    return false;
  }
  const title = "New Script";
  const type = await vscode.window.showQuickPick(typeItems(null, []), { title, placeHolder: "Script type", matchOnDescription: true });
  if (type?.value === undefined) return false;
  const { value } = type;
  const isCommerce = SCRIPT_TYPES.some((t) => t.area === "Commerce" && isSameType({ ...t, isKnown: true }, value));
  const places = placeItems(root, isCommerce ? "Commerce" : "Configuration", selected);
  if (places.length === 0) {
    void vscode.window.showInformationMessage(`${isCommerce ? "No selected commerce process" : "No product"} is known. Run ${setupStepTitle("getAllCode")} again in BML: Manage Customer Environments.`);
    return false;
  }
  const place = await vscode.window.showQuickPick(places, { title, placeHolder: isCommerce ? "Commerce process" : "Product family, line or model", matchOnDescription: true });
  if (place === undefined) return false;
  const segmentsFor = (name: string): string[] =>
    isCommerce ? ["Commerce Process", ...place.folders, value.type, `${diskName(name)}.bml`] : [...value.type.split(" - "), ...place.folders, `${diskName(`${value.group} (${name})`)}.bml`];
  const isTaken = (name: string): boolean => (["allCode", "openWorkspace"] as const).some((area) => existsSync(pathIn(area, { root, segments: segmentsFor(name) })));
  const name = await vscode.window.showInputBox({
    title,
    prompt: `Name of the ${value.type}`,
    ignoreFocusOut: true,
    validateInput: (text) => (text.trim() === "" ? "Enter a name." : isTaken(text.trim()) ? "There is already a script with this name." : undefined),
  });
  if (name === undefined || name.trim() === "" || isTaken(name.trim())) return false;
  const segments = segmentsFor(name.trim());
  const path = pathIn("openWorkspace", { root, segments });
  const found = categoryOf(segments).scriptType;
  const code = found === null ? "" : startOf(found);
  const target = workspaceTargetOf(path);
  try {
    if (target !== null) await writeTextFile(metaPathOf(path), serializeMeta((await metadataFor(target, code, output)).meta));
    await writeTextFile(path, code);
  } catch (error) {
    log(output, "A new script could not be written", error);
    void vscode.window.showErrorMessage(`The script could not be made: ${error instanceof Error ? error.message : String(error)}`);
    return false;
  }
  copiesChanged();
  await vscode.commands.executeCommand("argano.bml.openExplorerScript", vscode.Uri.file(path));
  return true;
}
