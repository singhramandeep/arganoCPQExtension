// "Run All Steps" of Manage Customer Environments. Every question comes before the first step, so that the run needs nobody.
// Answers of the last time are used again, except where local work could be lost.

import * as vscode from "vscode";
import { ALL_SETUP_ACTIONS, isOptionalStep, setupStepPurpose, setupStepTitle } from "../shared/environment-setup.ts";
import type { AnySetupStep } from "../shared/environment-setup.ts";
import { counted } from "../shared/counted.ts";
import { withTook } from "../shared/elapsed.ts";
import { environmentKey, type Environment } from "../shared/environments.ts";
import { selectedProcessesOf } from "../shared/selected-processes.ts";
import { loadSystemAttributes } from "./attribute-notes-store.ts";
import { resolvePassword } from "./commands/download.ts";
import { askFamilies } from "./commands/fetch-config-attributes.ts";
import type { EnvironmentService } from "./environment-service.ts";
import { log } from "./files.ts";
import { askAboutUnselected, unselectedProcessFolders } from "./process-cleanup.ts";
import type { State } from "./steady-state.ts";
import type { StepLock, StepOptions } from "./step-lock.ts";
import type { ValidationTracker } from "./validation-tracker.ts";

/** The steps that were ticked the last time, by environment key. */
const TICKED_STATE_KEY = "argano.bml.runAllSteps";

export interface RunAllDeps {
  service: EnvironmentService;
  output: vscode.OutputChannel;
  tracker: Pick<ValidationTracker, "countUnsavedChanges">;
  state: State;
  lock: Pick<StepLock, "show">;
  /** Runs one step and remembers that it ran. */
  runStep: (step: AnySetupStep, options: StepOptions) => Promise<boolean>;
}

type Answers = Omit<StepOptions, "isPart" | "onCancel" | "onNote">;

async function pickSteps(state: State, key: string, label: string): Promise<AnySetupStep[] | null> {
  const saved = state.get<Record<string, unknown>>(TICKED_STATE_KEY) ?? {};
  const last = Array.isArray(saved[key]) ? (saved[key] as unknown[]) : ALL_SETUP_ACTIONS;
  const items = ALL_SETUP_ACTIONS.map((action) => ({
    label: setupStepTitle(action),
    description: isOptionalStep(action) ? "optional" : "",
    detail: setupStepPurpose(action),
    picked: last.includes(action),
    action,
  }));
  const chosen = await vscode.window.showQuickPick(items, { canPickMany: true, title: `Run All Steps: ${label}`, placeHolder: "The steps to run, one after the other", ignoreFocusOut: true });
  if (chosen === undefined || chosen.length === 0) return null;
  const actions = new Set(chosen.map((item) => item.action));
  const steps = ALL_SETUP_ACTIONS.filter((action) => actions.has(action));
  await state.update(TICKED_STATE_KEY, { ...saved, [key]: steps });
  return steps;
}

/** The questions about the download: only about what could be lost. Null when the user stops. */
async function askAboutDownload({ service, tracker }: RunAllDeps, root: string | null, env: Environment, label: string): Promise<Answers | null> {
  if (root === null) return { agreedUnsaved: 0, agreedFolders: [] };
  const agreedUnsaved = await tracker.countUnsavedChanges(root);
  if (agreedUnsaved > 0) {
    const detail = `${counted(agreedUnsaved, "script")} of ${label} ${agreedUnsaved === 1 ? "has" : "have"} changes that are not saved to CPQ. ${setupStepTitle("downloadEnvironment")} replaces them.`;
    if ((await vscode.window.showWarningMessage("Replace your changes?", { modal: true, detail }, "Overwrite")) !== "Overwrite") return null;
  }
  const folders = unselectedProcessFolders(root, selectedProcessesOf(env));
  if (folders.length === 0) return { agreedUnsaved, agreedFolders: [] };
  const answer = await askAboutUnselected(folders, label, ["Delete Folders", "Keep Folders"]);
  return answer === undefined ? null : { agreedUnsaved, agreedFolders: answer === "Delete Folders" ? folders : [] };
}

