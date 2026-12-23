// The "Manage Environments" page. Messages posted back: saveEnvironment, deleteEnvironment, addCustomer, deleteCustomer, createFolder, downloadEnvironment, fetchSystemAttributes, fetchAttributes.

import { commerceProcessesOf, DEFAULT_COMMERCE_PROCESS, environmentKey, environmentPlatform } from "../../shared/environments.ts";
import type { CommerceProcessConfig, CpqPlatform, Customer, Environment } from "../../shared/environments.ts";
import { environmentStepState } from "../../shared/onboarding-release.ts";
import type { EnvironmentSetupProgress, SetupStepAction } from "../../shared/onboarding-release.ts";
import { formatLastRunHint, stepRunKey } from "../../shared/step-run.ts";
import type { StepRunMap } from "../../shared/step-run.ts";
import { escapeHtml, page } from "./html.ts";

export interface EnvironmentsPageInput {
  customers: readonly Customer[];
  /** Keys (`customer/environment`) that have a password in secret storage. */
  passwordsSet: ReadonlySet<string>;
  /** Optional per-environment setup progress (`customer/environment`) for progressive Step 1–7 unlocking. */
  envProgress?: ReadonlyMap<string, EnvironmentSetupProgress>;
  /** Last successful runs for Step 1–7, keyed by `customer/environment/step`. */
  stepRuns?: StepRunMap;
  authorName?: string;
  nonce: string;
  cspSource: string;
}

function typeOptions(selected: string): string {
  return ["non-prod", "prod"].map((t) => `<option value="${t}"${t === selected ? " selected" : ""}>${t}</option>`).join("");
}

function processRow(proc: CommerceProcessConfig, groupName: string, checked: boolean): string {
  const label = proc.label ?? (proc.processVarName === "oraclecpqo" ? "Default" : "New One");
  return `<div class="row" data-process-row>
<div><label>Tag / Name</label><input data-proc="label" value="${escapeHtml(label)}" placeholder="Default, Division B"></div>
<div><label>Commerce process</label><input data-proc="processVarName" value="${escapeHtml(proc.processVarName)}" placeholder="oraclecpqo"></div>
<div><label>Transaction</label><input data-proc="transactionVarName" value="${escapeHtml(proc.transactionVarName)}" placeholder="transaction"></div>
<div><label>Transaction line</label><input data-proc="transactionLineVarName" value="${escapeHtml(proc.transactionLineVarName)}" placeholder="transactionLine"></div>
<div style="flex:0 0 auto"><label>Default</label><input type="radio" data-proc="isDefault" name="${escapeHtml(groupName)}"${checked ? " checked" : ""}></div>
<div style="flex:0 0 auto"><label>&nbsp;</label><button type="button" class="secondary" data-action="removeProcess">Remove</button></div></div>`;
}

function platformOptions(selected: CpqPlatform): string {
  return (
    `<option value="standalone"${selected === "standalone" ? " selected" : ""}>Standalone CPQ</option>` +
    `<option value="fusion"${selected === "fusion" ? " selected" : ""}>Fusion CPQ</option>`
  );
}

function environmentFields(customerName: string, env: Environment | null, hasPassword: boolean): string {
  const e = env ?? { name: "", type: "non-prod" as const, platform: "standalone" as const, url: "", username: "", oauthTokenUrl: "", oauthClientId: "", oauthScope: "" };
  const platform = environmentPlatform(e);
  const isFusion = platform === "fusion";
  const processes = env === null ? [DEFAULT_COMMERCE_PROCESS] : commerceProcessesOf(env);
  const groupName = `defproc-${customerName}-${env?.name ?? "new"}`;
  const hasExplicitDefault = processes.some((p) => p.isDefault);
  const secretLabel = isFusion ? "Client secret" : "Password";
  const passwordNote = env === null ? "" : `<span class="hint">${hasPassword ? `${secretLabel} stored` : `No ${secretLabel.toLowerCase()} stored`}</span>`;
  return `<div class="row">
<div><label>Name</label><input data-field="name" value="${escapeHtml(e.name)}" placeholder="DEV, TEST1, PROD"${env === null ? "" : " readonly"}></div>
<div><label>Type</label><select data-field="type">${typeOptions(e.type)}</select></div>
<div><label>Platform</label><select data-field="platform">${platformOptions(platform)}</select></div></div>
<label>URL</label><input data-field="url" value="${escapeHtml(e.url)}" placeholder="${isFusion ? "https://pod.fa.ocs.oraclecloud.com" : "https://yourcompany.bigmachines.com"}">
<div class="row" data-platform-fields="standalone"${isFusion ? ' style="display:none"' : ""}><div><label>User name</label><input data-field="username" value="${escapeHtml(e.username)}"></div>
<div><label>Password</label><input data-field="password" type="password" autocomplete="off" placeholder="${env === null ? "" : "leave empty to keep"}"></div></div>
<div data-platform-fields="fusion"${isFusion ? "" : ' style="display:none"'}>
<label>OAuth Token URL</label><input data-field="oauthTokenUrl" value="${escapeHtml(e.oauthTokenUrl ?? "")}" placeholder="https://idcs-....identity.oraclecloud.com:443/oauth2/v1/token">
<div class="row"><div><label>OAuth Client ID</label><input data-field="oauthClientId" value="${escapeHtml(e.oauthClientId ?? "")}"></div>
<div><label>OAuth Client Secret</label><input data-field="oauthClientSecret" type="password" autocomplete="off" placeholder="${env === null ? "" : "leave empty to keep"}"></div></div>
<label>OAuth Scope</label><input data-field="oauthScope" value="${escapeHtml(e.oauthScope ?? "")}" placeholder="urn:opc:resource:fusion:pod-dev1:cpq/">
</div>
${passwordNote}
<div data-processes data-radio-group="${escapeHtml(groupName)}">${processes.map((p, idx) => processRow(p, groupName, hasExplicitDefault ? Boolean(p.isDefault) : idx === 0)).join("")}</div>
<button type="button" class="secondary" data-action="addProcess">+ Add commerce process</button>`;
}

