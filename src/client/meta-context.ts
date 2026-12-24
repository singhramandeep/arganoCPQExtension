// Loads what the metadata form and commands need about a script: the process's attributes.json and the callable libraries.

import { join } from "node:path";
import * as vscode from "vscode";
import { knownCommerceAttributesFrom } from "../shared/attribute-lists.ts";
import type { KnownCommerceAttributes } from "../shared/attribute-lists.ts";
import type { ProcessAttributesFile } from "../shared/attributes.ts";
import { availableLibraries } from "../shared/meta-panel-model.ts";
import { environmentRoot } from "../shared/pathing.ts";
import type { ScriptTarget } from "../shared/pathing.ts";
import { parseSystemAttributesJson, SYSTEM_ATTRIBUTES_JSON } from "../shared/system-attributes.ts";
import type { SystemAttribute } from "../shared/system-attributes.ts";
import { log, readTextFile } from "./files.ts";

function metadataDirOf(bmlPath: string): string {
  return join(environmentRoot(bmlPath, new Set()), "metadata");
}

async function readSystemAttributes(metadataDir: string): Promise<SystemAttribute[] | null> {
  return parseSystemAttributesJson(await readTextFile(join(metadataDir, SYSTEM_ATTRIBUTES_JSON)));
}

export async function loadKnownCommerceAttributes(
  bmlPath: string,
  processVarName: string | null,
  output: vscode.OutputChannel,
): Promise<KnownCommerceAttributes | undefined> {
  if (processVarName === null) return undefined;
  const metadataDir = metadataDirOf(bmlPath);
  const attributesPath = join(metadataDir, processVarName, "attributes.json");
  const raw = await readTextFile(attributesPath);
  if (raw === null) return undefined;
  try {
    const parsed = JSON.parse(raw) as Partial<ProcessAttributesFile>;
    if (!Array.isArray(parsed.transaction) || !Array.isArray(parsed.transactionLine)) return undefined;
    const system = await readSystemAttributes(metadataDir);
    return knownCommerceAttributesFrom({ transactionVarName: parsed.transactionVarName, transaction: parsed.transaction, transactionLine: parsed.transactionLine }, system);
  } catch (error) {
    log(output, `Could not parse ${attributesPath}`, error);
    return undefined;
  }
}

/** The names of the environment's fetched system attributes; empty until they are fetched. */
export async function loadSystemNames(codePath: string): Promise<string[]> {
  return ((await readSystemAttributes(metadataDirOf(codePath))) ?? []).map((a) => a.variableName);
}

/** Libraries in the target's environment that it may call, as `util.x` / `commerce.y`. */
export async function loadLibraries(target: ScriptTarget): Promise<string[]> {
  const root = vscode.Uri.file(environmentRoot(target.codePath, new Set()));
  const commerce = target.kind === "commerce" && target.process !== null ? `,commerceAndDocuments/processDefinition/${target.process}/**/*.bml` : "";
  const files = await vscode.workspace.findFiles(new vscode.RelativePattern(root, `{developerTools/bmlLibrary/*/*.bml${commerce}}`));
  return availableLibraries(
    files.map((uri) => uri.fsPath),
    { kind: target.kind, process: target.process, self: `${target.kind}.${target.varName}` },
  );
}
