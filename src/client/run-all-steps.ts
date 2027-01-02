// "Run All Steps" of Manage Customer Environments. Every question comes before the first step, so that the run needs nobody.
// Answers of the last time are used again, except where local work could be lost.

import * as vscode from "vscode";
import { ALL_SETUP_ACTIONS, isOptionalStep, USERS_STEP, setupStepPurpose, setupStepTitle } from "../shared/environment-setup.ts";
import type { AnySetupStep } from "../shared/environment-setup.ts";
import { counted } from "../shared/counted.ts";
import { withTook } from "../shared/elapsed.ts";
import { environmentLabel } from "../shared/environment-tags.ts";
import { environmentKey, type Environment } from "../shared/environments.ts";
import { parsePendingSteps, PENDING_STEPS_KEY, withPending } from "../shared/pending-steps.ts";
import { selectedProcessesOf } from "../shared/selected-processes.ts";
import { showQuickPick, showWarningMessage } from "./dialogs.ts";
import { savedSystemAttributes } from "./environment-metadata.ts";
import { resolvePassword } from "./choose-environment.ts";
import type { SelectedEnvironment } from "./choose-environment.ts";
import { askFamilies } from "./commands/fetch-config-attributes.ts";
import type { EnvironmentService } from "./environment-service.ts";
import { log } from "./files.ts";
import { askAboutUnselected, unselectedProcessFolders } from "./process-cleanup.ts";
import type { State } from "./steady-state.ts";
import type { StepLock, StepOptions } from "./step-lock.ts";
import { askForUsers } from "./users-questions.ts";

/** The steps that were ticked the last time, by environment key. */
const TICKED_STATE_KEY = "argano.bml.runAllSteps";

export interface RunAllDeps {
  service: EnvironmentService;
  output: vscode.OutputChannel;
  state: State;
  lock: Pick<StepLock, "show">;
  /** Runs one step and remembers that it ran. */
  runStep: (step: AnySetupStep, options: StepOptions) => Promise<boolean>;
}

type Answers = Omit<StepOptions, "isPart" | "onCancel" | "onNote">;

/** Personal data is fetched only when the user ticks that step. */
const FIRST_TICKS = ALL_SETUP_ACTIONS.filter((action) => action !== USERS_STEP);

async function pickSteps(state: State, key: string, label: string): Promise<AnySetupStep[] | null> {
  const saved = state.get<Record<string, unknown>>(TICKED_STATE_KEY) ?? {};
  const last = Array.isArray(saved[key]) ? (saved[key] as unknown[]) : FIRST_TICKS;
  const items = ALL_SETUP_ACTIONS.map((action) => ({
    label: setupStepTitle(action),
    description: isOptionalStep(action) ? "optional" : "",
    detail: setupStepPurpose(action),
    picked: last.includes(action),
    action,
  }));
  const chosen = await showQuickPick(items, { canPickMany: true, title: `Run All Steps: ${label}`, placeHolder: "The steps to run, one after the other", ignoreFocusOut: true });
  if (chosen === undefined || chosen.length === 0) return null;
  const actions = new Set(chosen.map((item) => item.action));
  const steps = ALL_SETUP_ACTIONS.filter((action) => actions.has(action));
  await state.update(TICKED_STATE_KEY, { ...saved, [key]: steps });
  return steps;
}

/** The question about the download: folders it can delete. It never replaces changes of the user. Null when the user stops. */
async function askAboutDownload(root: string | null, env: Environment, label: string): Promise<Answers | null> {
  const folders = root === null ? [] : unselectedProcessFolders(root, selectedProcessesOf(env));
  if (folders.length === 0) return { agreedFolders: [] };
  const answer = await askAboutUnselected(folders, label, ["Delete Folders", "Keep Folders"]);
  return answer === undefined ? null : { agreedFolders: answer === "Delete Folders" ? folders : [] };
}

/** The steps that ask for the system attributes when these are not saved. */
const NEEDS_SYSTEM_ATTRIBUTES: readonly AnySetupStep[] = ["fetchAttributes", "fetchAttributeDetails", "analyzeCode"];