function stepButton(
  action: SetupStepAction,
  label: string,
  gate: { enabled: boolean; reason?: string },
  lastRunHint: string,
  primary = false,
): string {
  const cls = primary ? "" : ` class="secondary"`;
  const disabled = gate.enabled ? "" : ` disabled title="${escapeHtml(gate.reason ?? "")}"`;
  return `<span class="step"><button type="button"${cls} data-action="${action}"${disabled}>${escapeHtml(label)}</button><span class="step-run">${escapeHtml(lastRunHint)}</span></span>`;
}

function environmentBlock(
  customer: Customer,
  env: Environment,
  hasPassword: boolean,
  progress: EnvironmentSetupProgress | undefined,
  stepRuns: StepRunMap,
  now: number,
): string {
  const badge = env.type === "prod" ? `<span class="badge prod">PROD</span>` : `<span class="badge">non-prod</span>`;
  const gates = environmentStepState(progress ?? { hasDownload: true, hasSystemAttributes: true, hasAttributes: true });
  const hint = (step: SetupStepAction) => formatLastRunHint(stepRuns[stepRunKey(customer.name, env.name, step)], now);
  return `<div class="env ${env.type}" data-customer="${escapeHtml(customer.name)}">
<strong>${escapeHtml(env.name)}</strong> ${badge}
${environmentFields(customer.name, env, hasPassword)}
<div style="margin-top:8px">
${stepButton("saveEnvironment", "Step 1: Save", gates.saveEnvironment, hint("saveEnvironment"), true)}
${stepButton("downloadEnvironment", "Step 2: Download code", gates.downloadEnvironment, hint("downloadEnvironment"))}
${stepButton("fetchSystemAttributes", "Step 3: Fetch system attributes", gates.fetchSystemAttributes, hint("fetchSystemAttributes"))}
${stepButton("fetchAttributes", "Step 4: Fetch attributes", gates.fetchAttributes, hint("fetchAttributes"))}
${stepButton("fetchAttributeDetails", "Step 5: Fetch attribute details", gates.fetchAttributeDetails, hint("fetchAttributeDetails"))}
${stepButton("fetchDataTables", "Step 6: Fetch data tables", gates.fetchDataTables, hint("fetchDataTables"))}
${stepButton("analyzeCode", "Step 7: Analyze code", gates.analyzeCode, hint("analyzeCode"))}
</div>
<div style="margin-top:6px">
<button type="button" class="secondary" data-action="createFolder">Create workspace folder</button>
<button type="button" class="danger" data-action="deleteEnvironment">Delete</button></div></div>`;
}

function customerBlock(
  customer: Customer,
  passwordsSet: ReadonlySet<string>,
  envProgress: ReadonlyMap<string, EnvironmentSetupProgress> | undefined,
  stepRuns: StepRunMap,
  now: number,
): string {
  const envs = customer.environments
    .map((e) => {
      const key = environmentKey(customer.name, e.name);
      return environmentBlock(customer, e, passwordsSet.has(key), envProgress?.get(key), stepRuns, now);
    })
    .join("");
  return `<section><h2>${escapeHtml(customer.name)}</h2>${envs}
<details><summary>Add environment</summary><div class="env non-prod" data-customer="${escapeHtml(customer.name)}">
${environmentFields(customer.name, null, false)}<div style="margin-top:8px"><button type="button" data-action="saveEnvironment">Add environment</button></div></div></details>
<button type="button" class="danger" data-action="deleteCustomer" data-customer="${escapeHtml(customer.name)}">Delete customer</button></section>`;
}

