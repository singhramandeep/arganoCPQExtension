// The "Manage Environments" page: pick an environment, then its connection, commerce processes and setup steps.
// The panel owns the state and renders the page again after a message; the script reads fields, posts messages and handles small display changes.

import { processTitle } from "../../shared/cpq-names.ts";
import { clockText, elapsedText } from "../../shared/elapsed.ts";
import { DEFAULT_COMMERCE_PROCESS, environmentKey, environmentPlatform, isReadOnly, restVersionOf } from "../../shared/environments.ts";
import type { CommerceProcessConfig, Customer, Environment } from "../../shared/environments.ts";
import { ENVIRONMENT_TAGS, environmentTitle, placeFor, tagOf, typeOfTag, usedTags } from "../../shared/environment-tags.ts";
import { ALL_SETUP_ACTIONS, isOptionalStep, lastUpdatedAt, SETUP_GROUPS, SETUP_STEP_ACTIONS, setupStepGroup, setupStepInput, setupStepNumber, setupStepPurpose, setupStepTitle } from "../../shared/environment-setup.ts";
import type { AnySetupStep, SetupRecordMap, VisibleSetupStep } from "../../shared/environment-setup.ts";
import { EXPLORER_GUIDE, OPEN_EXPLORER } from "../../shared/explorer-guide.ts";
import { stepMarkOf } from "../../shared/pending-steps.ts";
import type { PendingSteps, StepMark } from "../../shared/pending-steps.ts";
import { formatLastRunHint, formatRelativeAgo, stepRunKey } from "../../shared/step-run.ts";
import type { StepRun, StepRunMap } from "../../shared/step-run.ts";
import { HELP } from "../../shared/guides.ts";
import { escapeHtml, facts, note, page, part, PLACE_KIND, table } from "./html.ts";
import type { Band } from "./html.ts";
import { MODE_NAMES, READ_ONLY, startMode, withMode } from "../../shared/read-only.ts";

export interface EnvironmentsView {
  /** The environment whose settings are shown; null when there is none. */
  selected: { customer: string; environment: string } | null;
  /** The customer that a new environment is being added to; shown instead of `selected`. */
  addingTo: string | null;
  editingConnection: boolean;
  /** Commerce process rows being edited and not saved yet. */
  draft: CommerceProcessConfig[] | null;
  /** Ticked processes that are not applied yet; undefined when the ticks match the rows. */
  ticked?: readonly string[];
  /** Something to check in the rows, for example documents that could not be read. */
  notice?: string;
}

export interface EnvironmentsPageInput {
  customers: readonly Customer[];
  /** Keys (`customer/environment`) that have a password in secret storage. */
  passwordsSet: ReadonlySet<string>;
  view: EnvironmentsView;
  /** Commerce processes saved for the selected environment; empty until they are saved once. */
  savedProcesses: readonly CommerceProcessConfig[];
  /** Steps to show for the selected environment, in order. */
  visibleSteps: readonly VisibleSetupStep[];
  /** Steps whose files an older version saved, without the IDs of the attributes. */
  stepsWithoutIds?: readonly AnySetupStep[];
  /** Why the process list could not be loaded; then a process can also be typed by hand. */
  listError?: string;
  /** The last request for the list found a version that works, also when the list was empty. */
  isVersionConfirmed?: boolean;
  /** A request is running, so the page takes no input. */
  busy?: boolean;
  /** The step that runs now, of whichever environment; then no other one can start. */
  running?: { action: AnySetupStep | null; title: string; place: string; startedAt: number; run?: { startedAt: number; steps: readonly AnySetupStep[] } } | null;
  /** Steps of the last Run All Steps that did not finish yet, by `environmentKey`: they get no tick. */
  pendingSteps?: PendingSteps;
  /** The message about the CPQ Explorer, until the user closes it for this version. */
  isGuideShown?: boolean;
  stepRuns: StepRunMap;
  setupRecords: SetupRecordMap;
  authorName?: string;
  nonce: string;
  cspSource: string;
}

const flag = (on: boolean, name: string): string => (on ? ` ${name}` : "");

function options(values: readonly (readonly [string, string])[], selected: string): string {
  return values.map(([value, label]) => `<option value="${escapeHtml(value)}"${flag(value === selected, "selected")}>${escapeHtml(label)}</option>`).join("");
}

/** Leaving would drop what is being edited, so that is settled first with Save or Cancel. */
function lockOf({ addingTo, editingConnection, draft }: EnvironmentsView): string {
  return addingTo !== null || editingConnection || draft !== null ? " disabled" : "";
}

