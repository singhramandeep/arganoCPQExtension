import { stepRunKey } from "../../src/shared/step-run.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { escapeHtml, page } from "../../src/client/webviews/html.ts";
import { checksButtonHtml, metadataErrorHtml, metadataFormHtml, metadataListsHtml, metadataMissingHtml, serverLinkHtml } from "../../src/client/webviews/metadata-html.ts";
import { environmentsHtml } from "../../src/client/webviews/environments-html.ts";
import type { AnySetupStep, VisibleSetupStep } from "../../src/shared/environment-setup.ts";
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
  const html = page({ help: null, band: { title: "T" }, body: "<p>x</p>", script: "1+1", nonce: "abc123", cspSource: "vscode-webview:" });
  assert.match(html, /Content-Security-Policy/);
  assert.match(html, /default-src 'none'/);
  assert.match(html, /script-src 'nonce-abc123'/);
  assert.match(html, /<script nonce="abc123">/);
});

function formHtml(meta: ScriptMeta, kind: "util" | "commerce", source = "", knownAttributes?: KnownCommerceAttributes): string {
  const model = buildMetaPanelModel({ meta, kind, source, knownAttributes, libraries: ["util.helper", "util.rates", "commerce.taxes"] });
  return metadataFormHtml({ meta, kind, codePath: "C:/w/a.b", model, link: null, isLeftOut: false, place: null, nonce: "n", cspSource: "c" });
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
  assert.doesNotMatch(html, /data-action="save"|Save \/ Update/);
  assert.match(html, /addEventListener\('blur'/, "a field still being typed in is saved when the panel loses focus");
  assert.match(html, /_company_name/);
  assert.doesNotMatch(html, /commerce\.taxes/, "a util script is not offered commerce libraries");
});

test("the lists sit in their own container that the page swaps on an update message", () => {
  const meta = { ...createMetaTemplate("commerce", "step", "Step"), mainDocAttributes: ["orderType_t"] };
  const model = buildMetaPanelModel({ meta, kind: "commerce", source: "", libraries: [] });
  const html = metadataFormHtml({ meta, kind: "commerce", codePath: "C:/w/a.b", model, link: null, isLeftOut: true, place: null, nonce: "n", cspSource: "c" });
  assert.ok(html.includes(`<div id="lists" data-script="C:/w/a.b">${metadataListsHtml({ kind: "commerce", model })}</div>`));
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
  assert.match(serverLinkHtml({ reason: "Not on <CPQ> yet." }), /^<span class="soft">Not on &lt;CPQ&gt; yet\.<\/span>$/);
  const link = { url, label: "Open on CPQ Server (DEV)" };
  assert.match(metadataMissingHtml({ variableName: "calc", link, nonce: "n", cspSource: "c" }), /Open on CPQ Server/);
  assert.match(metadataErrorHtml({ errors: ["x"], link, nonce: "n", cspSource: "c" }), /Open on CPQ Server/);
  const form = formHtml(createMetaTemplate("util", "calc", "Calc"), "util");
  assert.ok(form.indexOf('id="server-link"') < form.indexOf('id="name"'));
});

test("the form has one button for the checks, and says so when the script is left out", () => {
  assert.match(formHtml(createMetaTemplate("util", "calc", "Calc"), "util"), /id="checks"><button type="button" data-action="leave-out">Leave Out of Checks<\/button><\/span>/);
  const notice = { variableName: "calc", errors: ["x"], isLeftOut: false, nonce: "n", cspSource: "c" };
  for (const html of [metadataMissingHtml(notice), metadataErrorHtml(notice)]) assert.match(html, /data-action="leave-out">Leave Out of Checks</, "also without a readable Meta file");
  assert.match(checksButtonHtml(true), /data-action="include">Include in Checks<\/button>.*Not checked: a rules file leaves this script out/);
});