/** The steps that ask for the system attributes when these are not saved. */
const NEEDS_SYSTEM_ATTRIBUTES: readonly AnySetupStep[] = ["fetchAttributes", "fetchAttributeDetails", "analyzeCode"];

/** The steps to run, with the system attributes when another step needs them. Null when the user stops. */
async function withSystemAttributes(steps: AnySetupStep[], root: string | null, label: string): Promise<AnySetupStep[] | null> {
  const needing = steps.filter((step) => NEEDS_SYSTEM_ATTRIBUTES.includes(step));
  if (needing.length === 0 || steps.includes("fetchSystemAttributes")) return steps;
  if (root !== null && (await loadSystemAttributes(root)) !== null) return steps;
  const missing = setupStepTitle("fetchSystemAttributes");
  const detail = `The system attributes of ${label} are not saved yet. These steps need them: ${needing.map(setupStepTitle).join(", ")}.`;
  if ((await vscode.window.showWarningMessage(`Run ${missing} too?`, { modal: true, detail }, "Run It Too")) !== "Run It Too") return null;
  return ALL_SETUP_ACTIONS.filter((step) => step === "fetchSystemAttributes" || steps.includes(step));
}

export async function runAllSteps(deps: RunAllDeps, customer: string, env: Environment): Promise<void> {
  const { service, output, state, lock, runStep } = deps;
  const label = `${customer} / ${env.name}`;
  const root = service.environmentFolder(customer, env.name);
  const ticked = await pickSteps(state, environmentKey(customer, env.name), label);
  const steps = ticked === null ? null : await withSystemAttributes(ticked, root, label);
  if (steps === null || (await resolvePassword(service, { customer, environment: env })) === null) return;

  const failed: AnySetupStep[] = [];
  let answers: Answers = { replaceAllCode: true };
  if (steps.includes("fetchConfigAttributes")) {
    const families = await askFamilies(service, output, { customer, environment: env });
    if (families === null) return;
    if (families === "failed") failed.push("fetchConfigAttributes");
    else answers = { ...answers, families };
  }
  if (steps.includes("downloadEnvironment")) {
    // Last, so that the answer is about the changes there are just before the download.
    const aboutDownload = await askAboutDownload(deps, root, env, label);
    if (aboutDownload === null) return;
    answers = { ...answers, ...aboutDownload };
  }

  const startedAt = Date.now();
  const done: AnySetupStep[] = [];
  const notes: string[] = [];
  const missed = (): string => (failed.length === 0 ? "" : `${failed.map(setupStepTitle).join(", ")} did not finish, see Output > Argano BML.`);
  const report = (text: string, isComplete: boolean): void => {
    const message = withTook([text, missed(), ...notes].filter((part) => part !== "").join(" "), startedAt);
    log(output, message);
    void (isComplete ? vscode.window.showInformationMessage(message) : vscode.window.showWarningMessage(message));
  };
  for (const step of steps) {
    if (failed.includes(step)) continue;
    let isCancelled = false;
    lock.show({ action: step, title: `${setupStepTitle(step)} of ${label}`, place: environmentKey(customer, env.name) });
    const ok = await runStep(step, { ...answers, isPart: true, onCancel: () => (isCancelled = true), onNote: (note) => notes.push(note) });
    // A cancelled step can still save a part and give true; the run stops all the same.
    if (ok && !isCancelled) done.push(step);
    else if (isOptionalStep(step) && !isCancelled) failed.push(step);
    else {
      const finished = done.length === 0 ? "No step finished." : `Finished: ${done.map(setupStepTitle).join(", ")}.`;
      report(`Run All Steps for ${label} stopped at ${setupStepTitle(step)}. ${finished}`, false);
      return;
    }
  }
  report(`Run All Steps finished ${counted(done.length, "step")} for ${label}.`, failed.length === 0);
}