function picker(input: EnvironmentsPageInput): string {
  const { selected, addingTo } = input.view;
  const now = Date.now();
  const lock = lockOf(input.view);
  const shown = addingTo === null ? selected : null;
  const entries = input.customers.flatMap((customer) =>
    customer.environments.map((env) => {
      const updated = lastUpdatedAt(customer.name, env.name, input.stepRuns, input.setupRecords);
      const when = updated === undefined ? "not updated yet" : `updated ${formatRelativeAgo(updated, now)}`;
      const isShown = shown?.customer === customer.name && shown.environment === env.name;
      return `<option data-customer="${escapeHtml(customer.name)}" data-environment="${escapeHtml(env.name)}"${flag(isShown, "selected")}>${escapeHtml(`${customer.name} / ${environmentTitle(env)}, ${withMode(env.type, env)}, ${when}`)}</option>`;
    }),
  );
  const placeholder = shown === null ? `<option selected disabled>${entries.length > 0 ? "Select an environment" : "No environments yet"}</option>` : "";
  return `<select id="environment" aria-label="Environment" data-change="selectEnvironment"${lock}>${placeholder}${entries.join("")}</select>
<button type="button" data-action="startAdd"${input.customers.length === 0 ? " disabled" : lock}>Add environment</button>`;
}

/** What a save with the other type does. The script shows the one that fits the choice. */
function typeWarning(env: Environment | null, tag: string | undefined): string {
  if (env === null) return "";
  const other = env.type === "prod" ? "non-prod" : "prod";
  const text = other === "prod" ? "This makes it a production environment. Save and Deploy are then blocked, unless your settings allow them." : "This makes it a test environment. Save and Deploy are then possible.";
  const isShown = tag !== undefined && typeOfTag(tag) === other;
  return `<div data-type-warning="${other}"${flag(!isShown, "hidden")}>${note(`${text} The setup steps start again.`)}</div>`;
}

/** The choice of the tag. One that another environment has is shown, but cannot be chosen. */
function tagField(tag: string | undefined, used: ReadonlyMap<string, string>): string {
  const choices = ENVIRONMENT_TAGS.map((value) => {
    const user = used.get(value);
    return `<option value="${value}" data-type="${typeOfTag(value)}"${flag(value === tag, "selected")}${flag(user !== undefined, "disabled")}>${escapeHtml(user === undefined ? value : `${value} - used by ${user}`)}</option>`;
  });
  return `<label class="field">Environment<select data-field="tag" data-change="tag"><option value=""${flag(tag === undefined, "selected")} disabled>Choose</option>${choices.join("")}</select></label>`;
}

function connectionForm(env: Environment | null, customer: Customer | undefined): string {
  const e: Partial<Environment> = env ?? {};
  const platform = environmentPlatform(e);
  const isFusion = platform === "fusion";
  const field = (name: Exclude<keyof Environment, "commerceProcesses" | "restVersion" | "tag" | "type" | "mode">, label: string, placeholder = "", extra = ""): string =>
    `<label class="field">${label}<input data-field="${name}" value="${escapeHtml(e[name] ?? "")}" placeholder="${escapeHtml(placeholder)}"${extra}></label>`;
  const secret = (name: string, label: string): string =>
    `<label class="field">${label}<input data-field="${name}" type="password" autocomplete="off" placeholder="${env === null ? "" : "Leave empty to keep it"}"></label>`;
  const used = usedTags(customer?.environments ?? [], env?.name ?? null);
  const own = env === null ? undefined : tagOf(env);
  const tag = own !== undefined && !used.has(own) ? own : undefined;
  const choose = env !== null && tag === undefined ? note(`Choose which environment <strong>${escapeHtml(env.name)}</strong> is. Its name and folder stay the same.`) : "";
  return `${choose}<div class="fields">
${tagField(tag, used)}
${field("name", "Name", "Empty: the same as Environment", flag(env !== null, "readonly"))}
<label class="field">Type<output data-type-text>${tag === undefined ? "Follows from Environment" : typeOfTag(tag)}</output></label>
<label class="field">Platform<select data-field="platform" data-change="platform">${options([["standalone", "Standalone CPQ"], ["fusion", "Fusion CPQ"]], platform)}</select></label>
<label class="field">Mode<select data-field="mode" data-change="mode"${flag(env === null, "data-follows-type")}>${options(MODE_NAMES, isReadOnly(e) ? "read-only" : "read-write")}</select></label></div>
<p class="soft">Read-only: the extension changes nothing on the CPQ site. Files on this computer are not locked.</p>
${typeWarning(env, tag)}
<div class="fields">${field("url", "URL", isFusion ? "https://pod.fa.ocs.oraclecloud.com" : "https://yourcompany.bigmachines.com")}</div>
<div class="fields" data-platform-fields="standalone"${flag(isFusion, "hidden")}>${field("username", "User name")}
${secret("password", "Password")}</div>
<div data-platform-fields="fusion"${flag(!isFusion, "hidden")}>
<div class="fields">${field("oauthTokenUrl", "OAuth token URL", "https://idcs-....identity.oraclecloud.com:443/oauth2/v1/token")}</div>
<div class="fields">${field("oauthClientId", "OAuth client ID")}
${secret("oauthClientSecret", "OAuth client secret")}</div>
<div class="fields">${field("oauthScope", "OAuth scope", "urn:opc:resource:fusion:pod-dev1:cpq/")}</div></div>
<div class="bar"><button type="button" class="primary" data-action="saveEnvironment">Save connection</button><button type="button" data-action="cancelEdit">Cancel</button></div>`;
}

