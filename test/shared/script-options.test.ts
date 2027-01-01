import { readFileSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { codeFacts, NOT_IN_PANEL, optionById, optionLabel, SCRIPT_OPTIONS, shownTab, tabsOf, tabTitle, whyNot } from "../../src/shared/script-options.ts";
import type { ScriptFacts } from "../../src/shared/script-options.ts";

const { contributes } = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8")) as {
  contributes: { commands: { command: string }[]; menus: Record<string, { command?: string; when?: string }[]> };
};
const NO_CODE = codeFacts("x = 1; return x;", null);
const facts = (over: Partial<ScriptFacts> = {}): ScriptFacts => ({ area: "library", kind: "util", isUnselected: false, isLeftOut: false, isReadOnlySite: false, access: { site: null, permissions: {} }, noServerPage: null, hasConflict: false, fetched: "same", code: NO_CODE, ...over });

test("every script option of the menus is in the panel, or on the list with the reason why not", () => {
  const { menus } = contributes;
  const isScriptRow = (when = ""): boolean => /bml\(Util\)\?Script|bmlUtilScript|bml\(\(Util\)\?Script|bmlAllCode(Script|Downloaded)|bmlWorkspace(Copy|New)|bmlSearchResult/.test(when);
  const offered = [...menus["argano.bml.contextMenu"], ...menus["view/item/context"].filter((e) => isScriptRow(e.when)), ...menus["editor/title"].filter((e) => e.when?.includes("editorLangId == bml"))];
  const ids = new Set(offered.flatMap(({ command }) => (command === undefined ? [] : [command.replace("argano.bml.", "")])));
  assert.ok(ids.size > 20);
  for (const id of ids) assert.ok(optionById(id) !== undefined || id in NOT_IN_PANEL, `${id} is in a menu of scripts: add it to SCRIPT_OPTIONS or NOT_IN_PANEL`);
});

test("every option is a command that exists, once", () => {
  const commands = new Set(contributes.commands.map((c) => c.command));
  for (const { id } of SCRIPT_OPTIONS) assert.ok(commands.has(`argano.bml.${id}`), id);
  assert.equal(new Set(SCRIPT_OPTIONS.map((o) => o.id)).size, SCRIPT_OPTIONS.length);
});

test("a script of the download has all tabs; one from All Code or the Open Workspace has them too, a search result three", () => {
  assert.equal(tabsOf("library").length, 6);
  for (const area of ["copy", "readOnly"] as const) assert.deepEqual(tabsOf(area).map((t) => tabTitle(t, area)), ["Details", "CPQ", "Code", "Review", "Document", "Versions"]);
  assert.deepEqual(tabsOf("result").map((t) => tabTitle(t, "result")), ["Details", "Code", "Review"]);
  assert.equal(shownTab("versions", "library"), "versions");
  assert.equal(shownTab("versions", "result"), "metadata");
});

test("code that is read-only cannot be changed, but can be reviewed", () => {
  const code = codeFacts("print(1);\ns = \"\"; s = s + \"a\"; return s;", 0);
  for (const area of ["readOnly", "result"] as const) {
    assert.match(whyNot("commentAllPrints", facts({ area, code })) ?? "", /read-only/);
    assert.equal(whyNot("reviewScript", facts({ area, code })), null);
  }
  assert.equal(whyNot("commentAllPrints", facts({ area: "copy", code })), null);
});

test("an option that has nothing to do says so, and one that has shows how much", () => {
  assert.equal(whyNot("commentAllPrints", facts()), "No print statements that can run.");
  assert.equal(whyNot("commentUnusedVariables", facts()), "No unused variables.");
  const code = codeFacts("print(1);\nprint(2);\nneverUsed = 1;\nreturn 3;", null);
  const label = (id: string): string => optionLabel(optionById(id) ?? assert.fail(id), facts({ code }));
  assert.equal(whyNot("commentAllPrints", facts({ code })), null);
  assert.equal(label("commentAllPrints"), "Comment All print Statements (2)");
  assert.equal(label("commentUnusedVariables"), "Comment Out Unused Variables (1)");
});

test("options at the cursor name the variable, and are grey without one", () => {
  const source = "total = 1;\nreturn total; //VERIFY_VARIABLE";
  const at = facts({ code: codeFacts(source, source.lastIndexOf("total") + 1) });
  const select = optionById("selectOccurrences") ?? assert.fail();
  assert.equal(optionLabel(select, at), "Select All Occurrences of total");
  assert.equal(whyNot("selectOccurrences", at), null);
  assert.equal(whyNot("markVariableVerified", at), null);
  assert.equal(at.code.cursor?.line, 2);
  assert.equal(whyNot("selectOccurrences", facts()), "Put the cursor on a variable.");
  assert.match(whyNot("markVariableVerified", facts()) ?? "", /VERIFY_VARIABLE/);
  assert.match(whyNot("convertSelectionToStringBuilder", facts()) ?? "", /cursor/);
});

test("what CPQ needs decides the options of the CPQ and Versions tabs", () => {
  const loose = facts({ area: "loose", kind: null, noServerPage: "No page." });
  for (const id of ["validateOnServer", "saveToServer", "deployToServer"]) {
    assert.match(whyNot(id, loose) ?? "", /Move the script/);
    assert.equal(whyNot(id, facts()), null);
  }
  assert.equal(whyNot("moveToLibrary", loose), null);
  assert.match(whyNot("moveToLibrary", facts()) ?? "", /already in a library/);
  assert.equal(whyNot("openOnServer", loose), "No page.");
  assert.equal(whyNot("getLatestFromServer", facts()), null);
  assert.match(whyNot("getLatestFromServer", facts({ kind: "commerce" })) ?? "", /Util/);
  assert.match(whyNot("revertToFetched", facts()) ?? "", /No changes/);
  assert.equal(whyNot("revertToFetched", facts({ fetched: "changed" })), null);
  assert.match(whyNot("compareWithFetched", facts({ fetched: "unknown" })) ?? "", /not known/);
  assert.match(whyNot("prePublishCheck", facts({ isLeftOut: true })) ?? "", /left out/);
  assert.equal(whyNot("leaveOutOfChecks", facts({ isLeftOut: true })), "Already left out.");
  assert.equal(whyNot("includeInChecks", facts()), "Already checked.");
});

test("a script of a process that is not selected can only be named and found", () => {
  for (const { id } of SCRIPT_OPTIONS) {
    const reason = whyNot(id, facts({ isUnselected: true }));
    if (id === "copyVariableName" || id === "revealScript") assert.equal(reason, null);
    else assert.match(reason ?? "", /not selected/);
  }
});

test("on a read-only environment Save and Deploy are grey with the reason, and Validate is not", () => {
  const readOnly = facts({ isReadOnlySite: true });
  for (const id of ["saveToServer", "deployToServer"]) assert.match(whyNot(id, readOnly) ?? "", /read-only/);
  assert.equal(whyNot("validateOnServer", readOnly), null);
});

test("what the administrator does not allow is grey with that reason", () => {
  const denied = facts({ access: { site: null, permissions: { deploy: "No deploy.", aiExtension: "No AI." } } });
  assert.equal(whyNot("deployToServer", denied), "No deploy.");
  assert.equal(whyNot("reviewScript", denied), "No AI.");
  for (const id of ["saveToServer", "validateOnServer", "copyVariableName"]) assert.equal(whyNot(id, denied), null, id);
  const noAccess = facts({ access: { site: "No access.", permissions: {} } });
  for (const id of ["validateOnServer", "getLatestFromServer", "saveToServer", "deployToServer"]) assert.equal(whyNot(id, noAccess), "No access.", id);
  assert.equal(whyNot("revealScript", noAccess), null);
  assert.match(whyNot("saveToServer", { ...noAccess, isReadOnlySite: true }) ?? "", /read-only/, "the mode comes first");
});