/** The steps to run, with the system attributes when another step needs them. Null when the user stops. */
async function withSystemAttributes(steps: AnySetupStep[], root: string | null, label: string): Promise<AnySetupStep[] | null> {
  const needing = steps.filter((step) => NEEDS_SYSTEM_ATTRIBUTES.includes(step));
  if (needing.length === 0 || steps.includes("fetchSystemAttributes")) return steps;
  if (root !== null && savedSystemAttributes(root) !== null) return steps;
  const missing = setupStepTitle("fetchSystemAttributes");
  const detail = `The system attributes of ${label} are not saved yet. These steps need them: ${needing.map(setupStepTitle).join(", ")}.`;
  if ((await showWarningMessage(`Run ${missing} too?`, { modal: true, detail }, "Run It Too")) !== "Run It Too") return null;
  return ALL_SETUP_ACTIONS.filter((step) => step === "fetchSystemAttributes" || steps.includes(step));
}

/** Everything the steps would ask, and the steps that cannot run because their question needed an answer of CPQ. Null when the user stops. */
async function askEverything({ service, output, state }: RunAllDeps, steps: readonly AnySetupStep[], selected: SelectedEnvironment, root: string | null): Promise<{ answers: Answers; failed: AnySetupStep[] } | null> {
  const failed: AnySetupStep[] = [];
  let answers: Answers = { replaceAllCode: true };
  if (steps.includes("fetchConfigAttributes")) {
    const families = await askFamilies(service, output, selected);
    if (families === null) return null;
    if (families === "failed") failed.push("fetchConfigAttributes");
    else answers = { ...answers, families };
  }
  if (steps.includes(USERS_STEP)) {
    const aboutUsers = await askForUsers(service, output, state, selected);
    if (aboutUsers === null) return null;
    if (aboutUsers === "failed") failed.push(USERS_STEP);
    else answers = { ...answers, ...aboutUsers };
  }
  if (steps.includes("downloadEnvironment")) {
    const aboutDownload = await askAboutDownload(root, selected.environment, environmentLabel(selected.customer, selected.environment));
    if (aboutDownload === null) return null;
    answers = { ...answers, ...aboutDownload };
  }
  return { answers, failed };
}

interface RunPlan {
  steps: AnySetupStep[];
  answers: Answers;
  failed: AnySetupStep[];
}

/** Every question before the first step. Null when the user stops. */
async function planRun(deps: RunAllDeps, selected: SelectedEnvironment, label: string): Promise<RunPlan | null> {
  const { service, state } = deps;
  const { customer, environment } = selected;
  const root = service.environmentFolder(customer, environment.name);
  const ticked = await pickSteps(state, environmentKey(customer, environment.name), label);
  const steps = ticked === null ? null : await withSystemAttributes(ticked, root, label);
  if (steps === null || (await resolvePassword(service, selected)) === null) return null;
  const asked = await askEverything(deps, steps, selected, root);
  return asked === null ? null : { steps, ...asked };
}

export async function runAllSteps(deps: RunAllDeps, customer: string, env: Environment): Promise<void> {
  const { output, state, lock, runStep } = deps;
  const label = environmentLabel(customer, env);
  const plan = await planRun(deps, { customer, environment: env }, label);
  if (plan === null) return;
  const { steps, answers, failed } = plan;

  const startedAt = Date.now();
  const place = environmentKey(customer, env.name);
  const run = { startedAt, steps };
  // Without a tick from here on, until each one has finished; also when the run stops before that.
  const setPending = (pending: readonly AnySetupStep[]): Thenable<void> => state.update(PENDING_STEPS_KEY, withPending(parsePendingSteps(state.get(PENDING_STEPS_KEY)), place, pending));
  await setPending(steps);
  const done: AnySetupStep[] = [];
  const notes: string[] = [];
  const missed = (): string => (failed.length === 0 ? "" : `${failed.map(setupStepTitle).join(", ")} did not finish, see Output > Oracle CPQ BML Workbench.`);
  const report = (text: string, isComplete: boolean): void => {
    const message = withTook([text, missed(), ...notes].filter((part) => part !== "").join(" "), startedAt);
    log(output, message);
    void (isComplete ? vscode.window.showInformationMessage(message) : showWarningMessage(message));
  };
  for (const step of steps) {
    if (failed.includes(step)) continue;
    let isCancelled = false;
    lock.show({ action: step, title: `${setupStepTitle(step)} of ${label}`, place, run });
    const ok = await runStep(step, { ...answers, isPart: true, onCancel: () => (isCancelled = true), onNote: (note) => notes.push(note) });
    // A cancelled step can still save a part and give true; the run stops all the same.
    if (isCancelled) await setPending([step]);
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