/** Loading the commerce processes is what proves the version. */
function restVersionText(input: EnvironmentsPageInput, env: Environment): string {
  const { selected } = input.view;
  const isLoaded = selected !== null && input.setupRecords[environmentKey(selected.customer, env.name)]?.processes !== undefined;
  const version = `v${restVersionOf(env)}`;
  if (input.isVersionConfirmed) return version;
  if (input.listError !== undefined) return `${version}, <span class="error">not confirmed</span>`;
  return isLoaded ? version : `${version}, not confirmed yet`;
}

function connectionSection(input: EnvironmentsPageInput, env: Environment, hasPassword: boolean): string {
  if (input.view.editingConnection) return part("Connection", connectionForm(env, input.customers.find((c) => c.name === input.view.selected?.customer)));
  const isFusion = environmentPlatform(env) === "fusion";
  const secret = isFusion ? "Client secret" : "Password";
  const locked = input.view.draft !== null;
  const text = (value: string | undefined): string => escapeHtml(value ?? "");
  const login: [string, string][] = isFusion
    ? [["OAuth token URL", text(env.oauthTokenUrl)], ["OAuth client ID", text(env.oauthClientId)], ["OAuth scope", text(env.oauthScope)]]
    : [["User name", text(env.username)]];
  const stored = hasPassword ? "Stored on this computer" : `<span class="error">No ${secret.toLowerCase()} stored. Select Edit, enter it and save to continue.</span>`;
  const body = facts([["Environment", tagOf(env) ?? `<span class="error">Not chosen. Select Edit and choose DEV, TEST or another one.</span>`], ["Name", text(env.name)], ["URL", text(env.url)], ["Type", env.type], ["Mode", isReadOnly(env) ? READ_ONLY : "Read and write"], ["Platform", isFusion ? "Fusion CPQ" : "Standalone CPQ"], ["REST version", restVersionText(input, env)], ...login, [secret, stored]]) + (locked ? `<p class="soft">To edit the connection, save or cancel the commerce processes first.</p>` : "");
  return part(
    "Connection",
    body,
    `<button type="button" data-action="createFolder">Create workspace folder</button><button type="button"${hasPassword ? "" : ' class="primary"'} data-action="editConnection"${flag(locked, "disabled")}>Edit</button>`,
  );
}

const missingTag = ' <span class="error">not found on this site</span>';

function processFields(row: CommerceProcessConfig, missing: boolean): string {
  const field = (name: string, label: string, value: string, extra = ""): string =>
    `<label class="field"><span>${label}</span><input data-proc="${name}" value="${escapeHtml(value)}"${extra}></label>`;
  return `<div class="fields group" data-process-row>
${field("processVarName", `Commerce process${missing ? missingTag : ""}`, row.processVarName, " readonly")}
${field("label", "Tag", row.label ?? "")}
${field("transactionVarName", "Main document", row.transactionVarName)}
${field("transactionLineVarName", "Sub-document", row.transactionLineVarName)}
<label class="choice"><input type="radio" data-proc="isDefault" name="default-process"${flag(row.isDefault === true, "checked")}> Default</label></div>`;
}

