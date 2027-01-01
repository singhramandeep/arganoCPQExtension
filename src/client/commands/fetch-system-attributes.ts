// "BML: Fetch System Attributes" - saves the environment's system attributes as metadata/system-attributes.json and .md.

import * as vscode from "vscode";
import { setupStepTitle } from "../../shared/environment-setup.ts";
import { countAttributeUses } from "../../shared/analyze-code.ts";
import type { ScriptInput } from "../../shared/analyze-code.ts";
import { countUses } from "../../shared/attribute-notes.ts";
import { parseSystemAttributes } from "../../shared/system-attributes.ts";
import { selectedProcessesOf } from "../../shared/selected-processes.ts";
import type { SelectedProcesses } from "../../shared/selected-processes.ts";
import type { SystemAttribute } from "../../shared/system-attributes.ts";
import { fetchSystemAttributes } from "../cpq-api.ts";
import { showWarningMessage } from "../dialogs.ts";
import type { EnvironmentService } from "../environment-service.ts";
import { updateAttributeNotes } from "../attribute-notes-store.ts";
import { saveSystemAttributes, savedSystemAttributes } from "../environment-metadata.ts";
import type { StepOptions } from "../step-lock.ts";
import { collectScripts } from "../script-files.ts";
import { runFetch } from "../environment-fetch.ts";
import { chooseEnvironment } from "../choose-environment.ts";

/** The system attributes are mandatory: without them the later steps would sort attributes into the wrong lists. Offers to fetch them, and returns null when they are still missing. */
export async function requireSystemAttributes(envRoot: string, label: string, selected: unknown): Promise<SystemAttribute[] | null> {
  const existing = savedSystemAttributes(envRoot);
  if (existing !== null) return existing;
  const action = "Fetch system attributes";
  const choice = await showWarningMessage(`Fetch the system attributes of ${label} first (${setupStepTitle("fetchSystemAttributes")}).`, action);
  if (choice !== action || (await vscode.commands.executeCommand<boolean>("argano.bml.fetchSystemAttributes", selected, { isPart: true })) !== true) return null;
  return savedSystemAttributes(envRoot);
}

/** Saves the use counts of the system attributes and writes system-attributes.md. */
export async function countSystemAttributeUses(envRoot: string, scripts: readonly ScriptInput[], selected: SelectedProcesses): Promise<void> {
  await updateAttributeNotes({ envRoot, process: null, selected }, ({ lists, notes }) => countUses(notes, "system", countAttributeUses(scripts, lists[0])));
}

export async function fetchSystemAttributesCommand(service: EnvironmentService, output: vscode.OutputChannel, preselected?: unknown, options?: StepOptions): Promise<boolean> {
  const selected = await chooseEnvironment(service, output, preselected, "Open a workspace folder first; attribute metadata is saved inside it.");
  if (selected === null) return false;
  const { label, root } = selected;
  return runFetch({ step: "fetchSystemAttributes", service, output, selected, options }, async ({ environment, password, ask, save }) => {
    const attributes = await ask(`Fetching system attributes from ${label}...`, async ({ signal }) => parseSystemAttributes(await fetchSystemAttributes(environment, password, signal)));
    if (attributes.length === 0) throw new Error("The CPQ server returned no system attributes.");
    await save(`Saving the system attributes of ${label}...`, async () => {
      await saveSystemAttributes(root, attributes);
      const processes = selectedProcessesOf(environment);
      await countSystemAttributeUses(root, collectScripts(root, processes), processes);
    });
    return `Saved ${attributes.length} system attributes for ${label}.`;
  });
}
