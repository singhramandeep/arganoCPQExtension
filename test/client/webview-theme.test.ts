// Keeps every page on the shared look: CSS and colours only in theme.ts, pages only through page(). See docs/UI-GUIDE.md.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { note, page, part } from "../../src/client/webviews/html.ts";
import { THEME } from "../../src/client/webviews/theme.ts";

const ROOT = "src/client";
const sources = readdirSync(ROOT, { recursive: true, encoding: "utf8" })
  .filter((name) => name.endsWith(".ts"))
  .map((name) => ({ name: name.replaceAll("\\", "/"), text: readFileSync(join(ROOT, name), "utf8") }));

/** What a page may not contain, and the only file that may. */
const OWN_LOOK: [what: string, pattern: RegExp, allowed: string][] = [
  ["a <style> element", /<style/, "webviews/html.ts"],
  ["an inline style", /\bstyle=["'\\]|\.style\b|\.cssText|setAttribute\(\s*["']style/, ""],
  ["a stylesheet of its own", /<link\s+rel/, ""],
  ["a colour attribute", /\s(fill|stroke|color|bgcolor)=["']/, ""],
  ["a theme colour", /--vscode-/, "webviews/theme.ts"],
  ["a fixed colour", /["'`:\s](#[0-9a-f]{3}|#[0-9a-f]{6}|(rgb|hsl)a?\()(?![\w-])/i, "webviews/theme.ts"],
  ["its own HTML document", /<!DOCTYPE|<html/i, "webviews/html.ts"],
];

for (const [what, pattern, allowed] of OWN_LOOK) {
  test(`no page has ${what} of its own`, () => {
    const found = sources.filter((s) => s.name !== allowed && pattern.test(s.text)).map((s) => s.name);
    assert.deepEqual(found, [], "use the shared pieces in html.ts, or add one to theme.ts");
  });
}

test("the check itself finds a page with its own look", () => {
  const bad = ['<style>a{}</style>', '<p style="color:red">', '<link rel="stylesheet">', '<path fill="red">', "color: var(--vscode-foreground)", "color: #ff0000", "<!DOCTYPE html>"];
  bad.forEach((text, i) => assert.match(text, OWN_LOOK[i][1]));
});

test("every class a page uses is in the theme", () => {
  const known = new Set([...THEME.matchAll(/\.([a-z][\w-]*)/g)].map((m) => m[1]));
  const hooks = new Set(["script-link", "p-name", "p-type"]);
  const missing = sources
    .filter((s) => s.name.startsWith("webviews/") && s.name !== "webviews/theme.ts")
    .flatMap((s) => [...s.text.matchAll(/class="([^"$]*)/g)].flatMap((m) => m[1].split(/\s+/)).filter((c) => c !== "" && !known.has(c) && !hooks.has(c)).map((c) => `${s.name}: ${c}`));
  assert.deepEqual(missing, []);
});

test("the band is blue, red for production, and follows the theme in high contrast", () => {
  assert.match(THEME, /--band: #0467bd; --band-prod: #a1260d;/);
  assert.equal([...THEME.matchAll(/#[0-9a-f]{3,8}\b/gi)].length, 3, "the band is the only fixed colour");
  assert.match(THEME, /\.vscode-high-contrast \.band[^{]*\{ color: var\(--text\); background: var\(--back\)/);
  const at = (type: "prod" | "non-prod"): string => page({ help: null, band: { title: "x<y>", place: { customer: "Acme", environment: "E", type } }, body: "", script: "", nonce: "n", cspSource: "c" });
  assert.match(at("prod"), /<header class="band prod">.*<h1>x&lt;y&gt;<\/h1><p>Acme \/ E, production, the live site</);
  assert.match(at("non-prod"), /<header class="band">.*Acme \/ E, test environment</);
});

test("sections and notes come from the shared pieces", () => {
  assert.equal(part("A & B", "<p>x</p>"), '<section class="part"><h2>A &amp; B</h2><p>x</p></section>');
  assert.match(part("A", "", "<button>B</button>"), /<div class="head"><h2>A<\/h2><div class="bar"><button>/);
  assert.equal(note("x", "warning"), '<div class="note warning">x</div>');
});
