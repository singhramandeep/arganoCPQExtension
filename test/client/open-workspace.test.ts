import assert from "node:assert/strict";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, test } from "node:test";
import { env, output, read, reset, seen, write } from "../helpers/vscode-stub.ts";
import type { ScriptDetails } from "../../src/client/webviews/script-details-html.ts";
import { parseMeta } from "../../src/shared/meta.ts";
import { regenerateMetaText } from "../../src/shared/meta-actions.ts";
import { categoryOfFile, workspaceScriptOf } from "../../src/shared/open-workspace.ts";

const { collectScripts } = await import("../../src/client/script-files.ts");
const { copyToOpenWorkspace, ensureDescriptionFile, metadataFor, readCopy, resetCopy, scriptFilesIn, serverScriptsOf } = await import("../../src/client/open-workspace.ts");
const { askForRule, copyScripts, restOfRule, sayRuleIsUnknown } = await import("../../src/client/rule-copies.ts");
const { editRule } = await import("../../src/client/script-details.ts");
const { downloadedLibraryOf } = await import("../../src/client/local-libraries.ts");
const { attributesHint, detailsHtml, detailsTabHtml } = await import("../../src/client/webviews/script-details-html.ts");
const { editableTargetOf, workspaceTargetOf } = await import("../../src/client/workspace-target.ts");

const RULE = ["Commerce Process", "Alpha Quotes", "Access Rule Action", "Check.bml"];
const CODE = 'if (status_t == "x") {\n  return util.trimAll(oddName);\n}\nreturn "";\n';
const at = (area: string, segments: readonly string[]): string => join(env, area, ...segments);
const source = (segments: string[], code = CODE) => ({ root: env, segments, code, location: segments.join(" : "), added: "2026-01-02", modified: "2026-02-03" });

beforeEach(() => {
  reset();
  write("all-code/all-code-index.json", JSON.stringify({ processes: { "Alpha Quotes": "alpha", "Beta Quotes": "beta" }, files: { [RULE.join("/")]: { location: RULE.join(" : "), added: "2026-01-02", modified: "2026-06-06" } } }));
  write(`all-code/${RULE.join("/")}`, CODE);
  write("metadata/alpha/attributes.json", JSON.stringify({ processVarName: "alpha", transactionVarName: "transaction", transactionLineVarName: "transactionLine", transaction: [{ variableName: "status_t", label: "Status", dataType: "Text" }], transactionLine: [] }));
});

test("a commerce copy lies in the same folders, with its CPQ version and its metadata", async () => {
  const path = await copyToOpenWorkspace(source(RULE), output);
  assert.equal(read(`open-workspace/${RULE.join("/")}`), CODE);
  const { meta } = parseMeta(read("open-workspace/Commerce Process/Alpha Quotes/Access Rule Action/Check-meta.json"));
  assert.deepEqual([meta?.mainDocAttributes, meta?.libraryFunctions, meta?.namesFromCpq], [["status_t"], ["util.trimAll"], ["oddName"]]);
  assert.deepEqual(readCopy(path)?.state, { edited: false, changedInCpq: false });
  assert.equal(editableTargetOf(path)?.process, "alpha");
  assert.equal(editableTargetOf(at("all-code", RULE)), null, "a read-only file has no metadata to change");
});

test("a second Edit keeps the user's copy", async () => {
  const path = await copyToOpenWorkspace(source(RULE), output);
  write(`open-workspace/${RULE.join("/")}`, "return 5;");
  assert.equal(await copyToOpenWorkspace(source(RULE), output), path);
  assert.equal(read(`open-workspace/${RULE.join("/")}`), "return 5;");
  assert.equal(readCopy(path)?.state.edited, true);
});

test("Reset takes the new CPQ version and keeps the description", async () => {
  const path = await copyToOpenWorkspace(source(RULE), output);
  const metaFile = "open-workspace/Commerce Process/Alpha Quotes/Access Rule Action/Check-meta.json";
  write(metaFile, read(metaFile).replace('"description": ""', '"description": "Mine"'));
  write(`open-workspace/${RULE.join("/")}`, "return 5;");
  write(`all-code/${RULE.join("/")}`, "return newName;");
  assert.deepEqual(readCopy(path)?.state, { edited: true, changedInCpq: true });
  await resetCopy(path, output);
  assert.equal(read(`open-workspace/${RULE.join("/")}`), "return newName;");
  assert.deepEqual(readCopy(path)?.state, { edited: false, changedInCpq: false });
  assert.equal(readCopy(path)?.origin.modified, "2026-06-06", "the date of the new version");
  const { meta } = parseMeta(read(metaFile));
  assert.deepEqual([meta?.description, meta?.namesFromCpq], ["Mine", ["newName"]]);
});

test("another rule at the path of a copy is never its CPQ version", async () => {
  const path = await copyToOpenWorkspace(source(RULE), output);
  write("all-code/all-code-index.json", JSON.stringify({ processes: {}, files: { [RULE.join("/")]: { location: RULE.join(" : "), added: "2025-12-12", modified: "2025-12-12" } } }));
  write(`all-code/${RULE.join("/")}`, "return otherRule;");
  write(`open-workspace/${RULE.join("/")}`, "return 5;");
  assert.deepEqual(readCopy(path)?.state, { edited: true, changedInCpq: false });
  await resetCopy(path, output);
  assert.equal(read(`open-workspace/${RULE.join("/")}`), CODE);
});

