import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { functionDocsHtml } from "../../src/client/webviews/function-docs-html.ts";
import { createCatalog } from "../../src/shared/catalog.ts";
import { completionsAt } from "../../src/shared/features/completion.ts";
import { hoverAt } from "../../src/shared/features/hover.ts";
import type { RawCatalog } from "../../src/shared/catalog.ts";
import { diagnose } from "../../src/shared/diagnostics-engine.ts";
import { NON_PARAMETER_NAMES } from "../../src/shared/meta.ts";
import { functionMarkdown, openDocLink } from "../../src/shared/features/docs.ts";
import { OPEN_FUNCTION_DOC_COMMAND } from "../../src/shared/features/hover-commands.ts";
import { FUNCTION_FOLDERS, functionGroups, functionKey, oneLiner } from "../../src/shared/function-library.ts";
import type { FunctionPageRef } from "../../src/shared/function-library.ts";
import { at, metaJson, utilPath } from "../helpers/script.ts";

const raw = JSON.parse(readFileSync(new URL("../../resources/catalog.json", import.meta.url), "utf8")) as RawCatalog;
const groups = functionGroups(raw.functions);
const catalog = createCatalog(raw);
const render = (page: FunctionPageRef) => functionDocsHtml({ groups, attribution: raw.attribution, page, nonce: "n", cspSource: "c" });

test("every catalog entry is in exactly one of the 16 folders", () => {
  assert.equal(FUNCTION_FOLDERS.length, 16);
  assert.equal(groups.length, 16);
  assert.equal(groups.reduce((sum, g) => sum + g.functions.length, 0), raw.functions.length);
  const keys = raw.functions.map(functionKey);
  assert.equal(new Set(keys).size, keys.length);
});

test("the top page links to every folder with its one-liner", () => {
  const { title, html } = render({});
  assert.equal(title, "Inbuilt Functions");
  for (const group of groups) {
    assert.ok(html.includes(`{&quot;folder&quot;:&quot;${group.folder}&quot;}`), group.folder);
    assert.ok(html.includes(group.summary), group.folder);
  }
});

test("a folder page links to every function in it and back to the top page", () => {
  const { title, html } = render({ folder: "Date" });
  assert.equal(title, "Date");
  for (const fn of groups.find((g) => g.folder === "Date")?.functions ?? []) assert.ok(html.includes(`{&quot;fn&quot;:&quot;${functionKey(fn)}&quot;}`), fn.name);
  assert.ok(html.includes('data-page="{}"'));
});

