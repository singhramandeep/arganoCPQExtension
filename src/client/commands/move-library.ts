// "BML: Move to CPQ Library" - detects Commerce vs Util BML and moves a loose .bml file into the CPQ library layout.

import { existsSync, readdirSync, readFileSync, unlinkSync } from "node:fs";
import { basename, join } from "node:path";
import * as vscode from "vscode";
import { knownCommerceAttributesFrom } from "../../shared/attribute-lists.ts";
import type { KnownCommerceAttributes } from "../../shared/attribute-lists.ts";
import { parseProcessAttributesJson } from "../../shared/attributes.ts";
import { parseSystemAttributesJson, SYSTEM_ATTRIBUTES_JSON } from "../../shared/system-attributes.ts";
import { classifyBmlSource } from "../../shared/classify-bml.ts";
import type { BmlClassification } from "../../shared/classify-bml.ts";
import { ENV_MARKER, environmentFolderName } from "../../shared/environments.ts";
import type { Environment } from "../../shared/environments.ts";
import { parseMeta } from "../../shared/meta.ts";
import { withLibraryHeader } from "../../shared/library-header.ts";
import { regenerateMetaText } from "../../shared/meta-actions.ts";
import { libraryFiles, normalizeLibraryVarName, validateVariableName } from "../../shared/new-library.ts";
import { classifyScriptFile, type ScriptKind } from "../../shared/pathing.ts";
import { authorName } from "../author.ts";
import type { EnvironmentService } from "../environment-service.ts";
import { noteCreatedScript } from "../apply-download.ts";
import { fileExists, log, metaPathOf, readTextFile, writeTextFile } from "../files.ts";
import type { ScriptVersions } from "../script-versions.ts";
import { isBmlPath } from "../../shared/file-kinds.ts";
import { isProcessSelected, selectedProcessesOf } from "../../shared/selected-processes.ts";
import type { SelectedProcesses } from "../../shared/selected-processes.ts";
import { pickProcess } from "./pick-process.ts";

interface EnvFolderOption {
  customer: string;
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
          found.push({ customer: customer.name, label: `${customer.name} / ${env.name}`, description: env.type === "prod" ? "PROD" : "", path, env });
        }
      }
    }
  }
  return found;
}

/** The attributes of one process; undefined when they are not fetched. */
function loadKnownCommerceAttributes(envRoot: string, output: vscode.OutputChannel, processVarName: string): KnownCommerceAttributes | undefined {
  const metaDir = join(envRoot, "metadata");
  const attrPath = join(metaDir, processVarName, "attributes.json");
  if (!existsSync(attrPath)) return undefined;
  const parsed = parseProcessAttributesJson(readFileSync(attrPath, "utf8"));
  if (parsed === null) {
    log(output, `Skipping malformed ${attrPath}`);
    return undefined;
  }
  const systemPath = join(metaDir, SYSTEM_ATTRIBUTES_JSON);
  const system = parseSystemAttributesJson(existsSync(systemPath) ? readFileSync(systemPath, "utf8") : null);
  return knownCommerceAttributesFrom(parsed, system);
}

/** Compares the code with each selected process on its own and keeps the best match: attributes of two processes are never combined. */
export function classifyForEnvironment(envRoot: string, source: string, output: vscode.OutputChannel, selected: SelectedProcesses): BmlClassification {
  const metaDir = join(envRoot, "metadata");
  const processes = existsSync(metaDir) ? readdirSync(metaDir, { withFileTypes: true }).filter((e) => e.isDirectory() && isProcessSelected(e.name, selected)).map((e) => e.name) : [];
  const results = processes.flatMap((process) => {
    const known = loadKnownCommerceAttributes(envRoot, output, process);
    return known === undefined ? [] : [classifyBmlSource(source, new Set([...known.mainDoc, ...(known.headerNames?.keys() ?? []), ...known.subDoc]))];
  });
  return results.sort((a, b) => b.matchedAttributes.length - a.matchedAttributes.length)[0] ?? classifyBmlSource(source, new Set());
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
  versions: ScriptVersions,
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
  const classification = classifyForEnvironment(root, source, output, selectedProcessesOf(envOption.env));
  const kind = await askTargetKind(classification.kind, classification.matchedAttributes);
  if (kind === undefined) return;

  const process = kind === "commerce" ? await pickProcess(root, envOption.env, (name) => service.processTitle(envOption.customer, envOption.env.name, name)) : undefined;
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
    const procAttrs = process === undefined ? undefined : loadKnownCommerceAttributes(root, output, process);
    const metaText = regenerateMetaText(existingMeta, source, kind, varName, procAttrs);

    const { meta } = parseMeta(metaText);
    const header = { name: meta?.name ?? varName, varName, author: authorName(), description: meta?.description ?? "", now: new Date() };
    await writeTextFile(files.codePath, withLibraryHeader(source, header));
    await writeTextFile(files.metaPath, metaText);
    await noteCreatedScript(files.codePath, versions);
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
