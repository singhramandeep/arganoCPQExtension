// "BML: Move to CPQ Library" - detects Commerce vs Util BML and moves a loose .bml file into the CPQ library layout.

import { existsSync, readdirSync, readFileSync, unlinkSync } from "node:fs";
import { basename, join } from "node:path";
import * as vscode from "vscode";
import { knownCommerceAttributesFrom } from "../../shared/attribute-lists.ts";
import type { KnownCommerceAttributes } from "../../shared/attribute-lists.ts";
import { parseProcessAttributesJson } from "../../shared/attributes.ts";
import type { ParsedAttribute } from "../../shared/attributes.ts";
import { parseSystemAttributesJson, SYSTEM_ATTRIBUTES_JSON } from "../../shared/system-attributes.ts";
import { classifyBmlSource } from "../../shared/classify-bml.ts";
import { commerceProcessesOf, defaultCommerceProcess, ENV_MARKER, environmentFolderName } from "../../shared/environments.ts";
import type { Environment } from "../../shared/environments.ts";
import { regenerateMetaText } from "../../shared/meta-actions.ts";
import { libraryFiles, normalizeLibraryVarName, validateVariableName } from "../../shared/new-library.ts";
import { classifyScriptFile, type ScriptKind } from "../../shared/pathing.ts";
import type { EnvironmentService } from "../environment-service.ts";
import { fileExists, log, metaPathOf, readTextFile, writeTextFile } from "../files.ts";
import { isBmlPath } from "../../shared/file-kinds.ts";

interface EnvFolderOption {
  label: string;
  description: string;
  path: string;
  env: Environment;
}

function environmentFolders(service: EnvironmentService): EnvFolderOption[] {
  const found: EnvFolderOption[] = [];
  for (const folder of vscode.workspace.workspaceFolders ?? []) {
    for (const customer of service.customers()) {
      for (const env of customer.environments) {
        const path = join(folder.uri.fsPath, environmentFolderName(customer.name), environmentFolderName(env.name));
        if (existsSync(path) || existsSync(join(path, ENV_MARKER))) {
          found.push({ label: `${customer.name} / ${env.name}`, description: env.type === "prod" ? "PROD" : "", path, env });
        }
      }
    }
  }
  return found;
}

/** The attributes of one process, or of every fetched process when none is given. */
function loadKnownCommerceAttributes(envRoot: string, output: vscode.OutputChannel, processVarName?: string): KnownCommerceAttributes | undefined {
  const metaDir = join(envRoot, "metadata");
  if (!existsSync(metaDir)) return undefined;
  const dirs = processVarName !== undefined ? [processVarName] : readdirSync(metaDir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name);
  const systemPath = join(metaDir, SYSTEM_ATTRIBUTES_JSON);
  const system = parseSystemAttributesJson(existsSync(systemPath) ? readFileSync(systemPath, "utf8") : null);
  const merged = { transactionVarName: undefined as string | undefined, transaction: [] as ParsedAttribute[], transactionLine: [] as ParsedAttribute[] };
  let found = false;
  for (const dirName of dirs) {
    const attrPath = join(metaDir, dirName, "attributes.json");
    if (!existsSync(attrPath)) continue;
    const parsed = parseProcessAttributesJson(readFileSync(attrPath, "utf8"));
    if (parsed === null) {
      log(output, `Skipping malformed ${attrPath}`);
      continue;
    }
    found = true;
    merged.transactionVarName ??= parsed.transactionVarName;
    merged.transaction.push(...parsed.transaction);
    merged.transactionLine.push(...parsed.transactionLine);
  }
  return found ? knownCommerceAttributesFrom(merged, system) : undefined;
}

async function pickEnvOption(service: EnvironmentService): Promise<EnvFolderOption | undefined> {
  const folders = environmentFolders(service);
  if (folders.length === 0) {
    void vscode.window.showWarningMessage("No customer environment folders found. Configure one with 'BML: Manage Customer Environments' first.");
    return undefined;
  }
  if (folders.length === 1) return folders[0];
  return vscode.window.showQuickPick(folders, { title: "Target CPQ environment" });
}

async function pickProcess(root: string, env: Environment): Promise<string | undefined> {
  const configured = commerceProcessesOf(env);
  const defaultProc = defaultCommerceProcess(env).processVarName;
  const dir = join(root, "commerceAndDocuments", "processDefinition");
  const fromDisk = existsSync(dir) ? readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name) : [];
  const byVar = new Map<string, { label: string; description: string; proc: string }>();
  for (const p of configured) {
    const tag = p.label ? `${p.label} (${p.processVarName})` : p.processVarName;
    byVar.set(p.processVarName, { label: tag, description: p.processVarName === defaultProc ? "Default" : "", proc: p.processVarName });
  }
  for (const name of fromDisk) {
    if (!byVar.has(name)) byVar.set(name, { label: name, description: "", proc: name });
  }
  const items = [...byVar.values()].sort((a, b) => (a.proc === defaultProc ? -1 : b.proc === defaultProc ? 1 : a.label.localeCompare(b.label)));
  if (items.length === 1) return items[0].proc;
  if (items.length > 1) return (await vscode.window.showQuickPick(items, { title: "Commerce process (transaction level)" }))?.proc;
  return vscode.window.showInputBox({
    title: "Commerce process folder name",
    value: defaultProc,
    validateInput: (v) => (v.trim() === "" ? "Required." : null),
  });
}