test("the top page can search every function, and a folder its own", () => {
  assert.equal(render({}).html.match(/<tr data-search=/g)?.length, raw.functions.length);
  assert.match(render({}).html, /<div id="results" hidden>/);
  const { html } = render({ folder: "Date" });
  assert.match(html, /<tr data-search="adddays /);
  assert.doesNotMatch(html, /<tr data-search="strtofloat /);
  const script = /<script nonce="n">([\s\S]*)<\/script>/.exec(html)?.[1] ?? "";
  assert.doesNotThrow(() => new Function(script));
});

test("a function page shows syntax, examples, warnings and links back", () => {
  const { title, html } = render({ fn: "globaldictset" });
  assert.equal(title, "globaldictset");
  for (const heading of ["Syntax", "Parameters", "Returns", "Rules", "Check this", "Examples"]) assert.ok(html.includes(`<h2>${heading}</h2>`), heading);
  assert.ok(html.includes("may be wrong"));
  assert.ok(html.includes("Session and Global Storage"));
  assert.equal(render({ fn: "getdate (for bmql)" }).title, "getdate (for bmql)");
});

test("text from the catalog is escaped, and an unknown page shows the top page", () => {
  assert.ok(render({ fn: "html" }).html.includes("&lt;b&gt;Tom &amp; Co&lt;/b&gt;"));
  assert.equal(render({ fn: "nope" }).title, "Inbuilt Functions");
  assert.equal(render({ folder: "<script>" }).title, "Inbuilt Functions");
});

test("the hover shows up to three examples, the rules and what may be wrong", () => {
  for (const name of ["adddays", "strtojavadate", "calculatedeltabom", "urldatabypostasync"]) {
    const fn = catalog.lookup(name);
    assert.ok(fn);
    const markdown = functionMarkdown(fn);
    assert.match(markdown, /\*\*Examples?\*\*/, name);
    assert.ok((markdown.match(/```bml/g) ?? []).length <= 4, name);
  }
  const strtodate = catalog.lookup("strtodate");
  assert.ok(strtodate);
  assert.match(functionMarkdown(strtodate), /\*\*Check this\*\*[\s\S]*2008/);
  assert.ok(openDocLink(strtodate).includes(`:${OPEN_FUNCTION_DOC_COMMAND}?${encodeURIComponent('[{"fn":"strtodate"}]')}`));
});

test("hovering an array type, a statement or either form of getdate shows its own examples", () => {
  const hover = (code: string): string => {
    const { ctx, offset } = at({ path: utilPath("caller"), code, meta: metaJson("caller") });
    return hoverAt(ctx, offset)?.markdown ?? "";
  };
  const pageLink = (key: string): string => encodeURIComponent(JSON.stringify([{ fn: key }])).replace(/[()]/g, (c) => `%${c.charCodeAt(0).toString(16)}`);
  const array = hover("a = str|ing[3];\n");
  assert.ok(array.includes(pageLink("string[n]")) && array.includes("**Example"));
  assert.ok(hover("a = inte|ger[]{1, 2};\n").includes(pageLink("integer[n]")));
  assert.ok(hover("a = inte|ger[2][3];\n").includes(pageLink("integer[n][n]")));
  assert.ok(hover('x = get|date(r, "StartDate");\n').includes(pageLink("getdate (for bmql)")));
  assert.ok(hover("x = get|date();\n").includes(pageLink("getdate")));
  assert.equal(hover('date = split("a,b", ",");\nx = da|te[0];\n'), "");
  assert.match(hover("i|f (true) {\n\tx = 1;\n}\n"), /if \(condition\)/);
});

test("oneLiner returns the first sentence, shortened when long", () => {
  assert.equal(oneLiner("Adds days. More text."), "Adds days.");
  assert.equal(oneLiner("x".repeat(200)).length, 160);
});

test("Oracle's constants are never reported as undefined or added as parameters", () => {
  for (const fn of raw.functions.filter((f) => f.category === "Constants" || /^j?NaN$/.test(f.name))) assert.ok(NON_PARAMETER_NAMES.has(fn.name.startsWith("BM_UNCHANGED_") ? `$${fn.name.toLowerCase()}$` : fn.name.toLowerCase()), fn.name);
  const { ctx } = at({ path: utilPath("caller"), code: "counts = integer[]{$BM_UNCHANGED_NUM$, 21};\nif (counts[0] == jNaN) {\n\tprint(BM_REASON_STATUS_PENDING);\n}\nreturn makeurlparam({'a': \"1\"});|\n", meta: metaJson("caller") });
  assert.deepEqual(diagnose(ctx).filter((d) => d.severity === "error"), []);
});

test("constants complete without parentheses and hover with their dollar signs", () => {
  const script = (code: string) => at({ path: utilPath("caller"), code, meta: metaJson("caller") });
  const complete = script("x = BM|;\n");
  const inserted = new Map(completionsAt(complete.ctx, complete.offset).map((i) => [i.label, i.insertText]));
  assert.equal(inserted.get("BM_UNCHANGED_NUM"), "\\$BM_UNCHANGED_NUM\\$");
  assert.equal(inserted.get("jNaN"), "jNaN");
  const hovered = script("a = integer[]{$BM_UNCH|ANGED_NUM$, 21};\n");
  assert.match(hoverAt(hovered.ctx, hovered.offset)?.markdown ?? "", /BM%5FUNCHANGED|BM_UNCHANGED_NUM/);
  const bare = script("a = BM_UNCHANGED_NUM;|\nreturn a;\n");
  assert.ok(diagnose(bare.ctx).some((d) => d.code === "undefined-variable"));
});