/** The processes as CPQ sent them, for `processTitle`. */
const cpqNamesOf = (loaded: SetupRecordMap[string]["processes"] | undefined): [string, string][] => (loaded ?? []).map((option) => [option.name, option.variableName]);

function savedProcessRow(row: CommerceProcessConfig, missing: boolean, cpqNames: [string, string][]): string {
  const code = (value: string): string => `<code>${escapeHtml(value)}</code>`;
  return `<tr data-saved-process><td>${escapeHtml(processTitle(row.processVarName, cpqNames, row.label))}${row.isDefault === true ? ' <span class="tag">Default</span>' : ""}${missing ? missingTag : ""}</td><td>${escapeHtml(row.label ?? "")}</td><td>${code(row.transactionVarName)}</td><td>${code(row.transactionLineVarName)}</td></tr>`;
}

function processChoices(input: EnvironmentsPageInput, key: string, rows: readonly CommerceProcessConfig[]): string {
  const loaded = input.setupRecords[key]?.processes;
  const names = new Map((loaded ?? []).map((option) => [option.variableName, processTitle(option.variableName, cpqNamesOf(loaded))]));
  for (const row of rows) if (!names.has(row.processVarName)) names.set(row.processVarName, processTitle(row.processVarName, [], row.label));
  if (names.size === 0) names.set(DEFAULT_COMMERCE_PROCESS.processVarName, DEFAULT_COMMERCE_PROCESS.processVarName);
  const applied = rows.length > 0 ? rows.map((row) => row.processVarName) : [DEFAULT_COMMERCE_PROCESS.processVarName];
  const ticked = new Set(input.view.ticked ?? applied);
  return [...names]
    .map(([name, title]) => `<label class="choice"><input type="checkbox" data-process-choice value="${escapeHtml(name)}"${flag(ticked.has(name), "checked")}> ${escapeHtml(title)}</label>`)
    .join("");
}

/** Saved processes are plain text; ticking, typing one by hand and the fields are there only while editing, so `readRows` always sees every row. */
function processSection(input: EnvironmentsPageInput, key: string): string {
  const { draft, notice } = input.view;
  const { listError, savedProcesses } = input;
  const loaded = input.setupRecords[key]?.processes;
  const isEditing = draft !== null || savedProcesses.length === 0;
  const isMissing = (row: CommerceProcessConfig): boolean => loaded !== undefined && !loaded.some((option) => option.variableName === row.processVarName);
  let status = "";
  if (listError !== undefined) {
    const manual = isEditing
      ? `<div class="add"><input id="manual-process" aria-label="Commerce process" placeholder="Commerce process variable name"><button type="button" data-action="addProcess">Add commerce process</button></div>`
      : "<p>To type one by hand, select Edit.</p>";
    status = note(`<p><strong>Could not load the commerce processes:</strong> ${escapeHtml(listError)}</p>${manual}`, "error");
  } else if (loaded === undefined) {
    status = `<p class="soft">The other commerce processes of this site are not loaded yet. Select <strong>Refresh list</strong>.</p>`;
  }
  const refresh = `<button type="button" data-action="refreshProcesses">Refresh list</button>`;
  if (!isEditing) {
    const rows = savedProcesses.map((row) => savedProcessRow(row, isMissing(row), cpqNamesOf(input.setupRecords[key]?.processes)));
    return part("Commerce processes", `${status}${table(["Process", "Tag", "Main document", "Sub-document"], rows)}`, `${refresh}<button type="button" data-action="editProcesses">Edit</button>`);
  }
  const rows = draft ?? [];
  const save = draft === null ? "" : `<div class="bar"><button type="button" class="primary" data-action="saveProcesses">Save processes</button><button type="button" data-action="cancelEdit">Cancel</button><span id="apply-first" class="soft" role="status" hidden>Select Apply first: the ticked processes have changed.</span></div>`;
  const body = `<p class="soft">Only the ticked processes are used. Their code and metadata never mix. After a download you are asked whether to delete the folders of the others.</p>
${status}<div class="choices" id="process-choices">${processChoices(input, key, rows)}</div>
<p><button type="button"${draft === null ? ' class="primary"' : ""} data-action="applyProcesses">Apply</button></p>
${notice === undefined ? "" : note(`<strong>Check the documents.</strong> ${escapeHtml(notice)}`, "warning")}
${rows.map((row) => processFields(row, isMissing(row))).join("")}
${save}`;
  return part("Commerce processes", body, refresh);
}

