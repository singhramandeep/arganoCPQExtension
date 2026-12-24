// The "Manage Environments" page: pick an environment, then its connection, commerce processes and setup steps.
// The panel owns the state and renders the page again after a message; the script reads fields, posts messages and handles small display changes.

import { DEFAULT_COMMERCE_PROCESS, environmentKey, environmentPlatform } from "../../shared/environments.ts";
import type { CommerceProcessConfig, Customer, Environment } from "../../shared/environments.ts";
import { lastUpdatedAt, setupStepTitle } from "../../shared/environment-setup.ts";
import type { SetupRecordMap, SetupStepAction } from "../../shared/environment-setup.ts";
import { formatLastRunHint, formatRelativeAgo, stepRunKey } from "../../shared/step-run.ts";
import type { StepRunMap } from "../../shared/step-run.ts";
import { escapeHtml, page } from "./html.ts";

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
  visibleSteps: readonly SetupStepAction[];
  /** Why the process list could not be loaded; then a process can also be typed by hand. */
  listError?: string;
  /** A request is running, so the page takes no input. */
  busy?: boolean;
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

function environmentPicker(input: EnvironmentsPageInput): string {
  const { selected, addingTo, editingConnection, draft } = input.view;
  const now = Date.now();
  // Leaving would drop what is being edited, so that is settled first with Save or Cancel.
  const locked = addingTo !== null || editingConnection || draft !== null;
  const lock = locked ? ' disabled title="Save or cancel your changes first"' : "";
  const shown = addingTo === null ? selected : null;
  const groups = input.customers.map((customer) => {
    const entries = customer.environments.map((env) => {
      const updated = lastUpdatedAt(customer.name, env.name, input.stepRuns, input.setupRecords);
      const when = updated === undefined ? "not updated yet" : `updated ${formatRelativeAgo(updated, now)}`;
      const isShown = shown?.customer === customer.name && shown.environment === env.name;
      return `<option data-customer="${escapeHtml(customer.name)}" data-environment="${escapeHtml(env.name)}"${flag(isShown, "selected")}>${escapeHtml(`${customer.name} / ${env.name} · ${env.type} · ${when}`)}</option>`;
    });
    return `<optgroup label="${escapeHtml(customer.name)}">${entries.join("")}</optgroup>`;
  });
  const hasEnvironments = input.customers.some((c) => c.environments.length > 0);
  const placeholder = shown === null ? `<option selected disabled>${hasEnvironments ? "Select an environment" : "No environments yet"}</option>` : "";
  const noCustomers = input.customers.length === 0;
  return `<label for="environment">Environment</label>
<div class="row"><select id="environment" data-change="selectEnvironment"${lock}>${placeholder}${groups.join("")}</select>
<button type="button" class="secondary" data-action="startAdd"${noCustomers ? " disabled" : lock}>+ Add environment</button></div>
<details${flag(noCustomers, "open")}><summary>Add customer</summary>
<div class="row"><input id="new-customer" placeholder="Customer name"${lock}><button type="button" data-action="addCustomer"${lock}>Add customer</button></div></details>`;
}

function connectionFields(env: Environment | null, editing: boolean): string {
  const e: Partial<Environment> = env ?? {};
  const platform = environmentPlatform(e);
  const isFusion = platform === "fusion";
  const off = flag(!editing, "disabled");
  const secretHint = env !== null && editing ? "leave empty to keep" : "";
  const field = (name: Exclude<keyof Environment, "commerceProcesses">, label: string, placeholder = "", extra = ""): string =>
    `<div><label>${label}</label><input data-field="${name}" value="${escapeHtml(e[name] ?? "")}" placeholder="${escapeHtml(placeholder)}"${off}${extra}></div>`;
  const secret = (name: string, label: string): string =>
    `<div><label>${label}</label><input data-field="${name}" type="password" autocomplete="off" placeholder="${secretHint}"${off}></div>`;
  return `<div class="row">
${field("name", "Name", "DEV, TEST1, PROD", flag(env !== null, "readonly"))}
<div><label>Type</label><select data-field="type"${off}>${options([["non-prod", "non-prod"], ["prod", "prod"]], e.type ?? "non-prod")}</select></div>
<div><label>Platform</label><select data-field="platform" data-change="platform"${off}>${options([["standalone", "Standalone CPQ"], ["fusion", "Fusion CPQ"]], platform)}</select></div></div>
${field("url", "URL", isFusion ? "https://pod.fa.ocs.oraclecloud.com" : "https://yourcompany.bigmachines.com")}
<div class="row" data-platform-fields="standalone"${flag(isFusion, 'style="display:none"')}>${field("username", "User name")}
${secret("password", "Password")}</div>
<div data-platform-fields="fusion"${flag(!isFusion, 'style="display:none"')}>
${field("oauthTokenUrl", "OAuth Token URL", "https://idcs-....identity.oraclecloud.com:443/oauth2/v1/token")}
<div class="row">${field("oauthClientId", "OAuth Client ID")}
${secret("oauthClientSecret", "OAuth Client Secret")}</div>
${field("oauthScope", "OAuth Scope", "urn:opc:resource:fusion:pod-dev1:cpq/")}</div>`;
}

