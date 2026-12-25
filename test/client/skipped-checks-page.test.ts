// The page of "BML: Show Skipped Checks".
import { test } from "node:test";
import assert from "node:assert/strict";
import { skippedChecksHtml } from "../../src/client/webviews/skipped-checks-html.ts";
import type { EnvironmentType } from "../../src/shared/environments.ts";
import type { IgnoredWarning, SkippedChecks } from "../../src/shared/skipped-checks.ts";

const warning = (extra: Partial<IgnoredWarning> = {}): IgnoredWarning => ({ path: "developerTools/bmlLibrary/calc/calc.bml", line: 3, text: 'print "<b>";', rule: "print-statement", isLeftOut: false, mark: null, ...extra });
const pageOf = (checks: Partial<SkippedChecks>, type: EnvironmentType = "non-prod"): string =>
  skippedChecksHtml({ checks: { ignoredWarnings: [], unverifiedVariables: [], turnedOff: [], ...checks }, place: { customer: "Acme", environment: "DEV", type }, nonce: "n", cspSource: "c" });
const sections = (html: string): string[] => html.split('<section class="part">').slice(1);

test("section titles show the number of rows", () => {
  const [ignored, unverified] = sections(pageOf({ ignoredWarnings: [warning(), warning({ line: 9 })], unverifiedVariables: [{ path: "scratch.bml", line: 1, text: "x = y;", names: ["y"], isLeftOut: false }] }));
  assert.match(ignored, /<h2>Ignored warnings \(2\)<\/h2>/);
  assert.match(unverified, /<h2>Unverified variables \(1\)<\/h2>/);
});

test("an empty section says that nothing was found", () => {
  const [ignored, unverified] = sections(pageOf({}));
  assert.match(ignored, /<h2>Ignored warnings \(0\)<\/h2><p class="soft">No ignored warnings were found in this environment\.<\/p>/);
  assert.match(unverified, /<h2>Unverified variables \(0\)<\/h2><p class="soft">No unverified variables were found in this environment\.<\/p>/);
  assert.doesNotMatch(ignored + unverified, /<table>/);
});

test("a row shows the script, line, rule or names and the escaped text of the line, and knows where to go", () => {
  const html = pageOf({ ignoredWarnings: [warning()], unverifiedVariables: [{ path: 'a"b.bml', line: 7, text: "x = y + <z>;", names: ["y", "z"], isLeftOut: true }] });
  const [ignored, unverified] = sections(html);
  assert.match(ignored, /<tr data-path="developerTools\/bmlLibrary\/calc\/calc\.bml" data-line="3" data-text="print &quot;&lt;b&gt;&quot;;" data-rule="print-statement"><td><a href="#">util\.calc<\/a><\/td><td>3<\/td><td><code>print-statement<\/code><\/td><td><code>print &quot;&lt;b&gt;&quot;;<\/code><\/td>/);
  assert.match(unverified, /<tr data-path="a&quot;b\.bml" data-line="7" data-text="x = y \+ &lt;z&gt;;">.*<td><code>y<\/code>, <code>z<\/code><\/td><td><code>x = y \+ &lt;z&gt;;<\/code><\/td><td>Left out of the checks<\/td>/);
});

test("the notes say in words what is no longer needed, unknown or left out", () => {
  const [ignored] = sections(pageOf({ ignoredWarnings: [warning({ mark: "not-needed" }), warning({ mark: "unknown-rule", rule: "<i>", isLeftOut: true }), warning()] }));
  const notes = [...ignored.matchAll(/<td>([^]*?)<\/td><\/tr>/g)].map((m) => m[1].split("<td>").at(-2)?.replace("</td>", ""));
  assert.deepEqual(notes, ['<strong class="warning">No longer needed</strong>', '<strong class="warning">Unknown rule</strong>, left out of the checks', ""]);
  assert.match(ignored, /<code>&lt;i&gt;<\/code>/);
});

test("each row has one button that names its line, and a rules file row has none", () => {
  const html = pageOf({ ignoredWarnings: [warning()], unverifiedVariables: [{ path: "a.bml", line: 7, text: "x = y;", names: ["y"], isLeftOut: false }], turnedOff: [{ path: ".bmlrules.json", kind: "rule", what: "print-statement" }] });
  const [ignored, unverified, off] = sections(html);
  assert.match(ignored, /<button type="button" data-action="removeIgnore" aria-label="Remove from comment: print-statement, line 3">Remove from comment<\/button>/);
  assert.match(unverified, /<button type="button" data-action="verify" aria-label="Mark as verified: line 7">Mark as verified<\/button>/);
  assert.doesNotMatch(off, /<button/);
});

test("the last section lists what the rules files turn off", () => {
  const off = sections(pageOf({ turnedOff: [{ path: "../../.bmlrules.json", kind: "rule", what: "print-statement" }, { path: ".bmlrules.json", kind: "leftOut", what: "vendor/" }, { path: ".bmlrules.json", kind: "leftOut", what: "<a>.bml" }] }))[2];
  assert.match(off, /<h2>Turned off by rules files \(3\)<\/h2>/);
  assert.deepEqual([...off.matchAll(/<\/a><\/td><td>(\w+)<\/td><td><code>([^<]*)</g)].map((m) => [m[1], m[2]]), [["Rule", "print-statement"], ["Folder", "vendor/"], ["Script", "&lt;a&gt;.bml"]]);
  assert.match(sections(pageOf({}))[2], /No rules file turns off a rule or leaves out a script/);
});

test("the page is red for production and an empty one has only the Refresh button", () => {
  assert.match(pageOf({}, "prod"), /<header class="band prod">.*<h1>Skipped checks<\/h1><p>Acme \/ DEV, production, the live site</);
  assert.match(pageOf({}), /<header class="band">.*Acme \/ DEV, test environment</);
  assert.deepEqual([...pageOf({}).matchAll(/<button[^>]*>.*?<\/button>/g)].map((m) => m[0]), ['<button type="button" class="primary" id="refresh">Refresh</button>']);
});