const NOT_IN_RUN = "Not in this run.";

const NO_IDS = "The IDs of the attributes are not saved yet. Run this step again to add them.";

/** `mark`: a tick only for "done". `isNext`: the step that runs now, or the next one to run. `extra`: one more sentence. */
function stepItem(action: AnySetupStep, mark: StepMark, isNext: boolean, run: StepRun | undefined, now: number, extra: string): string {
  const finished = mark === "done";
  const number = setupStepNumber(action);
  const title = escapeHtml(setupStepTitle(action));
  const lastRun = run === undefined ? "" : formatLastRunHint(run, now);
  // A step can have run while its files are missing here, for example in another workspace folder.
  const about = finished ? `${setupStepInput(action)} ${lastRun || "Done earlier"}`.trim() : `${mark === "notInRun" ? NOT_IN_RUN : setupStepPurpose(action)} ${lastRun}`.trim();
  const button = finished
    ? `<button type="button" data-action="${action}" aria-label="Run step ${number} again">Run again</button>`
    : `<button type="button" class="primary" data-action="${action}">Run step ${number}</button>`;
  return `<li class="${finished ? "done" : isNext ? "now" : ""}"><span class="dot" aria-hidden="true">${finished ? "✓" : number}</span><div><strong>${title}</strong><span class="soft">${escapeHtml(`${about} ${extra}`.trim())}</span></div>${button}</li>`;
}

/** An optional step can run at any time, so it is never the next one. */
function optionalStepItem(action: AnySetupStep, mark: StepMark, isNext: boolean, run: StepRun | undefined, now: number, extra: string): string {
  const number = setupStepNumber(action);
  const about = [mark === "notInRun" ? NOT_IN_RUN : setupStepPurpose(action), run === undefined ? "" : formatLastRunHint(run, now), extra].join(" ").trim();
  const button = `<button type="button" data-action="${action}"${run === undefined ? "" : ` aria-label="Run step ${number} again"`}>${run === undefined ? `Run step ${number}` : "Run again"}</button>`;
  return `<li class="${mark === "done" ? "done" : isNext ? "now" : ""}"><span class="dot" aria-hidden="true">${mark === "done" ? "✓" : number}</span><div><strong>${escapeHtml(setupStepTitle(action))} <span class="soft">(optional)</span></strong><span class="soft">${escapeHtml(about)}</span></div>${button}</li>`;
}

function stepSection(input: EnvironmentsPageInput, customer: string, environment: string): string {
  const now = Date.now();
  const place = environmentKey(customer, environment);
  const running = input.running?.place === place ? input.running : null;
  const isRunningAll = running?.run !== undefined;
  // During Run All Steps every step is listed, also those that come later.
  const steps = isRunningAll ? SETUP_STEP_ACTIONS.map((action) => ({ action, finished: input.visibleSteps.some((s) => s.action === action && s.finished) })) : input.visibleSteps;
  const runOf = (action: AnySetupStep): StepRun | undefined => input.stepRuns[stepRunKey(customer, environment, action)];
  const markOf = (action: AnySetupStep): StepMark =>
    stepMarkOf(action, {
      isFinished: isOptionalStep(action) ? runOf(action) !== undefined : steps.some((s) => s.action === action && s.finished),
      pending: input.pendingSteps?.[place] ?? [],
      running: running?.run?.steps ?? null,
    });
  const done = steps.filter(({ action }) => markOf(action) === "done").length;
  const next = isRunningAll ? running?.action : steps.find(({ action }) => markOf(action) === "open")?.action;
  const itemOf = (action: AnySetupStep): string => {
    if (!isOptionalStep(action) && !steps.some((s) => s.action === action)) return "";
    return (isOptionalStep(action) ? optionalStepItem : stepItem)(action, markOf(action), action === next, runOf(action), now, input.stepsWithoutIds?.includes(action) === true ? NO_IDS : "");
  };
  const groups = SETUP_GROUPS.map((group) => {
    const items = ALL_SETUP_ACTIONS.filter((action) => setupStepGroup(action) === group).map(itemOf).join("");
    return items === "" ? "" : `<p><strong>${group}</strong></p><ol class="steps">${items}</ol>`;
  });
  const more = steps.length < SETUP_STEP_ACTIONS.length ? `<p class="soft">The next step appears when this one has finished.</p>` : "";
  return part("Setup steps", `${groups.join("")}${more}`, `<span class="soft">${done} of ${SETUP_STEP_ACTIONS.length} done</span><button type="button" data-action="runAllSteps">Run All Steps</button>`);
}

