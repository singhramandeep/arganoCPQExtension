import { test } from "node:test";
import assert from "node:assert/strict";
import { escapeHtml, page } from "../../src/client/webviews/html.ts";
import { metadataErrorHtml, metadataFormHtml } from "../../src/client/webviews/metadata-html.ts";
import { environmentsHtml } from "../../src/client/webviews/environments-html.ts";
import { createMetaTemplate } from "../../src/shared/meta.ts";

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

test("the metadata form shows the editable fields and escapes values", () => {
  const meta = { ...createMetaTemplate("util", "calc", 'Calc <b>"x"</b>'), description: "</textarea><script>alert(1)</script>", parameters: [{ name: "a", type: "String" }], libraryFunctions: ["util.helper"] };
  const html = metadataFormHtml({ meta, kind: "util", nonce: "n", cspSource: "c" });
  assert.ok(!html.includes("<script>alert(1)"), "description must be escaped");
  assert.match(html, /value="calc"[^>]*readonly|readonly[^>]*value="calc"/);
  assert.match(html, /util\.helper/);
  assert.match(html, /name="returnType"/);
  assert.match(html, /name="attributes"/);
});

test("an invalid metadata file shows the escaped errors and a button to open it as JSON", () => {
  const html = metadataErrorHtml({ errors: ["Unexpected <token>"], nonce: "n", cspSource: "c" });
  assert.match(html, /Unexpected &lt;token&gt;/);
  assert.match(html, /id="open-text"/);
  assert.match(html, /type: 'openText'/);
});

test("a commerce metadata form has the three attribute lists", () => {
  const html = metadataFormHtml({ meta: createMetaTemplate("commerce", "step", "Step"), kind: "commerce", nonce: "n", cspSource: "c" });
  for (const name of ["mainDocAttributes", "subDocAttributes", "systemAttributes"]) assert.match(html, new RegExp(`name="${name}"`));
  assert.ok(!html.includes('name="attributes"'));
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