test("a used entry cannot be removed and an unused one can", () => {
  const meta = { ...createMetaTemplate("commerce", "step", "Step"), mainDocAttributes: ["orderType_t", "stale_t"] };
  const html = formHtml(meta, "commerce", "return orderType_t;");
  assert.match(html, /<code>orderType_t<\/code><\/span><span class="bar"><span class="soft">Used in code<\/span><\/span><\/li>/);
  assert.match(html, /data-action="remove" data-list="mainDocAttributes" data-name="stale_t">Remove/);
  assert.doesNotMatch(html, /data-name="orderType_t"/);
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
    visibleSteps: [{ action: "downloadEnvironment", finished: false }],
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
  assert.match(markup(html), /DEV, non-prod, not updated yet/);
  assert.match(markup(html), /PROD, prod, updated 2d ago/);
  assert.match(markup(html), /class="band"/);
  assert.match(markup(environmentsPage({}, { selected: { customer: "Acme <Corp>", environment: "PROD" } })), /class="band prod".*Production, the live site/);
});

test("the steps are in groups, and an optional step does not hold up the next one", () => {
  const html = markup(environmentsPage({ passwordsSet: new Set(["Acme <Corp>/DEV"]), visibleSteps: [{ action: "downloadEnvironment", finished: true }, { action: "fetchSystemAttributes", finished: false }] }));
  assert.deepEqual([...html.matchAll(/<li class="(\w*)">.*?data-action="(\w+)"/gs)].map((m) => [m[1], m[2]]), [["done", "downloadEnvironment"], ["", "getAllCode"], ["now", "fetchSystemAttributes"], ["", "fetchConfigAttributes"], ["", "getUsersAndGroups"]]);
  assert.match(html, /Step 2: Get All Code <span class="soft">\(optional\)/);
  assert.deepEqual([...html.matchAll(/<p><strong>([^<]+)<\/strong><\/p><ol class="steps">/g)].map((m) => m[1]), ["Code", "Attributes and Data", "Users"], "a group without a step yet is not shown");
  assert.match(html, /1 of 6 done/);
});

test("passwords are never rendered, and without one there are no processes or steps", () => {
  const editing = environmentsPage({}, { editingConnection: true });
  assert.match(markup(editing), /type="password"/);
  assert.doesNotMatch(markup(editing), /type="password"[^>]*value=/);
  const html = environmentsPage();
  assert.match(markup(html), /<dt>Password<\/dt><dd>Stored on this computer/);
  assert.match(markup(html), /data-action="downloadEnvironment"/);
  const without = environmentsPage({ passwordsSet: new Set() });
  assert.match(markup(without), /No password stored/);
  assert.doesNotMatch(markup(without), /data-saved-process|data-action="applyProcesses"|data-action="downloadEnvironment"/);
});

test("steps show only when the processes are saved and nothing is being edited", () => {
  const steps = /data-action="downloadEnvironment"/;
  assert.doesNotMatch(markup(environmentsPage({ savedProcesses: [] })), steps);
  assert.doesNotMatch(markup(environmentsPage({}, { draft: [DEFAULT_COMMERCE_PROCESS] })), steps);
  assert.doesNotMatch(markup(environmentsPage({}, { editingConnection: true })), steps);
  assert.match(markup(environmentsPage({ visibleSteps: [{ action: "downloadEnvironment", finished: true }, { action: "fetchSystemAttributes", finished: false }] })), /Step 3: Fetch System Attributes/);
  assert.doesNotMatch(markup(environmentsPage()), /Step 3/);
});

test("a finished step can run again and only the next one is the main button", () => {
  const html = markup(environmentsPage({ visibleSteps: [{ action: "downloadEnvironment", finished: true }, { action: "fetchSystemAttributes", finished: false }] }));
  assert.match(html, /<li class="done">.*<button type="button" data-action="downloadEnvironment"[^>]*>Run again/);
  assert.match(html, /<li class="now">.*<button type="button" class="primary" data-action="fetchSystemAttributes">Run step 3/);
  assert.match(html, /1 of 6 done/);
});