function environmentSection(input: EnvironmentsPageInput, customer: string, env: Environment): string {
  const { editingConnection, draft } = input.view;
  const key = environmentKey(customer, env.name);
  const hasPassword = input.passwordsSet.has(key);
  const ready = hasPassword && !editingConnection;
  return `<div id="settings" data-customer="${escapeHtml(customer)}" data-environment="${escapeHtml(env.name)}">
${connectionSection(input, env, hasPassword)}
${ready ? processSection(input, key) : ""}
<div id="steps">${ready && draft === null && input.savedProcesses.length > 0 ? stepSection(input, customer, env.name) : ""}</div></div>`;
}

/** The list of steps alone, to replace the one on the page while Run All Steps runs; empty when no environment is shown. */
export function stepsHtml(input: EnvironmentsPageInput): string {
  const { selected } = input.view;
  return selected === null || input.savedProcesses.length === 0 ? "" : stepSection(input, selected.customer, selected.environment);
}

function addSection(customers: readonly Customer[], customer: string): string {
  // Each customer has its own tags in use; the script shows those of the chosen one.
  const entries = customers.map((c) => `<option value="${escapeHtml(c.name)}" data-used="${escapeHtml(JSON.stringify(Object.fromEntries(usedTags(c.environments, null))))}"${flag(c.name === customer, "selected")}>${escapeHtml(c.name)}</option>`);
  const choice = `<div class="fields"><label class="field">Customer<select data-field="customer" data-change="customer">${entries.join("")}</select></label></div>`;
  return `<div id="settings">${part("New environment", `${choice}${connectionForm(null, customers.find((c) => c.name === customer))}`)}</div>`;
}

function customerSection(input: EnvironmentsPageInput): string {
  const isFirst = input.customers.length === 0;
  const lock = lockOf(input.view);
  return part(
    "Add customer",
    `${isFirst ? "<p>Add your first customer, then its CPQ environments.</p>" : ""}<div class="add"><input id="new-customer" aria-label="Customer name" placeholder="Customer name"${lock}><button type="button"${isFirst ? ' class="primary"' : ""} data-action="addCustomer"${lock}>Add customer</button></div>${lock === "" ? "" : `<p class="soft">Save or cancel your changes first.</p>`}`,
  );
}

/** The picker lists environments, so a customer without one is only here. */
function emptyCustomersSection(input: EnvironmentsPageInput): string {
  const lock = lockOf(input.view);
  const rows = input.customers
    .filter((customer) => customer.environments.length === 0)
    .map(({ name }) => `<tr><td>${escapeHtml(name)}</td><td><button type="button" class="danger" data-action="deleteCustomer" data-customer="${escapeHtml(name)}" aria-label="Delete customer ${escapeHtml(name)}"${lock}>Delete customer</button></td></tr>`);
  return rows.length === 0 ? "" : part("Customers without environments", table(["Customer", ""], rows));
}

function guideNote(): string {
  return `<div data-guide>${note(`<strong>${escapeHtml(EXPLORER_GUIDE)}</strong> <button type="button" data-action="openExplorer">${OPEN_EXPLORER}</button> <button type="button" data-action="closeGuide">Close</button>`)}</div>`;
}

function authorSection(name: string): string {
  const field = `<div class="add"><input id="author-name" aria-label="Author name" placeholder="Your name" value="${escapeHtml(name)}"><button type="button" data-action="saveAuthor">Save author</button></div>`;
  const saved = `<p>${escapeHtml(name)}</p><details><summary>Change</summary>${field}</details>`;
  return part(
    "Author name",
    `<p class="soft">Copied into the header comment of generated BML scripts and printed on Data Tables reports (saved in user setting <code>argano.bml.authorName</code>).</p>${name === "" ? field : saved}`,
  );
}

function removeSection(hasEnvironment: boolean): string {
  const environment = hasEnvironment ? `<button type="button" class="danger" data-action="deleteEnvironment">Delete environment</button>` : "";
  return part("Remove", `<p class="soft">Deletes the saved settings, the password and the downloaded files. You are asked first, and can keep the files. Nothing changes on the CPQ server.</p>`, `${environment}<button type="button" class="danger" data-action="deleteCustomer">Delete customer</button>`);
}