test("metadata of a copy made again still has the names from CPQ, not those of the user", () => {
  const text = regenerateMetaText(null, 'return oddName + myTypo;', "commerce", "Check", undefined, CODE);
  assert.deepEqual(parseMeta(text).meta?.namesFromCpq, ["oddName"]);
});

test("Generate / Update Metadata keeps the names from CPQ", async () => {
  await copyToOpenWorkspace(source(RULE), output);
  const text = read("open-workspace/Commerce Process/Alpha Quotes/Access Rule Action/Check-meta.json");
  assert.deepEqual(parseMeta(regenerateMetaText(text, CODE, "commerce", "Check")).meta?.namesFromCpq, ["oddName"]);
});

test("a configuration copy has the names of its code, and one without the file gets it later", async () => {
  const segments = ["Configuration Price Amount", "allEquipment", "Price.bml"];
  const path = await copyToOpenWorkspace(source(segments), output);
  const metaPath = path.replace(".bml", "-meta.json");
  assert.deepEqual(parseMeta(readFileSync(metaPath, "utf8")).meta?.configAttributes, ["oddName", "status_t"]);
  assert.equal(workspaceTargetOf(path), null, "the checks do not read it");
  rmSync(metaPath);
  await ensureDescriptionFile(path);
  assert.equal(existsSync(metaPath), true);
});

test("a downloaded library is found by its name in its own process", () => {
  const library = (process: string, name: string): string | null => downloadedLibraryOf(workspaceScriptOf(at("all-code", ["Commerce Library Function", process, "Transaction", `${name}.bml`]))!);
  const file = write("commerceAndDocuments/processDefinition/alpha/transaction/libraries/total/total.bml", "return 1;");
  assert.equal(library("Alpha Quotes", "Total")?.toLowerCase(), file.toLowerCase());
  assert.equal(library("Beta Quotes", "total"), null);
  assert.equal(library("Unknown", "total"), null);
  const util = write("developerTools/bmlLibrary/trimAll/trimAll.bml", "return 1;");
  assert.equal(downloadedLibraryOf(workspaceScriptOf(at("all-code", ["Util Library Function", "trimAll.bml"]))!)?.toLowerCase(), util.toLowerCase());
  assert.equal(downloadedLibraryOf(workspaceScriptOf(at("all-code", RULE))!), null, "a rule is no library");
});

test("Analyze Code counts a rule once, and no library a second time", async () => {
  write("commerceAndDocuments/processDefinition/alpha/transaction/libraries/total/total.bml", "return 1;");
  write("all-code/Commerce Library Function/Alpha Quotes/Transaction/total.bml", "return 1;");
  await copyToOpenWorkspace(source(RULE), output);
  const selected = new Set(["alpha"]);
  assert.deepEqual(serverScriptsOf(env, selected).map((s) => [s.path.includes("open-workspace"), s.process]), [[true, "alpha"]]);
  assert.equal(collectScripts(env, selected).length, 2);
  assert.equal(scriptFilesIn(join(env, "all-code")).length, 2);
});

const details = (status: ScriptDetails["status"], segments: string[] = RULE, dates = "2026-01-02"): ScriptDetails =>
  ({ name: "<Check>", category: categoryOfFile(segments), origin: { location: dates && "A : <b>", added: dates, modified: dates }, status, cpqType: null, restOfRule: 0 });

test("the details say what the script is and offer only what fits", () => {
  const readOnly = detailsHtml(details({ kind: "readOnly", next: "edit" }));
  assert.match(readOnly, /Read-only copy from CPQ/);
  assert.match(readOnly, /<dt>Category<\/dt><dd>Commerce<\/dd><dt>Process<\/dt><dd>Alpha Quotes<\/dd><dt>Script type<\/dt><dd>Access Rule &gt; Access Rule Action<\/dd><dt>CPQ path<\/dt><dd>A : &lt;b&gt;<\/dd>/);
  const actions = (html: string): string[] => [...html.matchAll(/data-details="(\w+)"/g)].map((m) => m[1]);
  assert.deepEqual(actions(readOnly), ["copy", "edit", "review", "document"]);
  const copy = detailsHtml(details({ kind: "copy", state: { edited: true, changedInCpq: true }, isInCpq: true }));
  assert.deepEqual(actions(copy), ["copy", "showChanges", "reset", "describe", "review", "document", "changeType"]);
  assert.match(copy, /Changed in CPQ since you copied it/);
  assert.deepEqual(actions(detailsHtml(details({ kind: "copy", state: null, isInCpq: true }))), ["copy", "describe", "review", "document", "changeType"]);
  assert.match(detailsHtml(details({ kind: "readOnly", next: "edit" }, RULE, "")), /Run Step 2: Get All Code again to see the dates/);
});

