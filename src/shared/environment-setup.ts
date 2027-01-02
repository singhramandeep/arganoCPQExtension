// The setup of one environment in Manage Customer Environments: the ordered steps, which of them to show, and what is remembered per environment.

import { parseCommerceProcessOptions } from "./commerce-process-options.ts";
import type { CommerceProcessOption } from "./commerce-process-options.ts";
import { environmentKey } from "./environments.ts";
import { stepRunKey } from "./step-run.ts";
import type { StepRunMap } from "./step-run.ts";

export const SETUP_GROUPS = ["Code", "Attributes and Data", "Analysis", "Users"] as const;
export type SetupGroup = (typeof SETUP_GROUPS)[number];

/** Every step in its group, in the order they must run the first time. The position is the step number shown everywhere. */
const ALL_STEPS = [
  ["downloadEnvironment", "Code", "Download Code", "Gets the Util and Commerce libraries that you can edit and deploy."],
  ["getAllCode", "Code", "Get All Code", "Gets every script of the site, including rules and configuration, to read and search."],
  ["fetchSystemAttributes", "Attributes and Data", "Fetch System Attributes", "Gets the attributes that CPQ itself provides. The next steps need it."],
  ["fetchAttributes", "Attributes and Data", "Fetch Commerce Attributes", "Gets the header and line attributes of your ticked processes, for suggestions, hover and checks."],
  ["fetchAttributeDetails", "Attributes and Data", "Fetch Commerce Attribute Details", "Adds the menu options of those attributes."],
  ["fetchConfigAttributes", "Attributes and Data", "Get Configuration Attributes", "Gets the attributes and array sets of your product families, lines and models."],
  ["fetchDataTables", "Attributes and Data", "Fetch Data Tables", "Gets table and column names, for suggestions and checks in queries."],
  ["analyzeCode", "Analysis", "Analyze Code", "Counts how often your scripts use each attribute, library and data table, so that the most used come first."],
  ["getUsersAndGroups", "Users", "Get Users and Groups", "Gets the users of the site, its user groups and who is in them."],
] as const;

export type AnySetupStep = (typeof ALL_STEPS)[number][0];
export const ALL_CODE_STEP = "getAllCode";
export const USERS_STEP = "getUsersAndGroups";
/** No other step waits for these, and they do not count as steps that must be done. */
const OPTIONAL_STEPS = [ALL_CODE_STEP, "fetchConfigAttributes", USERS_STEP] as const;
export type SetupStepAction = Exclude<AnySetupStep, (typeof OPTIONAL_STEPS)[number]>;
export const isOptionalStep = (action: AnySetupStep): action is (typeof OPTIONAL_STEPS)[number] => OPTIONAL_STEPS.some((step) => step === action);
export const ALL_SETUP_ACTIONS: readonly AnySetupStep[] = ALL_STEPS.map(([action]) => action);
/** The steps that must be done, without the optional ones. */
export const SETUP_STEP_ACTIONS: readonly SetupStepAction[] = ALL_SETUP_ACTIONS.filter((action): action is SetupStepAction => !isOptionalStep(action));

const stepOf = (action: AnySetupStep): (typeof ALL_STEPS)[number] => ALL_STEPS[ALL_SETUP_ACTIONS.indexOf(action)];

export const setupStepNumber = (action: AnySetupStep): number => ALL_SETUP_ACTIONS.indexOf(action) + 1;
export const setupStepGroup = (action: AnySetupStep): SetupGroup => stepOf(action)[1];
/** What a step asks the user when it runs. The settings page always shows it, also when the step is done. */
const STEP_INPUT: Partial<Record<AnySetupStep, string>> = {
  downloadEnvironment: "Requires input: which version to keep of scripts that changed here and on CPQ, and whether to delete the folders of processes that are not ticked.",
  getAllCode: "Requires input: whether to replace All Code when you have it already.",
  fetchConfigAttributes: "Requires input: which product families to read.",
  getUsersAndGroups: "Requires input: which companies to include, and for production whether to keep the users on this computer.",
};
export const setupStepInput = (action: AnySetupStep): string => STEP_INPUT[action] ?? "";
export const setupStepPurpose = (action: AnySetupStep): string => [stepOf(action)[3], setupStepInput(action)].filter((text) => text !== "").join(" ");

/** `Download Code`, for a message where the number says nothing. */
export const setupStepName = (action: AnySetupStep): string => stepOf(action)[2];

/** `Step 1: Download Code` */
export function setupStepTitle(action: AnySetupStep): string {
  return `Step ${setupStepNumber(action)}: ${stepOf(action)[2]}`;
}