const SCRIPT = `
const vscode = acquireVsCodeApi();
const block = document.getElementById('settings');
const value = (field) => { const el = block && block.querySelector('[data-field="' + field + '"]'); return el ? el.value : ''; };
const textOf = (id) => { const el = document.getElementById(id); return el ? el.value.trim() : ''; };
const selectedProcesses = () => Array.from(document.querySelectorAll('[data-process-choice]')).filter((c) => c.checked).map((c) => c.value);
function readRows() {
  return Array.from(document.querySelectorAll('[data-process-row]')).map((row) => {
    const field = (name) => row.querySelector('[data-proc="' + name + '"]');
    return {
      processVarName: field('processVarName').value.trim(),
      label: field('label').value.trim(),
      transactionVarName: field('transactionVarName').value.trim(),
      transactionLineVarName: field('transactionLineVarName').value.trim(),
      isDefault: field('isDefault').checked,
    };
  });
}
function showType(type) {
  block.querySelector('[data-type-text]').textContent = type || 'Follows from Environment';
  for (const warning of block.querySelectorAll('[data-type-warning]')) warning.hidden = warning.dataset.typeWarning !== type;
  // Only for a new environment, and only until the user chooses a mode.
  const mode = block.querySelector('[data-follows-type]');
  if (mode && type) mode.value = ${JSON.stringify({ prod: startMode("prod"), "non-prod": startMode("non-prod") })}[type];
}
function showUsedTags(used) {
  const select = block.querySelector('[data-field="tag"]');
  for (const option of select.options) {
    if (option.value === '') continue;
    option.disabled = used[option.value] !== undefined;
    option.textContent = option.disabled ? option.value + ' - used by ' + used[option.value] : option.value;
  }
  if (select.selectedOptions[0].disabled) select.value = '';
  showType(select.selectedOptions[0].dataset.type);
}
function readConnection() {
  const fusion = value('platform') === 'fusion';
  return {
    name: value('name').trim(),
    tag: value('tag'),
    mode: value('mode'),
    platform: fusion ? 'fusion' : undefined,
    url: value('url').trim(),
    username: fusion ? '' : value('username').trim(),
    ...(fusion ? { oauthTokenUrl: value('oauthTokenUrl').trim(), oauthClientId: value('oauthClientId').trim(), oauthScope: value('oauthScope').trim() } : {}),
  };
}
function showSelection() {
  if (!document.getElementById('process-choices') || !document.getElementById('running').hidden) return;
  const names = selectedProcesses();
  document.querySelector('[data-action="applyProcesses"]').disabled = names.length === 0;
  const save = document.querySelector('[data-action="saveProcesses"]');
  if (!save) return;
  const rows = readRows().map((row) => row.processVarName);
  save.disabled = rows.length !== names.length || rows.some((name) => !names.includes(name));
  document.getElementById('apply-first').hidden = !save.disabled;
}
showSelection();
const elapsed = ${elapsedText.toString()};
const clock = ${clockText.toString()};
const numbers = ${JSON.stringify(Object.fromEntries(ALL_SETUP_ACTIONS.map((action) => [action, setupStepNumber(action)])))};
const note = document.getElementById('running');
const free = ['cancelEdit', 'saveAuthor', 'openExplorer', 'closeGuide'];
let ticking;
let shown = null;
function showRunning(running) {
  shown = running;
  clearInterval(ticking);
  note.hidden = !running;
  document.querySelectorAll('[data-locked]').forEach((b) => { b.disabled = false; b.textContent = b.dataset.locked; delete b.dataset.locked; });
  if (!running) return showSelection();
  for (const b of document.querySelectorAll('button[data-action]')) if (!b.disabled && !free.includes(b.dataset.action)) { b.disabled = true; b.dataset.locked = b.textContent; }
  const times = { startedAt: running.startedAt, number: running.run && running.action ? numbers[running.action] : undefined, totalSince: running.run ? running.run.startedAt : undefined };
  note.querySelector('strong').textContent = running.title;
  const button = block && note.dataset.place === running.place ? block.querySelector('[data-action="' + running.action + '"]') : null;
  const tick = () => {
    const now = Date.now();
    note.querySelector('[data-time]').textContent = clock(times, now, elapsed);
    if (button) button.textContent = 'Running… ' + elapsed(now - running.startedAt);
  };
  tick();
  ticking = setInterval(tick, 250);
}
showRunning(JSON.parse(note.dataset.running));
window.addEventListener('message', (e) => {
  if (e.data.type === 'running') showRunning(e.data.running);
  if (e.data.type === 'steps' && e.data.html && document.getElementById('steps')) {
    document.getElementById('steps').innerHTML = e.data.html;
    showRunning(shown);
  }
  if (e.data.type === 'busy') document.body.inert = e.data.busy;
});
document.addEventListener('change', (e) => {
  const target = e.target;
  if (target.dataset.processChoice !== undefined) {
    if (selectedProcesses().length === 0) target.checked = true;
    showSelection();
    vscode.postMessage({ type: 'tickProcesses', selected: selectedProcesses() });
  } else if (target.dataset.change === 'selectEnvironment') {
    const option = target.selectedOptions[0];
    vscode.postMessage({ type: 'selectEnvironment', customer: option.dataset.customer, name: option.dataset.environment });
  } else if (target.dataset.change === 'customer') {
    showUsedTags(JSON.parse(target.selectedOptions[0].dataset.used));
  } else if (target.dataset.change === 'tag') {
    showType(target.selectedOptions[0].dataset.type);
  } else if (target.dataset.change === 'mode') {
    target.removeAttribute('data-follows-type');
  } else if (target.dataset.change === 'platform') {
    for (const part of block.querySelectorAll('[data-platform-fields]')) part.hidden = part.dataset.platformFields !== target.value;
  }
});
document.addEventListener('click', (e) => {
  const action = e.target.dataset && e.target.dataset.action;
  if (!action) return;
  if (action === 'closeGuide') document.querySelector('[data-guide]').hidden = true;
  const message = { type: action, customer: e.target.dataset.customer ? e.target.dataset.customer : block ? (block.dataset.customer || value('customer')) : '', name: block ? block.dataset.environment : undefined };
  if (action === 'saveAuthor') message.name = textOf('author-name');
  else if (action === 'addCustomer') message.name = textOf('new-customer');
  else if (action === 'saveEnvironment') {
    message.environment = readConnection();
    message.password = value('platform') === 'fusion' ? value('oauthClientSecret') : value('password');
  } else if (action === 'applyProcesses') {
    message.selected = selectedProcesses();
    message.processes = readRows();
  } else if (action === 'addProcess') {
    message.selected = [textOf('manual-process')];
    message.processes = readRows();
  } else if (action === 'saveProcesses' || action === 'refreshProcesses') message.processes = readRows();
  vscode.postMessage(message);
});
`;