const SCRIPT = `
const vscode = acquireVsCodeApi();
function readProcesses(block) {
  const rows = block ? Array.from(block.querySelectorAll('[data-process-row]')) : [];
  return rows.map((row) => ({
    label: (row.querySelector('[data-proc="label"]')?.value || '').trim() || undefined,
    processVarName: (row.querySelector('[data-proc="processVarName"]')?.value || '').trim(),
    transactionVarName: (row.querySelector('[data-proc="transactionVarName"]')?.value || '').trim(),
    transactionLineVarName: (row.querySelector('[data-proc="transactionLineVarName"]')?.value || '').trim(),
    isDefault: Boolean(row.querySelector('[data-proc="isDefault"]')?.checked),
  })).filter((p) => p.processVarName && p.transactionVarName && p.transactionLineVarName);
}
document.addEventListener('change', (e) => {
  if (!e.target || e.target.dataset?.field !== 'platform') return;
  const block = e.target.closest('.env');
  if (!block) return;
  const isFusion = e.target.value === 'fusion';
  const standalone = block.querySelector('[data-platform-fields="standalone"]');
  const fusion = block.querySelector('[data-platform-fields="fusion"]');
  if (standalone) standalone.style.display = isFusion ? 'none' : '';
  if (fusion) fusion.style.display = isFusion ? '' : 'none';
});
document.addEventListener('click', (e) => {
  const action = e.target.dataset && e.target.dataset.action;
  if (!action) return;
  if (action === 'saveAuthor') {
    const input = document.getElementById('author-name');
    vscode.postMessage({ type: 'saveAuthor', name: input ? input.value : '' });
    return;
  }
  if (action === 'addProcess') {
    const block = e.target.closest('.env');
    const container = block && block.querySelector('[data-processes]');
    if (!container) return;
    const count = container.querySelectorAll('[data-process-row]').length;
    const defProc = count === 0 ? 'oraclecpqo' : 'oraclecpqo_bmClone_' + count;
    const defLabel = count === 0 ? 'Default' : 'New One';
    const groupName = container.dataset.radioGroup || 'defproc';
    const div = document.createElement('div');
    div.className = 'row';
    div.setAttribute('data-process-row', '');
    div.innerHTML = '<div><label>Tag / Name</label><input data-proc="label" value="' + defLabel + '" placeholder="Default, Division B"></div>'
      + '<div><label>Commerce process</label><input data-proc="processVarName" value="' + defProc + '"></div>'
      + '<div><label>Transaction</label><input data-proc="transactionVarName" value="transaction"></div>'
      + '<div><label>Transaction line</label><input data-proc="transactionLineVarName" value="transactionLine"></div>'
      + '<div style="flex:0 0 auto"><label>Default</label><input type="radio" data-proc="isDefault" name="' + groupName + '"' + (count === 0 ? ' checked' : '') + '></div>'
      + '<div style="flex:0 0 auto"><label>&nbsp;</label><button type="button" class="secondary" data-action="removeProcess">Remove</button></div>';
    container.appendChild(div);
    return;
  }
  if (action === 'removeProcess') {
    const row = e.target.closest('[data-process-row]');
    if (row) row.remove();
    return;
  }
  const block = e.target.closest('[data-customer]');
  const customer = block ? block.dataset.customer : '';
  const value = (field) => { const el = block && block.querySelector('[data-field="' + field + '"]'); return el ? el.value : ''; };
  if (action === 'addCustomer') {
    vscode.postMessage({ type: 'addCustomer', name: document.getElementById('new-customer').value.trim() });
  } else if (action === 'deleteCustomer') {
    vscode.postMessage({ type: 'deleteCustomer', customer });
  } else {
    const platform = value('platform') === 'fusion' ? 'fusion' : 'standalone';
    const environment = {
      name: value('name').trim(),
      type: value('type'),
      platform: platform === 'fusion' ? 'fusion' : undefined,
      url: value('url').trim(),
      username: platform === 'fusion' ? '' : value('username').trim(),
      ...(platform === 'fusion' ? {
        oauthTokenUrl: value('oauthTokenUrl').trim(),
        oauthClientId: value('oauthClientId').trim(),
        oauthScope: value('oauthScope').trim(),
      } : {}),
      commerceProcesses: readProcesses(block),
    };
    vscode.postMessage({
      type: action,
      customer,
      environment,
      password: platform === 'fusion' ? value('oauthClientSecret') : value('password'),
    });
  }
});
`;

export function environmentsHtml(input: EnvironmentsPageInput): string {
  const author = escapeHtml(input.authorName ?? "");
  const body = `<h1>Customer environments</h1>
<p class="hint">URLs, user names and commerce processes are saved in your user settings (argano.bml.customers). Passwords are kept in the operating system's secure storage and are never written to settings or files.</p>
<div class="card"><h2>Author name</h2>
<p class="hint">Copied into the header comment of generated BML scripts and printed on Data Tables reports (saved in user setting <code>argano.bml.authorName</code>).</p>
<div class="row"><input id="author-name" placeholder="Your name" value="${author}"><button type="button" data-action="saveAuthor">Save author</button></div></div>
${input.customers.map((c) => customerBlock(c, input.passwordsSet, input.envProgress, input.stepRuns ?? {}, Date.now())).join("")}
<h2>Add customer</h2>
<div class="row"><input id="new-customer" placeholder="Customer name"><button type="button" data-action="addCustomer">Add customer</button></div>`;
  return page({ title: "Customer environments", body, script: SCRIPT, nonce: input.nonce, cspSource: input.cspSource });
}
