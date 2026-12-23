// "BML: Fetch Commerce Attributes" - downloads and parses transaction & line attributes for each configured commerce process.

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import * as vscode from "vscode";
import {
  buildProcessAttributes,
  parseMenuItem,
  parseProcessAttributesJson,
} from "../../shared/attributes.ts";
import type { ParsedAttribute, ParsedMenuItem } from "../../shared/attributes.ts";
import { isMenuAttribute } from "../../shared/attributes-explorer.ts";
import { commerceProcessesOf, environmentFolderName } from "../../shared/environments.ts";
import { fetchCommerceAttributeMenuItems, fetchCommerceAttributes } from "../cpq-api.ts";
import type { EnvironmentService } from "../environment-service.ts";
import { log, writeTextFile } from "../files.ts";
import { resolvePassword, resolveSelectedEnvironment } from "./download.ts";
import { requireSystemAttributes } from "./fetch-system-attributes.ts";

export async function fetchCommerceAttributesCommand(
  service: EnvironmentService,
  output: vscode.OutputChannel,
  preselected?: unknown,
): Promise<boolean> {
  const workspace = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
  if (workspace === undefined) {
    void vscode.window.showErrorMessage("Open a workspace folder first; attribute metadata is saved inside it.");
    return false;
  }
  const selected = await resolveSelectedEnvironment(service, output, preselected);
  if (selected === null) return false;
  const label = `${selected.customer} / ${selected.environment.name}`;
  const envRoot = join(workspace, environmentFolderName(selected.customer), environmentFolderName(selected.environment.name));
  if ((await requireSystemAttributes(envRoot, label, selected)) === null) return false;
  const password = await resolvePassword(service, selected);
  if (password === null) return false;

  const processes = commerceProcessesOf(selected.environment);

  try {
    const summary = await vscode.window.withProgress(
      { location: vscode.ProgressLocation.Notification, title: `Fetching commerce attributes from ${label}...`, cancellable: true },
      async (progress, token) => {
        const controller = new AbortController();
        token.onCancellationRequested(() => controller.abort());
        const parts: string[] = [];

        for (const proc of processes) {
          progress.report({ message: `${proc.processVarName}: fetching ${proc.transactionVarName}...` });
          const rawHeader = await fetchCommerceAttributes(selected.environment, password, proc.processVarName, proc.transactionVarName, controller.signal);
          progress.report({ message: `${proc.processVarName}: fetching ${proc.transactionLineVarName}...` });
          const rawLine = await fetchCommerceAttributes(selected.environment, password, proc.processVarName, proc.transactionLineVarName, controller.signal);

          const parsed = buildProcessAttributes(proc.processVarName, proc.transactionVarName, proc.transactionLineVarName, rawHeader, rawLine);
          const outPath = join(envRoot, "metadata", environmentFolderName(proc.processVarName), "attributes.json");
          await writeTextFile(outPath, `${JSON.stringify(parsed, null, 2)}\n`);
          parts.push(`${proc.processVarName} (${parsed.transaction.length} header, ${parsed.transactionLine.length} line)`);
        }
        return parts.join(", ");
      },
    );
    log(output, `Fetched commerce attributes from ${label}: ${summary}`);
    void vscode.window.showInformationMessage(`Saved commerce attributes for ${label}: ${summary}.`);
    return true;
  } catch (error) {
    log(output, `Fetch commerce attributes from ${label} failed`, error);
    void vscode.window.showErrorMessage(`Fetch failed: ${error instanceof Error ? error.message : String(error)}`);
    return false;
  }
}

async function populateMenuItems(
  attributes: ParsedAttribute[],
  env: { url: string; username: string },
  password: string,
  processVarName: string,
  docVarName: string,
  signal: AbortSignal,
  output: vscode.OutputChannel,
): Promise<number> {
  let updated = 0;
  for (const attr of attributes) {
    if (!isMenuAttribute(attr)) continue;
    if (signal.aborted) break;
    try {
      const rawItems = await fetchCommerceAttributeMenuItems(env, password, processVarName, docVarName, attr.variableName, signal);
      attr.menuItems = rawItems.map(parseMenuItem).filter((m): m is ParsedMenuItem => m !== null);
      updated++;
    } catch (error) {
      log(output, `Failed to fetch menu items for ${processVarName}.${docVarName}.${attr.variableName}`, error);
    }
  }
  return updated;
}

export async function fetchCommerceAttributeDetailsCommand(
  service: EnvironmentService,
  output: vscode.OutputChannel,
  preselected?: unknown,
): Promise<boolean> {
  const workspace = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
  if (workspace === undefined) {
    void vscode.window.showErrorMessage("Open a workspace folder first; attribute metadata is saved inside it.");
    return false;
  }
  const selected = await resolveSelectedEnvironment(service, output, preselected);
  if (selected === null) return false;
  const label = `${selected.customer} / ${selected.environment.name}`;
  const envRoot = join(workspace, environmentFolderName(selected.customer), environmentFolderName(selected.environment.name));
  if ((await requireSystemAttributes(envRoot, label, selected)) === null) return false;
  const password = await resolvePassword(service, selected);
  if (password === null) return false;

  const processes = commerceProcessesOf(selected.environment);

  try {
    const summary = await vscode.window.withProgress(
      { location: vscode.ProgressLocation.Notification, title: `Fetching attribute details from ${label}...`, cancellable: true },
      async (progress, token) => {
        const controller = new AbortController();
        token.onCancellationRequested(() => controller.abort());
        const parts: string[] = [];

        for (const proc of processes) {
          const filePath = join(envRoot, "metadata", environmentFolderName(proc.processVarName), "attributes.json");
          if (!existsSync(filePath)) continue;
          const parsed = parseProcessAttributesJson(readFileSync(filePath, "utf8"));
          if (parsed === null) {
            log(output, `Skipping invalid ${filePath}`);
            continue;
          }
          progress.report({ message: `${proc.processVarName}: fetching menu items...` });
          const headerCount = await populateMenuItems(
            parsed.transaction, selected.environment, password, proc.processVarName, parsed.transactionVarName, controller.signal, output,
          );
          const lineCount = await populateMenuItems(
            parsed.transactionLine, selected.environment, password, proc.processVarName, parsed.transactionLineVarName, controller.signal, output,
          );
          await writeTextFile(filePath, `${JSON.stringify(parsed, null, 2)}\n`);
          parts.push(`${proc.processVarName} (${headerCount} header, ${lineCount} line menus)`);
        }
        return parts.join(", ");
      },
    );
    if (summary === "") {
      void vscode.window.showWarningMessage(`No attributes.json found for ${label}. Run Fetch Commerce Attributes first.`);
      return false;
    }
    log(output, `Fetched attribute details from ${label}: ${summary}`);
    void vscode.window.showInformationMessage(`Saved attribute details for ${label}: ${summary}.`);
    return true;
  } catch (error) {
    log(output, `Fetch attribute details from ${label} failed`, error);
    void vscode.window.showErrorMessage(`Fetch failed: ${error instanceof Error ? error.message : String(error)}`);
    return false;
  }
}