function passwordNote(env: Environment, hasPassword: boolean): string {
  const secret = environmentPlatform(env) === "fusion" ? "Client secret" : "Password";
  return hasPassword
    ? `<span class="hint">${secret} stored</span>`
    : `<span class="error">No ${secret.toLowerCase()} stored. Enter it in the connection and save to continue.</span>`;
}

function processRow(row: CommerceProcessConfig, editing: boolean, missing: boolean): string {
  const off = flag(!editing, "disabled");
  const field = (name: string, label: string, value: string, extra: string): string =>
    `<div><label>${label}</label><input data-proc="${name}" value="${escapeHtml(value)}"${extra}></div>`;
  return `<div class="row" data-process-row>
${field("processVarName", missing ? 'Commerce process <span class="error">not found on this site</span>' : "Commerce process", row.processVarName, " readonly")}
${field("label", "Tag / Name", row.label ?? "", off)}
${field("transactionVarName", "Main document", row.transactionVarName, off)}
${field("transactionLineVarName", "Sub-document", row.transactionLineVarName, off)}
<div style="flex:0 0 auto"><label>Default${!editing && row.isDefault === true ? " ✓" : ""}</label><input type="radio" data-proc="isDefault" name="default-process"${flag(row.isDefault === true, "checked")}${off}></div></div>`;
}

function processChoices(input: EnvironmentsPageInput, key: string, rows: readonly CommerceProcessConfig[]): string {
  const loaded = input.setupRecords[key]?.processes;
  const names = new Map((loaded ?? []).map((option) => [option.variableName, option.name]));
  for (const row of rows) if (!names.has(row.processVarName)) names.set(row.processVarName, row.label ?? "");
  if (names.size === 0) names.set(DEFAULT_COMMERCE_PROCESS.processVarName, "");
  const applied = rows.length > 0 ? rows.map((row) => row.processVarName) : [DEFAULT_COMMERCE_PROCESS.processVarName];
  const ticked = new Set(input.view.ticked ?? applied);
  return [...names]
    .map(([name, label]) => {
      const tag = label === "" || label === name ? "" : ` <span class="hint">${escapeHtml(label)}</span>`;
      return `<label class="choice"><input type="checkbox" data-process-choice value="${escapeHtml(name)}"${flag(ticked.has(name), "checked")}> ${escapeHtml(name)}${tag}</label>`;
    })
    .join("");
}

function processSection(input: EnvironmentsPageInput, key: string): string {
  const { draft, notice } = input.view;
  const { listError } = input;
  const loaded = input.setupRecords[key]?.processes;
  const rows = draft ?? input.savedProcesses;
  let status = "";
  if (listError !== undefined) {
    status = `<p class="error">Could not load the commerce processes: ${escapeHtml(listError)}</p>
<div class="row"><input id="manual-process" placeholder="Commerce process variable name"><button type="button" class="secondary" data-action="addProcess">+ Add commerce process</button></div>`;
  } else if (loaded === undefined) {
    status = `<p class="hint">The other commerce processes of this site are not loaded yet. Click <strong>Refresh list</strong>.</p>`;
  }
  let buttons = "";
  if (draft !== null) buttons = `<button type="button" data-action="saveProcesses">Save</button><button type="button" class="secondary" data-action="cancelEdit">Cancel</button>`;
  else if (rows.length > 0) buttons = `<button type="button" class="secondary" data-action="editProcesses">Edit</button>`;
  const isMissing = (row: CommerceProcessConfig): boolean => loaded !== undefined && !loaded.some((option) => option.variableName === row.processVarName);
  return `<h2>Commerce processes</h2>
<div class="row"><details class="multi" id="process-choices"><summary></summary>${processChoices(input, key, rows)}</details>
<button type="button" data-action="applyProcesses">Apply</button><button type="button" class="secondary" data-action="refreshProcesses">Refresh list</button></div>
<p class="hint">Only the ticked processes are used. Their code and metadata never mix. After a download you are asked whether to delete the folders of the others.</p>
${status}${notice === undefined ? "" : `<p class="error">${escapeHtml(notice)}</p>`}
${rows.map((row) => processRow(row, draft !== null, isMissing(row))).join("")}
${buttons}`;
}

function stepSection(input: EnvironmentsPageInput, customer: string, environment: string): string {
  const now = Date.now();
  const steps = input.visibleSteps.map((action) => {
    const hint = formatLastRunHint(input.stepRuns[stepRunKey(customer, environment, action)], now);
    return `<span class="step"><button type="button" data-action="${action}">${escapeHtml(setupStepTitle(action))}</button><span class="step-run">${escapeHtml(hint)}</span></span>`;
  });
  return `<h2>Setup steps</h2><p class="hint">The next step appears when the one before it has finished.</p><div>${steps.join("")}</div>`;
}

