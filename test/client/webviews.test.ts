import { test } from "node:test";
import assert from "node:assert/strict";
import { escapeHtml, page } from "../../src/client/webviews/html.ts";
import { metadataErrorHtml, metadataFormHtml, metadataListsHtml, metadataMissingHtml, serverLinkHtml } from "../../src/client/webviews/metadata-html.ts";
import { environmentsHtml } from "../../src/client/webviews/environments-html.ts";
import type { EnvironmentsPageInput, EnvironmentsView } from "../../src/client/webviews/environments-html.ts";
import { DEFAULT_COMMERCE_PROCESS } from "../../src/shared/environments.ts";
import { createMetaTemplate } from "../../src/shared/meta.ts";
import type { ScriptMeta } from "../../src/shared/meta.ts";
import type { KnownCommerceAttributes } from "../../src/shared/meta-actions.ts";
import { buildMetaPanelModel } from "../../src/shared/meta-panel-model.ts";

test("escapeHtml neutralizes markup and quotes", () => {
  assert.equal(escapeHtml(`<img src="x" onerror='a'>&`), "&lt;img src=&quot;x&quot; onerror=&#39;a&#39;&gt;&amp;");
});

test("page sets a strict content security policy with the nonce", () => {
  const html = page({ title: "T", body: "<p>x</p>", script: "1+1", nonce: "abc123", cspSource: "vscode-webview:" });
  assert.match(html, /Content-Security-Policy/);
  assert.match(html, /default-src 'none'/);
  assert.match(html, /script-src 'nonce-abc123'/);
  assert.match(html, /<script nonce="abc123">/);
});

function formHtml(meta: ScriptMeta, kind: "util" | "commerce", source = "", knownAttributes?: KnownCommerceAttributes): string {
  const model = buildMetaPanelModel({ meta, kind, source, knownAttributes, libraries: ["util.helper", "util.rates", "commerce.taxes"] });
  return metadataFormHtml({ meta, kind, model, link: null, nonce: "n", cspSource: "c" });
}

test("the metadata form shows the editable fields, escapes values and saves on change (no Save button)", () => {
  const meta = { ...createMetaTemplate("util", "calc", 'Calc <b>"x"</b>'), description: "</textarea><script>alert(1)</script>", parameters: [{ name: "a", type: "String" }], libraryFunctions: ["util.helper"], attributes: ["_company_name"] };
  const html = formHtml(meta, "util", "return _company_name;");
  assert.ok(!html.includes("<script>alert(1)"), "description must be escaped");
  assert.match(html, /value="calc"[^>]*readonly|readonly[^>]*value="calc"/);
  assert.match(html, /util\.helper/);
  assert.match(html, /id="returnType"/);
  assert.doesNotMatch(html, /type="submit"/);
  assert.match(html, /type: 'setFields'/);
  assert.match(html, /_company_name/);
  assert.doesNotMatch(html, /commerce\.taxes/, "a util script is not offered commerce libraries");
});

test("the lists sit in their own container that the page swaps on an update message", () => {
  const meta = { ...createMetaTemplate("commerce", "step", "Step"), mainDocAttributes: ["orderType_t"] };
  const model = buildMetaPanelModel({ meta, kind: "commerce", source: "", libraries: [] });
  const html = metadataFormHtml({ meta, kind: "commerce", model, link: null, nonce: "n", cspSource: "c" });
  assert.ok(html.includes(`<div id="lists">${metadataListsHtml({ kind: "commerce", model })}</div>`));
  assert.match(html, /type === 'update'/);
  assert.match(html, /document\.hasFocus\(\) && node\.contains\(document\.activeElement\)/, "a field counts as being edited only while the page has focus");
  assert.doesNotMatch(html, /fields: fields\(\)/, "a save sends only the field that changed, never every field");
  const script = /<script nonce="n">([\s\S]*)<\/script>/.exec(html)?.[1] ?? "";
  assert.doesNotThrow(() => new Function(script), "the form's inline script must be valid JavaScript");
});

