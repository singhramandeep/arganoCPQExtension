// "BML: Fetch Commerce Attributes" - downloads and parses transaction & line attributes for each configured commerce process.

import * as vscode from "vscode";
import { buildProcessAttributes, parseMenuItem } from "../../shared/attributes.ts";
import type { ParsedAttribute, ParsedMenuItem } from "../../shared/attributes.ts";
import { isMenuAttribute } from "../../shared/attributes-explorer.ts";
import { commerceProcessesOf } from "../../shared/environments.ts";
import { fetchCommerceAttributeMenuItems, fetchCommerceAttributes } from "../cpq-api.ts";
import { showWarningMessage } from "../dialogs.ts";
import type { EnvironmentService } from "../environment-service.ts";
import { log } from "../files.ts";
import type { StepOptions } from "../step-lock.ts";
import { runFetch } from "../environment-fetch.ts";
import type { ProcessAttributesFile } from "../../shared/attributes.ts";
import { chooseEnvironment } from "../choose-environment.ts";
import { saveAttributes, savedAttributes } from "../environment-metadata.ts";
import { requireSystemAttributes } from "./fetch-system-attributes.ts";

export async function fetchCommerceAttributesCommand(
  service: EnvironmentService,
  output: vscode.OutputChannel,
  preselected?: unknown,
  options?: StepOptions,
): Promise<boolean> {
  const selected = await chooseEnvironment(service, output, preselected, "Open a workspace folder first; attribute metadata is saved inside it.");
  if (selected === null) return false;
  const { label, root } = selected;
  if ((await requireSystemAttributes(root, label, selected)) === null) return false;
  const titleOf = (process: string): string => service.processTitle(selected.customer, selected.environment.name, process);

  return runFetch({ step: "fetchAttributes", service, output, selected, options }, async ({ environment, password, ask, save }) => {
    const files = await ask(`Fetching commerce attributes from ${label}...`, async ({ signal, report }) => {
      const read: ProcessAttributesFile[] = [];
      for (const { processVarName, transactionVarName, transactionLineVarName } of commerceProcessesOf(environment)) {
        report(`${titleOf(processVarName)}: fetching ${transactionVarName}...`);
        const rawHeader = await fetchCommerceAttributes(environment, password, processVarName, transactionVarName, signal);
        report(`${titleOf(processVarName)}: fetching ${transactionLineVarName}...`);
        const rawLine = await fetchCommerceAttributes(environment, password, processVarName, transactionLineVarName, signal);
        read.push({ ...buildProcessAttributes(processVarName, transactionVarName, transactionLineVarName, rawHeader, rawLine), hasIds: true });
      }
      return read;
    });
    await save(`Saving the commerce attributes of ${label}...`, async () => {
      for (const file of files) await saveAttributes(root, file);
    });
    const summary = files.map((file) => `${titleOf(file.processVarName)}: ${file.transaction.length} header, ${file.transactionLine.length} line`).join(", ");
    return `Saved commerce attributes for ${label}: ${summary}.`;
  });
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
      if (signal.aborted) break;
      log(output, `Failed to fetch menu items for ${processVarName}.${docVarName}.${attr.variableName}`, error);
    }
  }
  // After a cancel the menus are not complete, so nothing may be saved.
  signal.throwIfAborted();
  return updated;
}

export async function fetchCommerceAttributeDetailsCommand(
  service: EnvironmentService,
  output: vscode.OutputChannel,
  preselected?: unknown,
  options?: StepOptions,
): Promise<boolean> {
  const selected = await chooseEnvironment(service, output, preselected, "Open a workspace folder first; attribute metadata is saved inside it.");
  if (selected === null) return false;
  const { label, root } = selected;
  if ((await requireSystemAttributes(root, label, selected)) === null) return false;
  const titleOf = (process: string): string => service.processTitle(selected.customer, selected.environment.name, process);

  return runFetch({ step: "fetchAttributeDetails", service, output, selected, options }, async ({ environment, password, ask, savePart }) => {
    const summary = await ask(`Fetching attribute details from ${label}...`, async ({ signal, report }) => {
      const done: string[] = [];
      for (const { processVarName } of commerceProcessesOf(environment)) {
        const saved = savedAttributes(root, processVarName, output);
        if (saved.status === "invalid") log(output, `Skipping the damaged attributes.json of ${processVarName}`);
        if (saved.status !== "ok") continue;
        const { file } = saved;
        const title = titleOf(processVarName);
        report(`${title}: fetching menu items...`);
        const headerCount = await populateMenuItems(file.transaction, environment, password, processVarName, file.transactionVarName, signal, output);
        const lineCount = await populateMenuItems(file.transactionLine, environment, password, processVarName, file.transactionLineVarName, signal, output);
        // One request for each menu: a cancel must not lose the processes that are finished.
        await savePart(title, () => saveAttributes(root, file));
        done.push(`${title}: ${headerCount} header, ${lineCount} line menus`);
      }
      return done.join(", ");
    });
    if (summary !== "") return `Saved attribute details for ${label}: ${summary}.`;
    void showWarningMessage(`No usable attributes.json found for ${label}. Run Fetch Commerce Attributes first.`);
    return null;
  });
}