function environmentSection(input: EnvironmentsPageInput, customer: string, env: Environment): string {
  const { editingConnection, draft } = input.view;
  const key = environmentKey(customer, env.name);
  const hasPassword = input.passwordsSet.has(key);
  const badge = env.type === "prod" ? `<span class="badge prod">PROD</span>` : `<span class="badge">non-prod</span>`;
  const connectionButtons = editingConnection
    ? `<button type="button" data-action="saveEnvironment">Save</button><button type="button" class="secondary" data-action="cancelEdit">Cancel</button>`
    : `<button type="button" class="secondary" data-action="editConnection"${draft === null ? "" : ' disabled title="Save or cancel the commerce processes first"'}>Edit connection</button>`;
  const ready = hasPassword && !editingConnection;
  return `<div class="env ${env.type}" data-customer="${escapeHtml(customer)}" data-environment="${escapeHtml(env.name)}">
<strong>${escapeHtml(`${customer} / ${env.name}`)}</strong> ${badge}
<h2>Connection</h2>
${connectionFields(env, editingConnection)}
${passwordNote(env, hasPassword)}
<div>${connectionButtons}</div>
${ready ? processSection(input, key) : ""}
${ready && draft === null && input.savedProcesses.length > 0 ? stepSection(input, customer, env.name) : ""}
<div style="margin-top:16px">
<button type="button" class="secondary" data-action="createFolder">Create workspace folder</button>
<button type="button" class="danger" data-action="deleteEnvironment">Delete environment</button>
<button type="button" class="danger" data-action="deleteCustomer">Delete customer</button></div></div>`;
}

function addSection(customers: readonly Customer[], customer: string): string {
  return `<div class="env non-prod">
<strong>New environment</strong>
<label>Customer</label><select data-field="customer">${options(customers.map((c) => [c.name, c.name] as const), customer)}</select>
${connectionFields(null, true)}
<div><button type="button" data-action="saveEnvironment">Save</button><button type="button" class="secondary" data-action="cancelEdit">Cancel</button>
<button type="button" class="danger" data-action="deleteCustomer">Delete customer</button></div></div>`;
}

const SCRIPT = `
const vscode = acquireVsCodeApi();
const block = document.querySelector('.env');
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
function readConnection() {
  const fusion = value('platform') === 'fusion';
  return {
    name: value('name').trim(),
    type: value('type'),
    platform: fusion ? 'fusion' : undefined,
    url: value('url').trim(),
    username: fusion ? '' : value('username').trim(),
    ...(fusion ? { oauthTokenUrl: value('oauthTokenUrl').trim(), oauthClientId: value('oauthClientId').trim(), oauthScope: value('oauthScope').trim() } : {}),
  };
}
function showSelection() {
  const summary = document.querySelector('#process-choices > summary');
  if (!summary) return;
  const names = selectedProcesses();
  summary.textContent = names.length === 0 ? 'Select at least one commerce process' : names.join(', ');
  document.querySelector('[data-action="applyProcesses"]').disabled = names.length === 0;
  const save = document.querySelector('[data-action="saveProcesses"]');
  if (!save) return;
  const rows = readRows().map((row) => row.processVarName);
  save.disabled = rows.length !== names.length || rows.some((name) => !names.includes(name));
  save.title = save.disabled ? 'Select Apply first: the ticked processes have changed' : '';
}
showSelection();
window.addEventListener('message', (e) => {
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
  } else if (target.dataset.change === 'platform') {
    for (const part of block.querySelectorAll('[data-platform-fields]')) part.style.display = part.dataset.platformFields === target.value ? '' : 'none';
  }
});
document.addEventListener('click', (e) => {
  const action = e.target.dataset && e.target.dataset.action;
  if (!action) return;
  const message = { type: action, customer: block ? (block.dataset.customer || value('customer')) : '', name: block ? block.dataset.environment : undefined };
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

export function environmentsHtml(input: EnvironmentsPageInput): string {
  const { selected, addingTo } = input.view;
  const env = input.customers.find((c) => c.name === selected?.customer)?.environments.find((e) => e.name === selected?.environment);
  let settings = "";
  if (addingTo !== null) settings = addSection(input.customers, addingTo);
  else if (selected !== null && env !== undefined) settings = environmentSection(input, selected.customer, env);
  const body = `<h1>Customer environments</h1>
<p class="hint">URLs, user names and commerce processes are saved in your user settings (argano.bml.customers). Passwords are kept in the operating system's secure storage and are never written to settings or files.</p>
${environmentPicker(input)}
${settings}
<div class="card"><h2>Author name</h2>
<p class="hint">Copied into the header comment of generated BML scripts and printed on Data Tables reports (saved in user setting <code>argano.bml.authorName</code>).</p>
<div class="row"><input id="author-name" placeholder="Your name" value="${escapeHtml(input.authorName ?? "")}"><button type="button" data-action="saveAuthor">Save author</button></div></div>`;
  return page({ title: "Customer environments", body, script: SCRIPT, nonce: input.nonce, cspSource: input.cspSource, inert: input.busy });
}
