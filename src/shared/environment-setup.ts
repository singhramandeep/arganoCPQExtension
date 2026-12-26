// The setup of one environment in Manage Customer Environments: the ordered steps, which of them to show, and what is remembered per environment.

import { parseCommerceProcessOptions } from "./commerce-process-options.ts";
import type { CommerceProcessOption } from "./commerce-process-options.ts";
import { environmentKey } from "./environments.ts";
import { stepRunKey } from "./step-run.ts";
import type { StepRunMap } from "./step-run.ts";

/** Action, name and purpose of each step, in the order they must run the first time. The position is the step number shown everywhere. */
const SETUP_STEPS = [
  ["downloadEnvironment", "Download code", "Gets the Util and Commerce libraries from CPQ and lists them in the library directory."],
  ["fetchSystemAttributes", "Fetch system attributes", "Puts each attribute in the right metadata list. The next steps need it."],
  ["fetchAttributes", "Fetch attributes", "Gives completion, hover help and checks for the commerce attributes your scripts use."],
  ["fetchAttributeDetails", "Fetch attribute details", "Adds the menu values of Menu attributes."],
  ["fetchDataTables", "Fetch data tables", "Gives completion and checks for the tables and columns in your queries."],
  ["analyzeCode", "Analyze code", "Counts which attributes, libraries and data tables your scripts use."],
] as const;

export type SetupStepAction = (typeof SETUP_STEPS)[number][0];
export const SETUP_STEP_ACTIONS: readonly SetupStepAction[] = SETUP_STEPS.map(([action]) => action);

/** For example `Step 2: Fetch system attributes`. */
export function setupStepTitle(action: SetupStepAction): string {
  return `Step ${setupStepNumber(action)}: ${SETUP_STEPS[SETUP_STEP_ACTIONS.indexOf(action)][1]}`;
}

export const setupStepNumber = (action: SetupStepAction): number => SETUP_STEP_ACTIONS.indexOf(action) + 1;

/** Optional: it has no number of its own, no other step waits for it, and it does not count as a step that must be done. */
export const ALL_CODE_STEP = {
  action: "getAllCode",
  number: "1a",
  title: "Step 1a (optional, experimental): Get All Code",
  purpose: "Gets every script of the site, also those of rules and configuration, to read in the Global BML Workspace.",
} as const;

/** One sentence on what the step is for. */
export const setupStepPurpose = (action: SetupStepAction): string => SETUP_STEPS[SETUP_STEP_ACTIONS.indexOf(action)][2];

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
  return [...SETUP_STEP_ACTIONS, ALL_CODE_STEP.action, LEGACY_SAVE_STEP].map((step) => stepRunKey(customer, environment, step));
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

/** Shown after every upgrade and at the top of every release's notes, because a new version can expect new or changed metadata files. */
export function upgradeInstruction(): string {
  return `After every upgrade, open BML: Manage Customer Environments and run ${setupStepTitle(SETUP_STEP_ACTIONS[0])} to ${setupStepTitle(SETUP_STEP_ACTIONS[SETUP_STEP_ACTIONS.length - 1])} again for each environment, so the metadata files are created again. Step 1 overwrites local code, so deploy or back up your changes first.`;
}