test("a step that ran before but has no files here shows its last run", () => {
  const run = { startedAt: 0, endedAt: Date.now() - 60_000, durationMs: 1000 };
  const html = markup(environmentsPage({ stepRuns: { [stepRunKey("Acme <Corp>", "DEV", "downloadEnvironment")]: run } }));
  assert.match(html, /<li class="now">.*Last: /);
});

test("a saved author name is text, with the field behind Change; what is locked says why", () => {
  assert.match(markup(environmentsPage({ authorName: "R <1>" })), /<p>R &lt;1&gt;<\/p><details><summary>Change<\/summary>/);
  assert.doesNotMatch(markup(environmentsPage()), /<summary>Change/);
  const html = markup(environmentsPage({}, { draft: [DEFAULT_COMMERCE_PROCESS] }));
  assert.match(html, /Save or cancel your changes to switch environment/);
  assert.match(html, /To edit the connection, save or cancel the commerce processes first/);
});

test("saved settings are plain text until they are edited; the process name always stays", () => {
  const saved = environmentsPage();
  assert.equal(field(saved, "url"), "");
  assert.equal(field(saved, "transactionVarName"), "");
  assert.match(markup(saved), /<dd>https:\/\/dev\.example\.com<\/dd>/);
  assert.match(markup(saved), /<tr data-saved-process><td>(?:[^<]* \()?oraclecpqo/);
  assert.match(field(environmentsPage({}, { editingConnection: true }), "url"), /value="https:/);
  const draft = environmentsPage({}, { draft: [DEFAULT_COMMERCE_PROCESS] });
  assert.match(field(draft, "transactionVarName"), /value="transaction"/);
  assert.match(field(draft, "processVarName"), /readonly/);
});

test("the process list ticks oraclecpqo for a new environment and marks saved processes the site does not have", () => {
  const ticked = (html: string): string[] => [...html.matchAll(/data-process-choice value="([^"]+)" checked/g)].map((m) => m[1]);
  const loaded = { "Acme <Corp>/DEV": { processes: [{ variableName: "oraclecpqo", name: "Quote" }, { variableName: "other", name: "<b>" }] } };
  const fresh = environmentsPage({ savedProcesses: [], setupRecords: loaded });
  assert.deepEqual(ticked(fresh), ["oraclecpqo"]);
  assert.match(fresh, /value="other"/);
  assert.ok(!fresh.includes("<b>"), "process names must be escaped");
  assert.doesNotMatch(markup(fresh), /data-process-row|data-saved-process/);
  const old = [{ ...DEFAULT_COMMERCE_PROCESS, processVarName: "old_c" }];
  assert.match(environmentsPage({ savedProcesses: old, setupRecords: loaded }), /not found on this site/);
  const gone = environmentsPage({ savedProcesses: old, setupRecords: loaded }, { draft: old });
  assert.deepEqual(ticked(gone), ["old_c"]);
  assert.match(gone, /not found on this site/);
});

test("typing a process by hand is offered only while editing, when the list cannot be loaded", () => {
  assert.doesNotMatch(markup(environmentsPage()), /data-action="addProcess"/);
  // Adding a process sends the rows on the page, so it must not be offered while the saved ones are only text.
  assert.doesNotMatch(markup(environmentsPage({ listError: "x" })), /data-action="addProcess"|data-action="applyProcesses"/);
  assert.match(markup(environmentsPage({ listError: "x" })), /Could not load the commerce processes/);
  const failed = environmentsPage({ listError: "HTTP 403 <x>" }, { draft: [DEFAULT_COMMERCE_PROCESS] });
  assert.match(markup(failed), /data-action="addProcess"/);
  assert.match(markup(failed), /HTTP 403 &lt;x&gt;/);
});

test("the page offers to add a first customer, and a new environment starts with only the connection", () => {
  assert.match(markup(environmentsPage({ customers: [] }, { selected: null })), /class="primary" data-action="addCustomer"/);
  const html = environmentsPage({}, { addingTo: "Acme <Corp>" });
  assert.match(markup(html), /New environment/);
  assert.doesNotMatch(markup(html), /data-action="applyProcesses"|data-action="downloadEnvironment"/);
  const script = /<script nonce="n">([\s\S]*)<\/script>/.exec(html)?.[1] ?? "";
  assert.doesNotThrow(() => new Function(script), "the page's inline script must be valid JavaScript");
});

test("the steps that ask something say so, before and after they ran, and one button runs them all", () => {
  const done = markup(environmentsPage({ visibleSteps: [{ action: "downloadEnvironment", finished: true }] }));
  assert.match(done, /Requires input: which version to keep/);
  assert.match(done, /Requires input: which product families to read/);
  assert.match(done, /data-action="runAllSteps">Run All Steps</);
  assert.doesNotMatch(markup(environmentsPage({ visibleSteps: [{ action: "fetchDataTables", finished: false }] })).split("Fetch Data Tables")[1].split("</li>")[0], /Requires input/);
});

test("while all steps run, only the steps that finished in this run have a tick, and the others keep when they last ran", () => {
  const ran = { endedAt: Date.now() - 120_000, durationMs: 4000 };
  const stepRuns = Object.fromEntries(["downloadEnvironment", "getAllCode", "fetchSystemAttributes", "analyzeCode"].map((step) => [`Acme <Corp>/DEV/${step}`, ran]));
  const visibleSteps: VisibleSetupStep[] = [{ action: "downloadEnvironment", finished: true }, { action: "fetchSystemAttributes", finished: true }];
  const run: { startedAt: number; steps: AnySetupStep[] } = { startedAt: 1, steps: ["downloadEnvironment", "getAllCode", "fetchSystemAttributes"] };
  const running = { action: "getAllCode" as const, title: "x", place: "Acme <Corp>/DEV", startedAt: 1, run };
  const items = (html: string): string[] => markup(html).split("<li").slice(1);
  const during = items(environmentsPage({ visibleSteps, stepRuns, running, pendingSteps: { "Acme <Corp>/DEV": ["getAllCode", "fetchSystemAttributes"] } }));
  assert.equal(during.length, 9, "every step is listed");
  assert.deepEqual(during.map((item) => item.includes("✓")), [true, false, false, false, false, false, false, false, false]);
  assert.match(during[1], /class="now"/);
  for (const at of [1, 2, 7]) assert.match(during[at], /Last: .*took 4\.0s/);
  assert.match(during[7], /Not in this run\./);
  assert.doesNotMatch(during[2], /Not in this run/);

  const stopped = items(environmentsPage({ visibleSteps, stepRuns, pendingSteps: { "Acme <Corp>/DEV": ["fetchSystemAttributes"] } }));
  assert.deepEqual(stopped.slice(0, 3).map((item) => item.includes("✓")), [true, true, false]);
  const elsewhere = items(environmentsPage({ visibleSteps, stepRuns, running: { ...running, place: "Acme/TEST" } }));
  assert.ok(elsewhere[0].includes("✓") && !elsewhere.some((item) => item.includes("Not in this run")), "a run of another environment changes nothing");
});

test("customers without environments are listed with their own delete button, and the message about the Explorer can be closed", () => {
  const html = markup(environmentsPage({ customers: [{ name: "Acme", environments: [] }, { name: 'A"<b>', environments: [] }], isGuideShown: true }));
  assert.match(html, /Customers without environments/);
  assert.match(html, /data-action="deleteCustomer" data-customer="A&quot;&lt;b&gt;"/);
  assert.match(html, /Work in the CPQ Explorer\..*data-action="openExplorer".*data-action="closeGuide"/);
  const plain = markup(environmentsPage({}));
  assert.doesNotMatch(plain, /Customers without environments|data-action="closeGuide"/);
});

test("the page knows which step runs, as text that cannot break out of the page", () => {
  const html = environmentsPage({ running: { action: "analyzeCode", title: '"><b>x', place: "Acme/DEV", startedAt: 1 } });
  assert.ok(!html.includes('"><b>x'));
  assert.match(html, /data-running="\{&quot;action&quot;:&quot;analyzeCode&quot;/);
});