async function askTargetKind(detected: ScriptKind, matchedAttributes: readonly string[]): Promise<ScriptKind | undefined> {
  const commerceDesc =
    detected === "commerce"
      ? `Detected (${matchedAttributes.slice(0, 3).join(", ")}) — transaction/libraries`
      : "commerce.<name>(...) — transaction/libraries";
  const utilDesc =
    detected === "util"
      ? "Detected (no commerce attributes used) — developerTools/bmlLibrary"
      : "util.<name>(...) — developerTools/bmlLibrary";

  const items = [
    { label: "Commerce library (transaction)", description: commerceDesc, scriptKind: "commerce" as const },
    { label: "Util library", description: utilDesc, scriptKind: "util" as const },
  ];
  if (detected === "util") items.reverse();
  return (await vscode.window.showQuickPick(items, { title: "Move BML file to CPQ Library" }))?.scriptKind;
}

export async function moveToCpqLibraryCommand(
  service: EnvironmentService,
  output: vscode.OutputChannel,
  target?: vscode.Uri,
): Promise<void> {
  const uri = target ?? vscode.window.activeTextEditor?.document.uri;
  if (uri === undefined || uri.scheme !== "file" || !isBmlPath(uri.fsPath)) {
    void vscode.window.showErrorMessage("Select or open a .bml file to move into a CPQ library.");
    return;
  }
  if (classifyScriptFile(uri.fsPath) !== null) {
    void vscode.window.showInformationMessage("This file is already inside a CPQ library folder.");
    return;
  }

  const envOption = await pickEnvOption(service);
  if (envOption === undefined) return;
  const root = envOption.path;

  const source = (await readTextFile(uri.fsPath)) ?? "";
  const allAttrs = loadKnownCommerceAttributes(root, output);
  const knownNames = new Set([...(allAttrs?.mainDoc ?? []), ...(allAttrs?.headerNames?.keys() ?? []), ...(allAttrs?.subDoc ?? [])]);
  const classification = classifyBmlSource(source, knownNames);
  const kind = await askTargetKind(classification.kind, classification.matchedAttributes);
  if (kind === undefined) return;

  const process = kind === "commerce" ? await pickProcess(root, envOption.env) : undefined;
  if (kind === "commerce" && process === undefined) return;

  const rawBase = basename(uri.fsPath, ".bml");
  const defaultVarName = validateVariableName(rawBase) === null ? normalizeLibraryVarName(kind, rawBase) : "";
  const rawVarName = await vscode.window.showInputBox({
    title: kind === "commerce" ? "Library variable name (_c will be appended automatically if missing)" : "Library variable name",
    value: defaultVarName,
    validateInput: (v) => validateVariableName(v),
  });
  if (rawVarName === undefined) return;

  const varName = normalizeLibraryVarName(kind, rawVarName);
  const files = libraryFiles({ kind, root, varName, displayName: varName, process, level: "transaction" });
  try {
    if (await fileExists(vscode.Uri.file(files.codePath))) {
      void vscode.window.showErrorMessage(`A library named '${varName}' already exists at that location.`);
      return;
    }
    const oldMetaPath = metaPathOf(uri.fsPath);
    const existingMeta = await readTextFile(oldMetaPath);
    const procAttrs = kind === "commerce" ? loadKnownCommerceAttributes(root, output, process) : undefined;
    const metaText = regenerateMetaText(existingMeta, source, kind, varName, procAttrs);

    await writeTextFile(files.codePath, source);
    await writeTextFile(files.metaPath, metaText);
    unlinkSync(uri.fsPath);
    if (existingMeta !== null && existsSync(oldMetaPath)) unlinkSync(oldMetaPath);

    log(output, `Moved ${uri.fsPath} -> ${files.codePath} (${kind})`);
    await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(vscode.Uri.file(files.codePath)));
    void vscode.window.showInformationMessage(`Moved '${varName}.bml' to ${kind === "commerce" ? "Commerce (transaction)" : "Util"} library.`);
  } catch (error) {
    log(output, `Could not move ${uri.fsPath} to CPQ library`, error);
    void vscode.window.showErrorMessage(`Move failed: ${error instanceof Error ? error.message : String(error)}`);
  }
}