/** A rule in All Code with a condition and two actions, and another rule beside it. */
function wholeRule(): { condition: string[]; action: string[]; second: string[] } {
  const [process, name] = RULE;
  const condition = [process, name, "Access Rule Condition", "Check.bml"];
  const second = [process, name, "Access Rule Action", "Check (duplicate).bml"];
  const files = [RULE, condition, second, [process, name, "Access Rule Action", "Other.bml"], [process, name, "Validations", "Check.bml"]];
  write("all-code/all-code-index.json", JSON.stringify({ processes: { [name]: "alpha" }, files: Object.fromEntries(files.map((file) => [file.join("/"), { location: file.join(" : "), added: "2026-01-02", modified: "2026-02-03" }])) }));
  for (const file of files) write(`all-code/${file.join("/")}`, `return "${file[2]}";`);
  return { condition, action: RULE, second };
}
const isCopied = (segments: string[]): boolean => existsSync(at("open-workspace", segments));

test("editing a script of a rule asks for the script or the whole rule, and only when there is a choice", async () => {
  const { condition, action, second } = wholeRule();
  seen.pick = "This script only";
  assert.deepEqual(await askForRule(env, action, false), []);
  seen.pick = "Whole rule: Check (3 scripts)";
  assert.deepEqual(await askForRule(env, action, false), [condition, second], "the condition first, and no script of another rule");
  seen.pick = undefined;
  assert.equal(await askForRule(env, action, false), null, "the question was closed");
  assert.deepEqual(await askForRule(env, [...RULE.slice(0, 3), "Other.bml"], false), [], "a rule with one script has no question");
  assert.deepEqual(await askForRule(env, ["Util Library Function", "Rate.bml"], false), []);
});

test("copying a rule never touches a copy that is there", async () => {
  const { condition, action, second } = wholeRule();
  await copyToOpenWorkspace(source(action), output);
  write(`open-workspace/${action.join("/")}`, "return mine;");
  assert.deepEqual(restOfRule(env, action), [condition, second]);
  assert.deepEqual(await copyScripts(env, [condition, action, second], output), { copied: 2, kept: 1, missing: 0 });
  assert.equal(read(`open-workspace/${action.join("/")}`), "return mine;");
  assert.equal(read(`open-workspace/${condition.join("/")}`), 'return "Access Rule Condition";');
  assert.equal(readCopy(at("open-workspace", condition))?.origin.location, condition.join(" : "));
  assert.deepEqual(restOfRule(env, action), []);
});

test("the folder of a rule copies all its scripts and opens the first", async () => {
  const { condition, action, second } = wholeRule();
  await editRule(env, [condition, action, second], output);
  assert.ok([condition, action, second].every(isCopied));
  assert.ok(seen.messages.includes("Copied 3 scripts to the Open Workspace."), seen.messages.join());
  await editRule(env, [condition, action, second], output);
  assert.ok(seen.messages.includes("Nothing was copied. 3 were already in the Open Workspace and did not change."), seen.messages.join());
  const opened = seen.commands.filter(([id]) => id === "argano.bml.openExplorerScript").map(([, uri]) => join((uri as { fsPath: string }).fsPath));
  assert.deepEqual(opened, [at("open-workspace", condition), at("open-workspace", condition)]);
});

test("a search result whose rule is not in All Code says how to get whole rules", () => {
  const { action } = wholeRule();
  sayRuleIsUnknown(env, action);
  sayRuleIsUnknown(env, ["Util Library Function", "Rate.bml"]);
  assert.deepEqual(seen.messages, []);
  sayRuleIsUnknown(env, [...RULE.slice(0, 3), "Unknown.bml"]);
  assert.match(seen.messages[0], /^Copied this script only.*Get All Code/);
});

test("a copy offers the rest of its rule while scripts are missing", () => {
  const status = { kind: "readOnly", next: "openCopy" } as const;
  assert.match(detailsHtml({ ...details(status), restOfRule: 2 }), /data-details="copyRest">Copy Rest of Rule \(2\)</);
  assert.doesNotMatch(detailsHtml(details(status)), /copyRest/);
});

test("the page of a read-only script lists its metadata and says when attributes are missing", async () => {
  const { meta, attributesKnown } = await metadataFor(workspaceTargetOf(at("all-code", RULE))!, CODE, output);
  assert.equal(attributesKnown, true);
  const commerce = categoryOfFile(RULE);
  assert.equal(attributesHint(commerce, "alpha", true), "");
  assert.match(attributesHint(commerce, "alpha", false), /Fetch Commerce Attributes/);
  assert.match(attributesHint(commerce, null, false), /Step 2: Get All Code/);
  const html = detailsTabHtml({ details: details({ kind: "readOnly", next: "edit" }), metadata: { meta, hint: "" }, description: "" });
  assert.match(html, /Header attributes[\s\S]*status_t[\s\S]*Libraries[\s\S]*util\.trimAll[\s\S]*Names from CPQ[\s\S]*oddName/);
  assert.doesNotMatch(html, /<input|<Check>/);
  assert.equal(seen.messages.length, 0);
});