function bandOf(input: EnvironmentsPageInput, env: Environment | undefined): Band {
  const { selected, addingTo } = input.view;
  const controls = picker(input);
  if (addingTo !== null) return { title: "New environment", note: "Save the connection, then pick its commerce processes.", controls };
  if (selected === null || env === undefined) return { title: "Customer environments", note: "The CPQ sites you work with.", controls };
  const place = placeFor(selected.customer, env);
  const locked = lockOf(input.view) === "" ? "" : ". Save or cancel your changes to switch environment.";
  return { title: `${selected.customer} / ${environmentTitle(env)}`, place, note: `${withMode(PLACE_KIND[env.type], env)}${locked}`, controls };
}

export function environmentsHtml(input: EnvironmentsPageInput): string {
  const { selected, addingTo } = input.view;
  const env = input.customers.find((c) => c.name === selected?.customer)?.environments.find((e) => e.name === selected?.environment);
  let settings = "";
  if (addingTo !== null) settings = addSection(input.customers, addingTo);
  else if (selected !== null && env !== undefined) settings = environmentSection(input, selected.customer, env);
  // The time is not read aloud, because it changes every second.
  const running = `<div id="running" class="note" role="status" data-running="${escapeHtml(JSON.stringify(input.running ?? null))}" data-place="${selected === null ? "" : escapeHtml(environmentKey(selected.customer, selected.environment))}" hidden><strong></strong> is running. <span aria-hidden="true" data-time></span></div>`;
  const body = `${input.isGuideShown === true ? guideNote() : ""}${running}${settings}
${customerSection(input)}
${emptyCustomersSection(input)}
${authorSection(input.authorName ?? "")}
${settings === "" ? "" : removeSection(addingTo === null)}
<p class="soft">URLs, user names and commerce processes are saved in your user settings (<code>argano.bml.customers</code>). Passwords are kept in the operating system's secure storage and are never written to settings or files.</p>`;
  return page({ help: HELP.environments, title: "Customer environments", band: bandOf(input, env), body, script: SCRIPT, nonce: input.nonce, cspSource: input.cspSource, inert: input.busy });
}
