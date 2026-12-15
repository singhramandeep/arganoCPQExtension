import { test } from "node:test";
import assert from "node:assert/strict";
import { escapeHtml, page } from "../../src/client/webviews/html.ts";
import { metadataErrorHtml, metadataFormHtml, metadataListsHtml, metadataMissingHtml } from "../../src/client/webviews/metadata-html.ts";
import { environmentsHtml } from "../../src/client/webviews/environments-html.ts";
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
  return metadataFormHtml({ meta, kind, model, nonce: "n", cspSource: "c" });
}

test("the metadata form shows the editable fields, escapes values and saves on change (no Save button)", () => {
  const meta = { ...createMetaTemplate("util", "calc", 'Calc <b>"x"</b>'), description: "</textarea><script>alert(1)</script>", parameters: [{ name: "a", type: "String" }], libraryFunctions: ["util.helper"] };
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
  const html = metadataFormHtml({ meta, kind: "commerce", model, nonce: "n", cspSource: "c" });
  assert.ok(html.includes(`<div id="lists">${metadataListsHtml({ kind: "commerce", model })}</div>`));
  assert.match(html, /type === 'update'/);
  assert.match(html, /document\.hasFocus\(\) && node\.contains\(document\.activeElement\)/, "a field counts as being edited only while the page has focus");
  assert.doesNotMatch(html, /fields: fields\(\)/, "a save sends only the field that changed, never every field");
  const script = /<script nonce="n">([\s\S]*)<\/script>/.exec(html)?.[1] ?? "";
  assert.doesNotThrow(() => new Function(script), "the form's inline script must be valid JavaScript");
});

test("a used entry cannot be removed and an unused one can", () => {
  const meta = { ...createMetaTemplate("commerce", "step", "Step"), mainDocAttributes: ["orderType_t", "stale_t"] };
  const html = formHtml(meta, "commerce", "return orderType_t;");
  assert.match(html, /data-name="orderType_t"[^>]*disabled/);
  assert.doesNotMatch(html, /data-name="stale_t"[^>]*disabled/);
  assert.match(html, /used in code/);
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

test("a commerce metadata form has Header, Line and library sections and read-only system attributes", () => {
  const html = formHtml(createMetaTemplate("commerce", "step", "Step"), "commerce", "return _system_user_login;");
  for (const list of ["mainDocAttributes", "subDocAttributes", "libraryFunctions"]) assert.match(html, new RegExp(`id="add-${list}"`));
  assert.match(html, /Header attributes/);
  assert.match(html, /Line attributes/);
  assert.match(html, /_system_user_login/);
  assert.doesNotMatch(html, /id="add-systemAttributes"/);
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

test("the environments page lists customers, escapes names and marks prod", () => {
  const html = environmentsHtml({ customers, passwordsSet: new Set(["Acme <Corp>/DEV"]), nonce: "n", cspSource: "c" });
  assert.ok(!html.includes("Acme <Corp>"), "customer name must be escaped");
  assert.match(html, /Acme &lt;Corp&gt;/);
  assert.match(html, /class="env prod"/);
  assert.match(html, /class="env non-prod"/);
});

test("passwords are never rendered, only whether one is stored", () => {
  const html = environmentsHtml({ customers, passwordsSet: new Set(["Acme <Corp>/DEV"]), nonce: "n", cspSource: "c" });
  assert.match(html, /type="password"/);
  assert.doesNotMatch(html, /type="password"[^>]*value=/);
  assert.match(html, /Password stored/);
  assert.match(html, /No password stored/);
});

test("the environments page offers to add a first customer when none exist", () => {
  const html = environmentsHtml({ customers: [], passwordsSet: new Set(), nonce: "n", cspSource: "c" });
  assert.match(html, /Add customer/);
});
