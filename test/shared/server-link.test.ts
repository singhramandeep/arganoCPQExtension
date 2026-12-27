// The link that opens a library's page on the CPQ server: its address and what is shown when there is none.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { Environment } from "../../src/shared/environments.ts";
import { scriptTargetOf } from "../../src/shared/pathing.ts";
import type { ScriptTarget } from "../../src/shared/pathing.ts";
import { afterDownload, afterResult, serverPresence } from "../../src/shared/script-status.ts";
import type { ActionResult } from "../../src/shared/script-status.ts";
import { serverLink, serverPageUrl } from "../../src/shared/server-link.ts";

const process = { processVarName: "oraclecpqo", transactionVarName: "transaction", transactionLineVarName: "transactionLine" };
const environment = (change: Partial<Environment> = {}): Environment => ({ name: "DEV", type: "non-prod", url: "https://dev.example.com", username: "u", commerceProcesses: [process], ...change });
const util = scriptTargetOf("/ws/Acme/DEV/developerTools/bmlLibrary/splitText/splitText.bml")!;
const commerce = scriptTargetOf("/ws/Acme/DEV/commerceAndDocuments/processDefinition/oraclecpqo/transaction/libraries/tax_c/tax_c-meta.json")!;

test("each platform and kind has its own address", () => {
  const fusion = environment({ platform: "fusion" });
  assert.equal(serverPageUrl(fusion, util), "https://dev.example.com/fscmUI/redwood/cx-cpq/application/container/bml/bml-edit?mode=edit&name=splitText");
  assert.equal(serverPageUrl(fusion, commerce), "https://dev.example.com/fscmUI/redwood/cx-cpq/application/container/bml/bml-edit?document=transaction&mode=edit&name=tax_c&process=oraclecpqo&type=commerce");
  assert.equal(serverPageUrl(environment(), util), "https://dev.example.com/cpq/redwood/vp/cx-cpq/application/container/bml/bml-edit?mode=edit&name=splitText");
  assert.equal(serverPageUrl(environment(), commerce), "https://dev.example.com/cpq/redwood/vp/cx-cpq/application/container/bml/bml-edit?document=transaction&mode=edit&name=tax_c&process=oraclecpqo&type=commerce");
});

test("the main document name comes from the process settings, and only the site of the saved URL is used", () => {
  const named = environment({ url: "https://dev.example.com/some/page/", commerceProcesses: [{ ...process, transactionVarName: "quote" }] });
  assert.match(serverPageUrl(named, commerce)!, /^https:\/\/dev\.example\.com\/cpq\/.*\?document=quote&/);
  const otherCase = environment({ commerceProcesses: [{ ...process, processVarName: "OracleCpqo", transactionVarName: "quote" }] });
  assert.match(serverPageUrl(otherCase, commerce)!, /document=quote&/, "process names match whatever the case, as everywhere else");
  assert.match(serverPageUrl(environment({ commerceProcesses: undefined }), commerce)!, /document=transaction/);
});

test("names are encoded, and an address that is not secure gives no link", () => {
  const odd: ScriptTarget = { ...util, varName: "a&b c" };
  assert.match(serverPageUrl(environment(), odd)!, /name=a%26b%20c$/);
  for (const url of ["http://dev.example.com", "javascript:alert(1)", "not a url"]) assert.equal(serverPageUrl(environment({ url }), util), null, url);
});

test("a script counts as on CPQ after a download, Save or Deploy, also after a local change", () => {
  const result = (action: ActionResult["action"], passed = true): ActionResult => ({ action, passed, hashes: ["h"], at: "2026-12-24T10:00:00Z", envName: "DEV" });
  assert.equal(serverPresence(afterDownload("other", "2026-12-24T10:00:00Z", "DEV"), true), "present");
  assert.equal(serverPresence(afterResult(undefined, result("save")), true), "present");
  assert.equal(serverPresence(afterResult(undefined, result("deploy")), true), "present");
  assert.equal(serverPresence(afterResult(undefined, result("validate")), true), "absent");
  assert.equal(serverPresence(afterResult(undefined, result("save", false)), true), "absent");
  assert.equal(serverPresence(undefined, true), "absent");
  assert.equal(serverPresence(undefined, false), "unknown");
  // What 0.1.95 and earlier stored for a script that was only validated is no proof that CPQ has it.
  const old = { version: 2 as const, envName: "DEV", server: { hash: "", at: "2026-12-24T10:00:00Z", from: "download" as const } };
  assert.equal(serverPresence(old, true), "unknown");
});

test("the link names the environment and production; without a link it says why", () => {
  assert.deepEqual(serverLink(environment(), util, "present"), { url: serverPageUrl(environment(), util), label: "Open on CPQ Server (DEV)" });
  assert.equal((serverLink(environment({ name: "LIVE", type: "prod" }), util, "present") as { label: string }).label, "Open on CPQ Server (LIVE, production)");
  assert.match((serverLink(environment(), util, "absent") as { reason: string }).reason, /Not on CPQ yet.*Save or deploy/);
  assert.match((serverLink(environment(), util, "unknown") as { reason: string }).reason, /Not known.*Step 1: Download Code/);
  assert.match((serverLink(environment({ url: "http://dev.example.com" }), util, "present") as { reason: string }).reason, /https/);
});

test("the command is in the right-click menus of files and of scripts in the Argano CPQ Explorer", () => {
  const { menus } = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8")).contributes as { menus: Record<string, { command?: string; when?: string }[]> };
  const when = (menu: string): string => menus[menu].find((m) => m.command === "argano.bml.openOnServer")?.when ?? "";
  assert.match(when("argano.bml.contextMenu"), /resourceExtname == \.bml/);
  assert.match(when("view/item/context"), /viewItem =~ \/\^bml\(Util\)\?Script\//);
  assert.equal(when("commandPalette"), "editorLangId == bml");
});