test("the link to the CPQ server sits above the fields, with the full address on hover and a copy button", () => {
  const url = "https://dev.example.com/bml-edit?mode=edit&name=calc";
  const html = serverLinkHtml({ url, label: "Open on CPQ Server (DEV)" });
  assert.match(html, /<a href="https:\/\/dev\.example\.com\/bml-edit\?mode=edit&amp;name=calc" title="https:[^"]*">Open on CPQ Server \(DEV\)<\/a>/);
  assert.match(html, /data-action="copy-link" data-url="https:/);
  assert.equal(serverLinkHtml(null), "");
  assert.match(serverLinkHtml({ reason: "Not on <CPQ> yet." }), /^<p class="hint">Not on &lt;CPQ&gt; yet\.<\/p>$/);
  const link = { url, label: "Open on CPQ Server (DEV)" };
  assert.match(metadataMissingHtml({ variableName: "calc", link, nonce: "n", cspSource: "c" }), /Open on CPQ Server/);
  assert.match(metadataErrorHtml({ errors: ["x"], link, nonce: "n", cspSource: "c" }), /Open on CPQ Server/);
  const form = formHtml(createMetaTemplate("util", "calc", "Calc"), "util");
  assert.ok(form.indexOf('id="server-link"') < form.indexOf('id="name"'));
});

test("a used entry cannot be removed and an unused one can", () => {
  const meta = { ...createMetaTemplate("commerce", "step", "Step"), mainDocAttributes: ["orderType_t", "stale_t"] };
  const html = formHtml(meta, "commerce", "return orderType_t;");
  assert.match(html, /data-name="orderType_t"[^>]*disabled/);
  assert.doesNotMatch(html, /data-name="stale_t"[^>]*disabled/);
  assert.match(html, /used in code/);
});

test("system attributes have an add box, and an unused one can be removed", () => {
  const commerce = { ...createMetaTemplate("commerce", "step", "Step"), systemAttributes: ["_system_stale"] };
  const html = metadataListsHtml({ kind: "commerce", model: buildMetaPanelModel({ meta: commerce, kind: "commerce", source: "", systemNames: ["_system_date"], libraries: [] }) });
  assert.match(html, /data-action="add" data-list="systemAttributes"/);
  assert.match(html, /<datalist id="choices-systemAttributes"><option value="_system_date">/);
  assert.match(html, /data-action="remove" data-list="systemAttributes" data-name="_system_stale">/);
  assert.doesNotMatch(html, /Fetch system attributes/);
  const util = formHtml(createMetaTemplate("util", "calc", "Calc"), "util");
  assert.match(util, /data-action="add" data-list="attributes"/);
  assert.match(util, /Fetch system attributes/, "not fetched yet");
});

test("the add boxes offer attributes.json names and libraries in dropdowns", () => {
  const known = { mainDoc: new Set(["orderType_t", "_document_number"]), subDoc: new Set(["netPrice_l", "_document_number"]) };
  const html = formHtml(createMetaTemplate("commerce", "step", "Step"), "commerce", "", known);
  assert.match(html, /<datalist id="choices-mainDocAttributes"><option value="orderType_t">/);
  assert.match(html, /<datalist id="choices-subDocAttributes"><option value="_document_number"><option value="netPrice_l">/);
  assert.match(html, /<option value="commerce\.taxes">/);
  assert.doesNotMatch(html, /Fetch Commerce Attributes/);
});

test("without attributes.json the form points to Fetch Commerce Attributes", () => {
  assert.match(formHtml(createMetaTemplate("commerce", "step", "Step"), "commerce"), /Fetch Commerce Attributes/);
});

test("a script without a metadata file gets a Generate button", () => {
  const html = metadataMissingHtml({ variableName: "calc<x>", nonce: "n", cspSource: "c" });
  assert.match(html, /calc&lt;x&gt;/);
  assert.match(html, /type: 'generate'/);
});

test("an invalid metadata file shows the escaped errors and a button to open it as JSON", () => {
  const html = metadataErrorHtml({ errors: ["Unexpected <token>"], nonce: "n", cspSource: "c" });
  assert.match(html, /Unexpected &lt;token&gt;/);
  assert.match(html, /id="open-text"/);
  assert.match(html, /type: 'openText'/);
});

test("a commerce metadata form has Header, Line, System and library sections", () => {
  const html = formHtml({ ...createMetaTemplate("commerce", "step", "Step"), systemAttributes: ["_system_user_login"] }, "commerce", "return _system_user_login;");
  for (const list of ["mainDocAttributes", "subDocAttributes", "systemAttributes", "libraryFunctions"]) assert.match(html, new RegExp(`id="add-${list}"`));
  assert.match(html, /Header attributes/);
  assert.match(html, /Line attributes/);
  assert.match(html, /_system_user_login/);
});

const customers = [
  {
    name: "Acme <Corp>",
    environments: [
      { name: "DEV", type: "non-prod" as const, url: "https://dev.example.com", username: "ram" },
      { name: "PROD", type: "prod" as const, url: "https://prod.example.com", username: "ram" },
    ],
  },
];

function environmentsPage(change: Partial<EnvironmentsPageInput> = {}, view: Partial<EnvironmentsView> = {}): string {
  return environmentsHtml({
    customers,
    passwordsSet: new Set(["Acme <Corp>/DEV"]),
    view: { selected: { customer: "Acme <Corp>", environment: "DEV" }, addingTo: null, editingConnection: false, draft: null, ...view },
    savedProcesses: [DEFAULT_COMMERCE_PROCESS],
    visibleSteps: ["downloadEnvironment"],
    stepRuns: {},
    setupRecords: {},
    nonce: "n",
    cspSource: "c",
    ...change,
  });
}
/** The page without its script, whose text also names every action. */
const markup = (html: string): string => html.split("<script")[0];
const field = (html: string, name: string): string => new RegExp(`<input data-(?:field|proc)="${name}"[^>]*>`).exec(html)?.[0] ?? "";

test("the environments page lists every environment in the dropdown but shows only the selected one", () => {
  const html = environmentsPage({ setupRecords: { "Acme <Corp>/PROD": { updatedAt: Date.now() - 2 * 86_400_000 } } });
  assert.ok(!html.includes("Acme <Corp>"), "customer name must be escaped");
  assert.match(markup(html), /DEV · non-prod · not updated yet/);
  assert.match(markup(html), /PROD · prod · updated 2d ago/);
  assert.match(markup(html), /class="env non-prod"/);
  assert.doesNotMatch(markup(html), /class="env prod"/);
  assert.match(markup(environmentsPage({}, { selected: { customer: "Acme <Corp>", environment: "PROD" } })), /class="env prod"/);
});

test("passwords are never rendered, and without one there are no processes or steps", () => {
  const html = environmentsPage();
  assert.match(markup(html), /type="password"/);
  assert.doesNotMatch(markup(html), /type="password"[^>]*value=/);
  assert.match(markup(html), /Password stored/);
  assert.match(markup(html), /data-action="downloadEnvironment"/);
  const without = environmentsPage({ passwordsSet: new Set() });
  assert.match(markup(without), /No password stored/);
  assert.doesNotMatch(markup(without), /data-process-row>|data-action="applyProcesses"|data-action="downloadEnvironment"/);
});

test("steps show only when the processes are saved and nothing is being edited", () => {
  const steps = /data-action="downloadEnvironment"/;
  assert.doesNotMatch(markup(environmentsPage({ savedProcesses: [] })), steps);
  assert.doesNotMatch(markup(environmentsPage({}, { draft: [DEFAULT_COMMERCE_PROCESS] })), steps);
  assert.doesNotMatch(markup(environmentsPage({}, { editingConnection: true })), steps);
  assert.match(markup(environmentsPage({ visibleSteps: ["downloadEnvironment", "fetchSystemAttributes"] })), /Step 2: Fetch system attributes/);
  assert.doesNotMatch(markup(environmentsPage()), /Step 2/);
});

test("saved fields are read-only until they are edited; the process name always is", () => {
  const saved = environmentsPage();
  assert.match(field(saved, "url"), /disabled/);
  assert.match(field(saved, "transactionVarName"), /disabled/);
  assert.doesNotMatch(field(environmentsPage({}, { editingConnection: true }), "url"), /disabled/);
  const draft = environmentsPage({}, { draft: [DEFAULT_COMMERCE_PROCESS] });
  assert.doesNotMatch(field(draft, "transactionVarName"), /disabled/);
  assert.match(field(draft, "processVarName"), /readonly/);
});

test("the process list ticks oraclecpqo for a new environment and marks saved processes the site does not have", () => {
  const ticked = (html: string): string[] => [...html.matchAll(/data-process-choice value="([^"]+)" checked/g)].map((m) => m[1]);
  const loaded = { "Acme <Corp>/DEV": { processes: [{ variableName: "oraclecpqo", name: "Quote" }, { variableName: "other", name: "<b>" }] } };
  const fresh = environmentsPage({ savedProcesses: [], setupRecords: loaded });
  assert.deepEqual(ticked(fresh), ["oraclecpqo"]);
  assert.match(fresh, /value="other"/);
  assert.ok(!fresh.includes("<b>"), "process names must be escaped");
  assert.doesNotMatch(fresh, /<div class="row" data-process-row>/);
  const gone = environmentsPage({ savedProcesses: [{ ...DEFAULT_COMMERCE_PROCESS, processVarName: "old_c" }], setupRecords: loaded });
  assert.deepEqual(ticked(gone), ["old_c"]);
  assert.match(gone, /not found on this site/);
});

test("typing a process by hand is offered only when the list cannot be loaded", () => {
  assert.doesNotMatch(markup(environmentsPage()), /data-action="addProcess"/);
  const failed = environmentsPage({ listError: "HTTP 403 <x>" });
  assert.match(markup(failed), /data-action="addProcess"/);
  assert.match(markup(failed), /HTTP 403 &lt;x&gt;/);
});

test("the page offers to add a first customer, and a new environment starts with only the connection", () => {
  assert.match(markup(environmentsPage({ customers: [] }, { selected: null })), /<details open><summary>Add customer/);
  const html = environmentsPage({}, { addingTo: "Acme <Corp>" });
  assert.match(markup(html), /New environment/);
  assert.doesNotMatch(markup(html), /data-action="applyProcesses"|data-action="downloadEnvironment"/);
  const script = /<script nonce="n">([\s\S]*)<\/script>/.exec(html)?.[1] ?? "";
  assert.doesNotThrow(() => new Function(script), "the page's inline script must be valid JavaScript");
});