/** What the environment's folder shows about earlier runs. */
export interface EnvironmentSetupProgress {
  hasDownload: boolean;
  hasSystemAttributes: boolean;
  hasAttributes: boolean;
  hasDataTables: boolean;
  hasCommonVariables: boolean;
}

/** Remembered per environment in extension globalState. Never holds credentials. */
export interface SetupRecord {
  /** Epoch ms of the last Save of the connection or the commerce processes. */
  updatedAt?: number;
  /** Epoch ms of the last save that changed a setting. From then on files of earlier runs do not count, only recorded runs do. */
  resetAt?: number;
  /** The commerce processes the site returned; absent until they are fetched. */
  processes?: CommerceProcessOption[];
}

/** Until 0.1.90 a save was recorded as a step under this name. */
const LEGACY_SAVE_STEP = "saveEnvironment";

export type SetupRecordMap = Readonly<Record<string, SetupRecord>>;

export const SETUP_RECORD_STATE_KEY = "argano.bml.environmentSetup";

export function parseSetupRecords(raw: unknown): SetupRecordMap {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return {};
  const records: Record<string, SetupRecord> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (typeof value !== "object" || value === null) continue;
    const { updatedAt, resetAt, processes } = value as Record<string, unknown>;
    const record: SetupRecord = {};
    if (typeof updatedAt === "number" && Number.isFinite(updatedAt)) record.updatedAt = updatedAt;
    if (typeof resetAt === "number" && Number.isFinite(resetAt)) record.resetAt = resetAt;
    if (Array.isArray(processes)) record.processes = parseCommerceProcessOptions(processes);
    records[key] = record;
  }
  return records;
}

export interface VisibleSetupStep {
  action: SetupStepAction;
  finished: boolean;
}

/** Steps to show: every finished one up to the first that is not finished, which is the next to run. */
export function visibleSetupSteps(
  customer: string,
  environment: string,
  progress: EnvironmentSetupProgress,
  runs: StepRunMap,
  record: SetupRecord | undefined,
): VisibleSetupStep[] {
  const files: Partial<Record<SetupStepAction, boolean>> = {
    downloadEnvironment: progress.hasDownload,
    fetchSystemAttributes: progress.hasSystemAttributes,
    fetchAttributes: progress.hasAttributes,
    fetchDataTables: progress.hasDataTables,
    analyzeCode: progress.hasCommonVariables,
  };
  const reset = record?.resetAt !== undefined;
  const finished = SETUP_STEP_ACTIONS.map((action) => {
    const ran = runs[stepRunKey(customer, environment, action)] !== undefined;
    return files[action] === undefined ? ran : files[action] && (ran || !reset);
  });
  // Attribute details leave no file of their own, so on an environment set up earlier a later finished step stands for them.
  const details = SETUP_STEP_ACTIONS.indexOf("fetchAttributeDetails");
  if (!reset && finished.slice(details + 1).some(Boolean)) finished[details] = true;
  const next = finished.indexOf(false);
  return SETUP_STEP_ACTIONS.slice(0, next === -1 ? undefined : next + 1).map((action, i) => ({ action, finished: finished[i] }));
}

function runKeys(customer: string, environment: string): string[] {
  return [...ALL_SETUP_ACTIONS, LEGACY_SAVE_STEP].map((step) => stepRunKey(customer, environment, step));
}

/** The run history without this environment's entries. */
export function withoutStepRuns(runs: StepRunMap, customer: string, environment: string): StepRunMap {
  const own = new Set(runKeys(customer, environment));
  return Object.fromEntries(Object.entries(runs).filter(([key]) => !own.has(key)));
}

/** Epoch ms of the newest Save or finished step, or undefined when nothing is recorded. */
export function lastUpdatedAt(customer: string, environment: string, runs: StepRunMap, records: SetupRecordMap): number | undefined {
  const times = runKeys(customer, environment).flatMap((key) => runs[key]?.endedAt ?? []);
  const saved = records[environmentKey(customer, environment)]?.updatedAt;
  if (saved !== undefined) times.push(saved);
  return times.length === 0 ? undefined : Math.max(...times);
}

/** Shown after every update and at the top of every release's notes, because a new version can expect new or changed metadata files. */
export function upgradeInstruction(): string {
  return `After every update, open BML: Manage Customer Environments and run ${setupStepTitle(SETUP_STEP_ACTIONS[0])} to ${setupStepTitle(SETUP_STEP_ACTIONS[SETUP_STEP_ACTIONS.length - 1])} again for each environment, so the metadata files are created again. Optional steps only when you use them. Step 1 keeps your changes: a script that also changed on CPQ waits for your decision.`;
}
