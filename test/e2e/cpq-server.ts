// Checks of the commands that call CPQ, against a fake CPQ server on this computer. VS Code refuses real dialogs in
// tests, so the questions are answered in place of the user; everything else is the real extension and the real Explorer.

import assert from "node:assert/strict";
import { once } from "node:events";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { dirname, join } from "node:path";
import * as vscode from "vscode";
import { createZip, extractZip } from "../../src/shared/zip.ts";
import { FakeUsersSite } from "../helpers/fake-users-site.ts";
import { hasClipboard } from "./clipboard.ts";
import { usersChecks } from "./users-checks.ts";
import { clickInPage, clickRow, closeOtherLists, inWebview, isInPage, menuOfRow, mouseClickInPage, scrollExplorer, selectedRow, webviewPages, workbenchText } from "./webview-text.ts";

type Check = (name: string, run: () => Promise<void>) => Promise<void>;
type Until = <T>(description: string, probe: () => T | undefined | Promise<T | undefined>, timeoutMs?: number) => Promise<T>;

export const PASSWORD = "e2e-only";
const REST = "/rest/v18";
const LIBRARIES = "developerTools/bmlLibrary";
const RULE_PATH = "Commerce Process : Quote : Access Rule Action : Check";
const RULE_CODE = 'x = util.tax();\nif (oddName == "a") {\n  x = 2;\n}\nreturn x;\n';
/** Different in every run, because VS Code keeps the last deployment between runs. */
const FIRST_TASK = Math.floor(Date.now() / 1000);

export const libraryMeta = (name: string): string => JSON.stringify({ name, variableName: name, description: "From CPQ.", libraryFunctions: [], returnType: "String", parameters: [] });

/** A site that knows only `v18`. It refuses other versions with 404 and other passwords with 401, like CPQ. */
export class FakeCpq {
  readonly requests: string[] = [];
  readonly posts: { path: string; body: unknown }[] = [];
  /** Answers for companies, users and groups. */
  readonly people = new FakeUsersSite();
  code = 'return "one";\n';
  /** The code of the Util library `other`. */
  otherCode = 'return "other on CPQ";\n';
  /** Every request that reads code fails. */
  isDown = false;
  /** The second page of the global search fails. */
  searchFails = false;
  private readonly looks = new Map<number, number>();
  private readonly server = createServer((request, response) => void this.answer(request, response));

  async start(): Promise<string> {
    this.server.listen(0, "127.0.0.1");
    await once(this.server, "listening");
    return `http://localhost:${(this.server.address() as AddressInfo).port}`;
  }

  stop(): void {
    this.server.closeAllConnections();
    this.server.close();
  }

  private async answer(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const path = decodeURIComponent(request.url ?? "");
    this.requests.push(`${request.method} ${path}`);
    const chunks: Uint8Array[] = [];
    for await (const chunk of request) chunks.push(chunk as Uint8Array);
    const body = Buffer.concat(chunks);
    const send = (status: number, type: string, data: string | Uint8Array): void => void response.writeHead(status, { "content-type": type }).end(data);
    const json = (value: unknown, status = 200): void => send(status, "application/json", JSON.stringify(value));
    if (!path.startsWith(`${REST}/`)) return json({ message: "Not found" }, 404);
    const login = Buffer.from((request.headers.authorization ?? "").replace("Basic ", ""), "base64").toString();
    if (login !== `tester:${PASSWORD}`) return json({ message: "Unauthorized" }, 401);
    const route = path.slice(REST.length);
    if (/^\/(companies|groups)\b/.test(route)) {
      // It knows `v19` and needs the address as it was sent.
      const answer = await this.people.fetch(`http://localhost${(request.url ?? "").replace(REST, "/rest/v19")}`, { method: request.method, body: body.length > 0 ? body.toString() : undefined });
      return json(await answer.json(), answer.status);
    }
    if (route === "/adminMeta/actions/validate") return send(200, "application/zip", new Uint8Array(createZip([{ path: "validation.log", data: new TextEncoder().encode("No errors\n") }])));
    if (route === "/adminMeta/actions/forceSave") {
      const sent = extractZip(new Uint8Array(body.subarray(body.indexOf("PK\x03\x04"), body.lastIndexOf("\r\n--"))));
      this.posts.push({ path: route, body: null });
      this.otherCode = new TextDecoder().decode(sent.find(({ path: name }) => name.endsWith("/other.bml"))?.data);
      return send(200, "application/zip", new Uint8Array(createZip([{ path: "validation.log", data: new TextEncoder().encode("No errors\n") }])));
    }
    if (request.method === "POST") {
      this.posts.push({ path: route, body: JSON.parse(body.toString()) });
      return route === "/commerceProcessSetups/oraclecpqo/deploymentCenter/actions" ? json({ taskId: FIRST_TASK + this.posts.length }, 201) : json({}, 404);
    }
    if (route === "/migrationResources") return json({ items: [{ category: "COMMERCE", children: [{ variableName: "oraclecpqo", name: "Quote" }] }] });
    if (route === "/commerceProcesses/oraclecpqo/documents") return json({ items: [{ variableName: "transaction", type: { lookupCode: 0 } }, { variableName: "transactionLine", type: { lookupCode: 1 } }] });
    if (route.startsWith("/bml/scripts?")) {
      const offset = Number(/&offset=(\d+)/.exec(route)?.[1]);
      if (offset > 0 && this.searchFails) return json({ message: "Broken page" }, 500);
      const rule = "Configuration Recommended Item : allEquipment:vision:servers : Recommended Items Rule (SLA Parts)";
      const text = /\$contains:'([^']*)'/.exec(route)?.[1].toLowerCase() ?? "";
      const all = [{ path: rule, scriptText: this.code }, { path: rule, scriptText: "return 2;" }, { path: "Util Library Function : tax", scriptText: "return 3;" }, { path: RULE_PATH, scriptText: RULE_CODE, dateAdded: "2026-01-02", dateModified: "2026-02-03" }];
      const items = all.filter((item) => item.scriptText.toLowerCase().includes(text));
      return json({ items: items.slice(offset, offset + 2), hasMore: items.length > offset + 2 });
    }
    if (this.isDown) return json({ message: "Down" }, 503);
    if (route === "/bml/library/functions/other") return json({ ...(JSON.parse(libraryMeta("other")) as object), scriptText: this.otherCode });
    if (route === "/adminMeta") return send(200, "application/zip", this.download());
    if (route.startsWith("/tasks?")) return json({ items: Array.from({ length: 12 }, (_, i) => this.exportTask(i + 1)) });
    if (route.startsWith("/migrationTasks?")) return json({ items: [{ taskId: 501, description: "Package 1", status: "Successful", date: "2026-12-24T14:41:23Z", taskCategory: { value: 19, displayValue: "Migrate" }, categories: { items: [{ categoryLabel: "Commerce", status: "Successful" }] } }] });
    const ofExport = Number(/^\/tasks\/(\d{1,2})(\/files)?$/.exec(route)?.[1]);
    if (ofExport >= 1 && ofExport <= 12) return json(route.endsWith("/files") ? { items: [{ name: "run.log", type: "text/plain" }] } : this.exportTask(ofExport));
    if (route === "/tasks/12/files/run.log") return send(200, "text/plain", "12 rows exported\n");
    const taskId = Number(/^\/tasks\/(\d+)$/.exec(route)?.[1]);
    return taskId > FIRST_TASK ? json(this.deployment(taskId)) : json({ message: "Not found" }, 404);
  }

  private exportTask(id: number): object {
    return { id, name: `Export ${id}`, category: { lookupCode: "26", displayValue: "Data Table Export" }, status: "Completed", dateModified: `2026-12-${String(id).padStart(2, "0")}T10:00:00Z`, files: [{ name: "run.log", type: "text/plain" }] };
  }

  /** Waits in the queue at the first look, and is completed at the second one. */
  private deployment(id: number): object {
    const look = (this.looks.get(id) ?? 0) + 1;
    this.looks.set(id, look);
    return look === 1 ? { id, status: "Pending" } : { id, status: "Completed", executionTime: "2026-12-26T10:00:00Z", dateModified: "2026-12-26T10:06:00Z" };
  }

  private download(): Uint8Array<ArrayBuffer> {
    const files = { tax: this.code, other: this.otherCode };
    const entries = Object.entries(files).flatMap(([name, code]) => [[`${LIBRARIES}/${name}/${name}.bml`, code], [`${LIBRARIES}/${name}/${name}-meta.json`, libraryMeta(name)]]);
    return new Uint8Array(createZip(entries.map(([path, text]) => ({ path, data: new TextEncoder().encode(text) }))));
  }
}

const titleOf = (button: unknown): string => (typeof button === "string" ? button : ((button as { title?: string } | undefined)?.title ?? ""));

/** Answers the questions of the extension from `answers`, in order, and keeps every message. */
export function answerDialogs() {
  const { showWarningMessage, showInformationMessage, showErrorMessage } = vscode.window;
  const said = { messages: [] as string[], questions: [] as string[], answers: [] as (string | Promise<string>)[] };
  const say = async (text: string, ...rest: unknown[]): Promise<unknown> => {
    said.messages.push(text);
    // The tip at the start comes at any moment, and must not take the answer to another question.
    if (text.startsWith("Oracle CPQ BML Workbench: download an environment")) return undefined;
    const buttons = rest.flat().filter((r) => titleOf(r) !== "");
    if (buttons.length === 0) return undefined;
    said.questions.push(text);
    const answer = await said.answers.shift();
    return buttons.find((b) => titleOf(b) === answer);
  };
  Object.assign(vscode.window, { showWarningMessage: say, showInformationMessage: say, showErrorMessage: say });
  return { said, restore: () => void Object.assign(vscode.window, { showWarningMessage, showInformationMessage, showErrorMessage }) };
}

const run = (command: string, ...args: unknown[]): Thenable<unknown> => vscode.commands.executeCommand(command, ...args);

export async function cpqServerChecks(root: string, check: Check, until: Until, report: (line: string) => void): Promise<void> {
  const cpq = new FakeCpq();
  const url = await cpq.start();
  const bml = vscode.workspace.getConfiguration("argano.bml");
  const environment = { name: "site", type: "non-prod", url, username: "tester", commerceProcesses: [{ processVarName: "oraclecpqo", transactionVarName: "transaction", transactionLineVarName: "transactionLine", isDefault: true }] };
  const setEnvironment = (more: object): Thenable<void> => bml.update("customers", [{ name: "acme", environments: [{ ...environment, ...more }] }], vscode.ConfigurationTarget.Global);
  const savedVersion = (): number | undefined => vscode.workspace.getConfiguration("argano.bml").get<{ environments: { restVersion?: number }[] }[]>("customers")?.[0]?.environments[0]?.restVersion;
  const site = join(root, "acme/site");
  const script = (name: string): string => join(site, LIBRARIES, name, `${name}.bml`);
  const textOf = (path: string): string => readFileSync(path, "utf8");
  const put = (path: string, text: string): void => {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
  };
  const { said, restore } = answerDialogs();
  const row = { customerName: "acme", environmentName: "site", processVarName: "oraclecpqo" };
  try {
    for (const name of ["tax", "other"]) {
      put(script(name), 'return "local";\n');
      put(join(site, LIBRARIES, name, `${name}-meta.json`), libraryMeta(name));
    }
    put(join(site, "commerceAndDocuments/processDefinition/oraclecpqo/transaction/libraries/total/total.bml"), 'return "";\n');
    await setEnvironment({});

    await check("saving the connection finds the REST version of a site without v19, and shows it", async () => {
      await run("argano.bml.manageEnvironments", { customerName: "acme", environmentName: "site" });
      await until("the connection to be open for editing", async () => {
        if (await inWebview('[data-field="password"]', `doc.querySelector('[data-field="password"]').value = ${JSON.stringify(PASSWORD)}`)) return true;
        await inWebview('[data-action="editConnection"]', `doc.querySelector('[data-action="editConnection"]').click()`);
        return undefined;
      });
      // "site" is not a name from the list, so nothing is saved until the user chooses what it is. The password is entered again,
      // because a second click on Edit in the loop above can draw the form again.
      await clickInPage('[data-action="saveEnvironment"]');
      await new Promise((done) => setTimeout(done, 500));
      assert.equal(cpq.requests.length, 0);
      await inWebview('[data-field="tag"]', `const tag = doc.querySelector('[data-field="tag"]'); tag.value = "DEV"; tag.dispatchEvent(new Event("change", { bubbles: true })); doc.querySelector('[data-field="password"]').value = ${JSON.stringify(PASSWORD)}`);
      await until("the type of the tag", () => isInPage('[data-type-text]', `doc.querySelector('[data-type-text]').textContent === "non-prod"`));
      await clickInPage('[data-action="saveEnvironment"]');
      await until("the REST version in the settings", () => (savedVersion() === 18 ? true : undefined));
      await until("the REST version on the page", async () => ((await webviewPages()).some((p) => /REST version<\/\w+>\s*<\w+>v18</.test(p)) ? true : undefined));
      assert.deepEqual(cpq.requests.slice(0, 2), ["GET /rest/v19/migrationResources", "GET /rest/v18/migrationResources"]);
      await run("workbench.action.closeAllEditors");
    });

    await check("Get Latest from CPQ updates one library, and never replaces local changes without an answer", async () => {
      const tax = { kind: "script", path: script("tax") };
      said.answers.push("Use CPQ's");
      await run("argano.bml.getLatestFromServer", tax);
      assert.equal(textOf(tax.path), cpq.code);
      assert.equal(textOf(script("other")), 'return "local";\n', "the other library stays");

      cpq.code = 'return "two";\n';
      said.questions.length = 0;
      await run("argano.bml.getLatestFromServer", tax);
      assert.equal(textOf(tax.path), cpq.code);
      assert.deepEqual(said.questions, [], "no question without local changes");

      cpq.code = 'return "three";\n';
      put(tax.path, 'return "mine";\n');
      await until("VS Code to notice the change on disk", () => (vscode.workspace.textDocuments.some((d) => d.uri.scheme === "file" && d.uri.fsPath.endsWith("tax.bml") && !d.getText().includes("mine")) ? undefined : true));
      await run("argano.bml.getLatestFromServer", tax);
      await run("argano.bml.getLatestFromServer", tax);
      assert.equal(said.questions.length, 2, "without an answer the second time asks again");
      said.answers.push("Keep Mine");
      await run("argano.bml.getLatestFromServer", tax);
      assert.equal(said.questions.length, 3);
      assert.equal(textOf(tax.path), 'return "mine";\n');
      const input = vscode.window.tabGroups.activeTabGroup.activeTab?.input;
      assert.ok(input instanceof vscode.TabInputTextDiff, "a comparison is open");
      const sides = await Promise.all([input.original, input.modified].map((uri) => vscode.workspace.openTextDocument(uri)));
      assert.deepEqual(sides.map((d) => [d.uri.scheme, d.getText()]), [["argano-bml-cpq-version", cpq.code], ["file", 'return "mine";\n']]);
      await run("workbench.action.closeAllEditors");
    });

    await check("Download Code keeps local changes, and Save stops while a script has a conflict", async () => {
      await bml.update("ai.librarySummaries", "never", vscode.ConfigurationTarget.Global); // else a list of AI models waits for an answer
      const [mine, theirs] = [script("tax"), script("other")];
      assert.equal(await run("argano.bml.downloadEnvironment", { customer: "acme", environmentName: "site" }), true);
      assert.equal(textOf(mine), 'return "mine";\n', "kept: CPQ has the version of the last answer");
      assert.equal(textOf(theirs), 'return "local";\n', "a conflict: it was never fetched, and CPQ has other code");
      await run("argano.bml.downloadEnvironment", { customer: "acme", environmentName: "site" });
      assert.equal(textOf(theirs), 'return "local";\n', "the second download still replaces nothing");

      const posts = cpq.posts.length;
      await run("argano.bml.saveToServer", vscode.Uri.file(theirs));
      assert.match(said.messages.at(-1) ?? "", /Save.* stopped: somebody changed or deleted/);
      assert.equal(cpq.posts.length, posts, "nothing was sent");

      said.answers.push("Use CPQ's");
      await run("argano.bml.resolveConflicts", { kind: "script", path: theirs });
      assert.equal(textOf(theirs), 'return "other on CPQ";\n');
      await run("workbench.action.closeAllEditors");
    });

    await check("Save checks CPQ first: a colleague's change stops it every time, and a failed check sends nothing", async () => {
      const other = script("other");
      const change = async (text: string): Promise<void> => {
        put(other, text);
        await until("VS Code to notice the change on disk", async () => ((await vscode.workspace.openTextDocument(other)).getText() === text ? true : undefined));
      };
      const save = async (duringTheQuestion = (): void => undefined): Promise<string[]> => {
        const from = said.messages.length;
        let answer = (_: string): void => undefined;
        said.answers.push(new Promise<string>((resolve) => (answer = resolve)));
        const saving = run("argano.bml.saveToServer", vscode.Uri.file(other));
        await until("the question about validating", () => (said.messages.slice(from).some((text) => /validated/.test(text)) ? true : undefined));
        duringTheQuestion();
        answer("Continue Anyway");
        await saving;
        return said.messages.slice(from);
      };
      const posts = cpq.posts.length;
      const sent = (): number => cpq.posts.length - posts;
      const stopped = (messages: string[]): boolean => messages.some((text) => /stopped: somebody changed or deleted/.test(text));

      await change('return "mine";\n');
      assert.ok(stopped(await save(() => void (cpq.otherCode = 'return "colleague";\n'))), "a change during the questions is found");
      const from = said.messages.length;
      await run("argano.bml.saveToServer", vscode.Uri.file(other));
      assert.ok(stopped(said.messages.slice(from)), "the second Save is stopped too");
      assert.deepEqual([sent(), textOf(other), cpq.otherCode], [0, 'return "mine";\n', 'return "colleague";\n']);

      said.answers.push("Use CPQ's");
      await run("argano.bml.resolveConflicts", { kind: "script", path: other });
      await change('return "mine 2";\n');
      cpq.isDown = true;
      const failed = await save();
      cpq.isDown = false;
      assert.ok(failed.some((text) => text.startsWith("Could not check whether other changed")), failed.join("\n"));
      assert.equal(sent(), 0);

      const saved = await save();
      assert.deepEqual([sent(), cpq.otherCode], [1, 'return "mine 2";\n'], saved.join("\n"));
      cpq.posts.length = 0; // later checks count from none
      await run("workbench.action.closeAllEditors");
    });

    await check("Get All Code writes every page below all-code, and a failed page changes nothing", async () => {
      const row = { kind: "environment", customerName: "acme", environmentName: "site" };
      const servers = join(site, "all-code/Configuration Recommended Item/allEquipment/vision/servers");
      const rule = join(servers, "Recommended Items Rule (SLA Parts).bml");
      assert.equal(await run("argano.bml.getAllCode", row), true);
      assert.equal(textOf(rule), cpq.code);
      assert.equal(textOf(join(servers, "Recommended Items Rule (SLA Parts) (duplicate).bml")), "return 2;");
      assert.equal(textOf(join(site, "all-code/Util Library Function/tax.bml")), "return 3;");
      assert.equal(textOf(join(site, "all-code/all-code-paths.txt")), "Configuration Recommended Item : allEquipment:vision:servers : Recommended Items Rule (SLA Parts)\nUtil Library Function : tax\n".replace(/^/, `${RULE_PATH}\n`));

      put(rule, "return 9;");
      cpq.searchFails = true;
      said.answers.push("Replace");
      assert.equal(await run("argano.bml.getAllCode", row), false);
      assert.equal(textOf(rule), "return 9;");
      assert.match(said.messages.at(-1) ?? "", /No files were changed/);
      cpq.searchFails = false;

      const old = join(site, "all-code/Util Library Function/old.bml");
      put(old, "return 0;");
      said.answers.push("Replace");
      assert.equal(await run("argano.bml.getAllCode", row), true);
      assert.ok(!existsSync(old), "a second run creates the folder again");
      assert.equal(textOf(rule), cpq.code);

      rmSync(join(site, "all-code"), { recursive: true, maxRetries: 20, retryDelay: 100 });
      const both = await Promise.all([run("argano.bml.getAllCode", row), run("argano.bml.getAllCode", row)]);
      assert.deepEqual(both.sort(), [false, true], "two clicks give one run");
      assert.equal(textOf(rule), cpq.code);

      const asked = said.questions.length;
      await vscode.window.showTextDocument(vscode.Uri.file(rule));
      const requests = cpq.requests.length;
      await run("argano.bml.validateOnServer", vscode.Uri.file(rule));
      assert.match(said.messages.at(-1) ?? "", /cannot be sent to CPQ/);
      assert.equal(cpq.requests.length, requests);
      assert.ok(!said.questions.slice(asked).some((q) => /outside a Util library/.test(q)), "no message about the place of the file");
      await run("workbench.action.closeAllEditors");
    });

    await check("a script of All Code is read-only, and Edit makes a copy with metadata and changes", async () => {
      const segments = "Commerce Process/Quote/Access Rule Action/Check";
      const original = vscode.Uri.file(join(site, `all-code/${segments}.bml`));
      await run("argano.bml.openExplorerScript", original);
      await until("the details", () => isInPage('button[data-details="edit"]', "doc.body.textContent.includes('Access Rule > Access Rule Action')"));
      await run("workbench.action.focusActiveEditorGroup");
      await run("type", { text: "x" });
      assert.equal(vscode.window.activeTextEditor?.document.getText(), RULE_CODE, "typing changes nothing");
      assert.equal(vscode.window.activeTextEditor?.document.isDirty, false);

      await until("a click on Edit", () => inWebview('button[data-details="edit"]', `doc.querySelector('button[data-details="edit"]').click() || true`));
      const copy = join(site, `open-workspace/${segments}.bml`);
      const editor = await until("the copy in the editor", () => (vscode.window.activeTextEditor?.document.uri.fsPath.toLowerCase() === copy.toLowerCase() ? vscode.window.activeTextEditor : undefined));
      const meta = JSON.parse(textOf(join(site, `open-workspace/${segments}-meta.json`)));
      assert.deepEqual([meta.libraryFunctions, meta.namesFromCpq], [["util.tax"], ["oddName"]]);
      await until("the form of the copy", () => inWebview('button[data-details="showChanges"]', "true"));
      await editor.edit((edit) => edit.insert(new vscode.Position(0, 0), "y = laterName;\n"));
      const problems = await until("a warning about the new name", () => {
        const found = vscode.languages.getDiagnostics(editor.document.uri).map((d) => d.message);
        return found.some((m) => m.includes("laterName")) ? found : undefined;
      });
      assert.ok(!problems.some((m) => m.includes("oddName")), "a name from CPQ is not reported");
      await editor.document.save();
      await until("a click on Show Changes", () => inWebview('button[data-details="showChanges"]', `doc.querySelector('button[data-details="showChanges"]').click() || true`));
      const diff = await until("the comparison", () => {
        const input = vscode.window.tabGroups.activeTabGroup.activeTab?.input;
        return input instanceof vscode.TabInputTextDiff ? input : undefined;
      });
      assert.equal((await vscode.workspace.openTextDocument(diff.original)).getText(), RULE_CODE);
      await new Promise((done) => setTimeout(done, 1500));
      assert.deepEqual(vscode.languages.getDiagnostics(diff.original).map((d) => d.message), [], "the CPQ version is not checked");
      const requests = cpq.requests.length;
      await run("argano.bml.deployToServer", vscode.Uri.file(copy));
      assert.equal(cpq.requests.length, requests, "a copy is never sent");
      await run("workbench.action.closeAllEditors");
    });

    await check("BML Search shows its results as rows and blocks, and copies one", async () => {
      assert.equal(await run("argano.bml.searchCode", { customerName: "acme", environmentName: "site" }), true);
      await until("the search form", () => inWebview("#all", `(doc.querySelector("#all").value = "return", doc.querySelector("#newestFirst").checked = true, doc.querySelector('button[type="submit"]').click(), true)`));
      await until("the results", () => inWebview('button[data-copy="2"]', "true"));
      const request = decodeURIComponent(cpq.requests.filter((r) => r.includes("/bml/scripts?")).at(-2) ?? "");
      assert.match(request, /\$contains:'return', \$options:"I"/);
      assert.match(request, /orderby=dateAdded:DESC,dateModified/);
      const canCopy = await hasClipboard("copying the code of a result");
      await until("the copy button of the last result", () => inWebview('button[data-copy="2"]', `doc.querySelector('button[data-copy="2"]').click()`));
      if (canCopy) await until("the copied code", async () => ((await vscode.env.clipboard.readText()) === "return 3;" ? true : undefined));
      await run("argano.bml.openSearchResult", { customerName: "acme", environmentName: "site", resultIndex: 1 });
      const opened = await until("the result as a script", () => vscode.window.activeTextEditor?.document);
      assert.deepEqual([opened.getText(), opened.uri.fsPath.endsWith("(duplicate).bml")], ["return 2;", true]);
      await until("the details of the result", () => isInPage('button[data-details="edit"]', "doc.body.textContent.includes('Recommended Items Rule')"));
      await run("argano.bml.explorer.focus");
      await until("the Explorer with the full height", closeOtherLists);
      for (const name of ["acme", "site (DEV)", "BML", "Global BML Workspace"]) await until(`the open row ${name}`, () => clickRow(name, "expand"));
      await until("a result under BML Search", async () => (await clickRow("tax", "find")) ?? scrollExplorer(60));
      await run("argano.bml.explorer.focus");
      await until("a click that closes BML", async () => (await clickRow("BML", "click")) ?? scrollExplorer(-2000));
      await run("workbench.action.closeAllEditors");
    });

    await check("BML Search combines keywords, and Show Selected Results shows only the ticked scripts", async () => {
      await run("argano.bml.searchCode", { customerName: "acme", environmentName: "site" });
      const names = `[...doc.querySelectorAll("#table tbody tr td:nth-child(2)")].map((cell) => cell.textContent).join()`;
      const search = async (all: string, any: string, none: string, expected: string): Promise<void> => {
        const fill = Object.entries({ all, any, none }).map(([id, text]) => `doc.querySelector("#${id}").value = ${JSON.stringify(text)}`).join(", ");
        await until("the search form", () => inWebview('button[type="submit"]:enabled', `(${fill}, doc.querySelector('button[type="submit"]').click(), true)`));
        await until(`the scripts ${expected}`, () => isInPage("#table", `${names} === ${JSON.stringify(expected)}`));
      };
      const asked = (): string[] => cpq.requests.filter((r) => r.includes("/bml/scripts?") && !/offset=[1-9]/.test(r)).map((r) => /\$contains:'([^']*)'/.exec(r)?.[1] ?? "");
      await search("return\noddName", "", "", "Check");
      assert.equal(asked().at(-1), "oddName", "one request, with the longest keyword");
      await search("", "return 3\noddName", "", "tax,Check");
      assert.deepEqual(asked().slice(-2), ["return 3", "oddName"], "one request for each keyword");
      await search("return", "return 3\noddName", "util.tax", "tax");
      await search("return", "return 3\noddName", "", "tax,Check");

      await until("the lines of each script", () => isInPage("#table", `[...doc.querySelectorAll("#table tbody tr td:nth-child(6)")].map((cell) => cell.textContent).join() === "1,5"`));
      const sent = cpq.requests.length;
      const tabs = (): number => vscode.window.tabGroups.all.flatMap((g) => g.tabs).length;
      const open = tabs();
      await clickInPage('[data-preview="1"]');
      await until("the preview below the row", () => isInPage("#table pre", `doc.querySelector("#table pre mark").textContent === "oddName"`));
      assert.equal(tabs(), open, "a preview opens no file");
      await clickInPage('[data-preview="1"]');
      await until("the closed preview", () => isInPage("#table", `doc.querySelector("#table pre") === null`));
      await clickInPage('[data-tick="0"]');
      await until("the count without it", () => isInPage("#ticked", `doc.querySelector("#ticked").textContent === "1 of 2 selected"`));
      await clickInPage("[data-show]");
      await until("only the ticked result", () => isInPage("#results", `(doc.querySelectorAll("#results pre").length === 1 && doc.querySelector("#results mark").textContent === "oddName" && !!doc.querySelector('[data-copy="1"]'))`));
      await clickInPage('[data-all="off"]');
      await until("the button that is off", () => inWebview("[data-show]:disabled", "true"));
      assert.equal(cpq.requests.length, sent, "the table does not call CPQ");
      await run("workbench.action.closeAllEditors");
    });

    await check("BML Search finds scripts by their name, also without a text in the code", async () => {
      await run("argano.bml.searchCode", { customerName: "acme", environmentName: "site" });
      const fill = Object.entries({ all: "", any: "", none: "", nameAny: "RECOMMENDED\ntax", nameNone: "sla" }).map(([id, text]) => `doc.querySelector("#${id}").value = ${JSON.stringify(text)}`).join(", ");
      await until("the search form", () => inWebview('button[type="submit"]:enabled', `(${fill}, doc.querySelector('button[type="submit"]').click(), true)`));
      await until("only the script with that name", () => isInPage("#table", `[...doc.querySelectorAll("#table tbody tr td:nth-child(2)")].map((cell) => cell.textContent).join() === "tax"`));
      assert.ok(cpq.requests.some((r) => /\$contains:' '/.test(r)), "every script is asked for");
      await run("workbench.action.closeAllEditors");
    });

    await check("a saved search runs again from the Explorer, and its ticked results become a document", async () => {
      await run("argano.bml.searchCode", { customerName: "acme", environmentName: "site" });
      const type = (id: string, text: string): string => `(doc.querySelector("#${id}").value = ${JSON.stringify(text)}, doc.querySelector("#${id}").dispatchEvent(new Event("input", { bubbles: true })))`;
      const fill = Object.entries({ all: "return", any: "return 3\noddName", none: "", nameAll: "", nameAny: "", nameNone: "", name: "Old returns", callToAction: "Return the new value." }).map(([id, text]) => type(id, text)).join(", ");
      await until("the search form", () => inWebview('button[type="submit"]:enabled', `(${fill}, doc.querySelector('button[type="submit"]').click(), true)`));
      const names = (expected: string): string => `[...doc.querySelectorAll("#table tbody tr td:nth-child(2)")].map((cell) => cell.textContent).join() === "${expected}"`;
      await until("the results", () => isInPage("#table", names("tax,Check")));
      const isHidden = (selector: string): string => `!doc.querySelector('${selector}').checkVisibility()`;
      await until("a closed panel to save, and none for a document", () => isInPage("#after:not([hidden])", `${isHidden("#name")} && ${isHidden("#request")}`));
      await clickInPage('[data-fold="save"] > summary');
      await until("the open panel", () => isInPage("#name", `!(${isHidden("#name")})`));
      await clickInPage("#remember");
      await clickInPage('[data-tick="0"]');
      await until("the tick", () => isInPage("#ticked", 'doc.querySelector("#ticked").textContent.startsWith("1 of 2")'));
      await clickInPage('[data-action="save"]');
      await until("the saved search", () => isInPage("#dirty", 'doc.querySelector("#dirty").textContent === "Saved" && doc.querySelector("#savedList").selectedOptions[0].textContent === "Old returns"'));
      await until("the panel for a document", () => isInPage("#request", `!(${isHidden("#request")}) && ${isHidden("#callToAction")}`));
      await until("the note about the call to action", () => isInPage("#callState", `!(${isHidden("#callState")})`));
      await inWebview("#callToAction", type("callToAction", " "));
      await until("no note without a call to action", () => isInPage("#callState", isHidden("#callState")));
      await inWebview("#callToAction", type("callToAction", "Return the new value."));
      await clickInPage('button[type="submit"]');
      await until("the panel still open after a new search", () => isInPage("#ticked", `!(${isHidden("#name")}) && ${isHidden("#callToAction")}`));
      await run("workbench.action.closeAllEditors");

      const sent = cpq.requests.length;
      for (const label of ["acme", "site (DEV)", "BML", "Global BML Workspace", "BML Search", "Saved Searches"]) await until(label, async () => (await clickRow(label, "expand")) ?? scrollExplorer(60));
      await until("a click on the saved search", async () => (await clickRow("Old returns", "click")) ?? scrollExplorer(60));
      await until("the same ticks", () => isInPage("#ticked", `(${names("tax,Check")} && doc.querySelector("#ticked").textContent.startsWith("1 of 2") && !doc.querySelector('[data-tick="0"]').checked && doc.querySelector("#callToAction").value === "Return the new value.")`));
      assert.ok(cpq.requests.length > sent, "it searches again");

      const files = ["md", "pdf"].map((kind) => join(site, "..", `request.${kind}`));
      const { showSaveDialog, showQuickPick, showInformationMessage } = vscode.window;
      try {
        const both = (items: vscode.QuickPickItem[]): vscode.QuickPickItem | undefined => items.find(({ label }) => label === "Markdown and PDF");
        Object.assign(vscode.window, { showQuickPick: async (items: vscode.QuickPickItem[]) => both(items), showSaveDialog: async () => vscode.Uri.file(files[0]), showInformationMessage: async () => undefined });
        await clickInPage('[data-action="createDocument"]');
        // VS Code can replace a file just after it made it, so a file that is there can be gone again for a moment.
        const isWhole = (file: string, end: RegExp): boolean => {
          try {
            return end.test(readFileSync(file).toString("latin1"));
          } catch {
            return false;
          }
        };
        await until("both files", async () => (isWhole(files[0], /oddName/) && isWhole(files[1], /%%EOF\s*$/)) || undefined);
        const text = readFileSync(files[0], "utf8");
        assert.match(text, /^# Old returns/);
        assert.match(text, /Return the new value\./);
        assert.match(text, /oddName/);
        assert.match(text, /## Summary: 1 script\n/, "a result without a tick is left out");
        assert.match(text, /\| 2 \|\n/, "both keywords are counted");
        assert.match(text, /experimental/i);
      } finally {
        Object.assign(vscode.window, { showSaveDialog, showQuickPick, showInformationMessage });
        for (const file of files) rmSync(file, { force: true });
      }
      await until("the row back out of sight", async () => (await clickRow("Saved Searches", "click")) ?? scrollExplorer(-60));
      await until("a click that closes BML", async () => (await clickRow("BML", "click")) ?? scrollExplorer(-2000));
      await run("workbench.action.closeAllEditors");
    });

    await check("selected scripts are compared, and exported as a zip", async () => {
      const row = (path: string): object => ({ kind: path.startsWith("all-code") ? "allCodeScript" : "script", label: path, path: join(site, path) });
      const rule = "all-code/Configuration Recommended Item/allEquipment/vision/servers/Recommended Items Rule (SLA Parts)";
      const [first, second, third] = [row(`${rule}.bml`), row(`${rule} (duplicate).bml`), row("all-code/Commerce Process/Quote/Access Rule Action/Check.bml")];
      const activeTab = (): string => vscode.window.tabGroups.activeTabGroup.activeTab?.label ?? "";
      await run("argano.bml.compareSelected", second, [first, second]);
      await until("two scripts side by side", () => (activeTab() === "Recommended Items Rule (SLA Parts) (duplicate) ↔ Recommended Items Rule (SLA Parts)" ? true : undefined));
      assert.ok(vscode.window.tabGroups.activeTabGroup.activeTab?.input instanceof vscode.TabInputTextDiff);
      await run("argano.bml.compareSelected", first, [first, second, third]);
      await until("three scripts in one tab", () => (/^Recommended Items Rule \(SLA Parts\).* ↔ 2 scripts/.test(activeTab()) ? true : undefined));
      const comparisons = (vscode.window.tabGroups.activeTabGroup.activeTab?.input as { textDiffs?: { original: vscode.Uri; modified: vscode.Uri }[] }).textDiffs ?? [];
      assert.deepEqual(comparisons.map(({ original, modified }) => [original.fsPath.split(/[\\/]/).pop(), modified.fsPath.split(/[\\/]/).pop()]), [["Recommended Items Rule (SLA Parts).bml", "Recommended Items Rule (SLA Parts) (duplicate).bml"], ["Recommended Items Rule (SLA Parts).bml", "Check.bml"]]);

      const zip = join(site, "..", "export.zip");
      const { showSaveDialog } = vscode.window;
      Object.assign(vscode.window, { showSaveDialog: async () => vscode.Uri.file(zip) });
      try {
        await run("argano.bml.exportZip", { kind: "allCode", label: "All Code", path: join(site, "all-code") });
        const names = extractZip(readFileSync(zip)).map(({ path }) => path).sort();
        const servers = "All Code/Configuration/allEquipment/vision/servers/Recommended Items Rule/SLA Parts/Configuration Recommended Item/Recommended Items Rule (SLA Parts)";
        assert.deepEqual(names, ["All Code/BML Utility/tax.bml", "All Code/Commerce/Quote/Access Rule/Check/Access Rule Action/Check.bml", `${servers} (duplicate).bml`, `${servers}.bml`]);
        assert.ok(said.messages.some((m) => /^Exported 4 scripts to .*customer code/.test(m)), said.messages.at(-1));
      } finally {
        Object.assign(vscode.window, { showSaveDialog });
        rmSync(zip, { force: true });
      }
      await run("workbench.action.closeAllEditors");
    });

    await check("Edit on a script of a rule can copy the whole rule, and a copy offers the rest of it", async () => {
      const folder = "Configuration Recommended Item/allEquipment/vision/servers";
      const [first, second] = ["Recommended Items Rule (SLA Parts)", "Recommended Items Rule (SLA Parts) (duplicate)"].map((name) => `${folder}/${name}.bml`);
      const copy = (file: string): string => join(site, "open-workspace", file);
      const { showQuickPick } = vscode.window;
      const asked: string[][] = [];
      const answer = (start: string): unknown =>
        Object.assign(vscode.window, {
          showQuickPick: async (items: vscode.QuickPickItem[]) => {
            asked.push(items.map(({ label }) => label));
            return items.find(({ label }) => label.startsWith(start));
          },
        });
      const open = async (file: string): Promise<void> => void (await run("argano.bml.openExplorerScript", vscode.Uri.file(join(site, "all-code", file))));
      try {
        answer("This script only");
        await open(first);
        await until("the Edit button", () => inWebview('[data-details="edit"]', "true"));
        await clickInPage('[data-details="edit"]');
        await until("the copy of one script", () => (existsSync(copy(first)) ? true : undefined));
        assert.deepEqual(asked, [["This script only", "Whole rule: SLA Parts (2 scripts)"]]);
        assert.ok(!existsSync(copy(second)));
        await until("the button for the rest", () => isInPage('[data-details="copyRest"]', `doc.querySelector('[data-details="copyRest"]').textContent === "Copy Rest of Rule (1)"`));
        await clickInPage('[data-details="copyRest"]');
        await until("the copy of the other script", () => (existsSync(copy(second)) ? true : undefined));
        await until("the page without the button", async () => ((await inWebview('[data-details="copyRest"]', "true")) === undefined ? true : undefined));
      } finally {
        Object.assign(vscode.window, { showQuickPick });
      }
      await run("workbench.action.closeAllEditors");
      rmSync(join(site, "open-workspace/Configuration Recommended Item"), { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
      await run("argano.bml.refreshExplorer");
    });

    await check("a rule of All Code has all tabs with a grey Save, and in its copy a name is added and put at the cursor", async () => {
      const file = "Configuration Recommended Item/allEquipment/vision/servers/Recommended Items Rule (SLA Parts).bml";
      const copy = vscode.Uri.file(join(site, "open-workspace", file));
      const { showQuickPick } = vscode.window;
      Object.assign(vscode.window, { showQuickPick: async (items: vscode.QuickPickItem[]) => items[0] });
      try {
        await run("argano.bml.openExplorerScript", vscode.Uri.file(join(site, "all-code", file)));
        await until("six tabs and a grey Save", () => isInPage('#top [data-option="saveToServer"]', `doc.querySelectorAll('[role="tab"]').length === 6 && doc.querySelector('#top [data-option="saveToServer"]').disabled`));
        await clickInPage("#tab-versions");
        await until("the version of CPQ", () => isInPage("#panel-versions:not([hidden])", "doc.body.textContent.includes('No earlier versions are stored')"));
        await clickInPage("#tab-metadata");
        await until("the Edit button", () => inWebview('[data-details="edit"]', "true"));
        await clickInPage('[data-details="edit"]');
        await until("the form of the copy", () => inWebview("#add-configAttributes", "true"));
        const before = textOf(copy.fsPath);
        await inWebview("#add-configAttributes", `(doc.querySelector("#add-configAttributes").value = "extraName", doc.querySelector('[data-action="add"][data-list="configAttributes"]').click(), true)`);
        const insert = '[data-insert="extraName"]';
        await until("the new name with a grey button", () => isInPage(insert, `doc.querySelector('${insert}').disabled`));
        await vscode.window.showTextDocument(copy, { viewColumn: vscode.ViewColumn.One });
        await run("cursorMove", { to: "right" });
        await until("the button after a click in the script", () => isInPage(insert, `!doc.querySelector('${insert}').disabled`));
        await clickInPage(insert);
        const document = await vscode.workspace.openTextDocument(copy);
        await until("the name in the code", () => (document.getText() === `${before.slice(0, 1)}extraName${before.slice(1)}` ? true : undefined));
        assert.equal(textOf(copy.fsPath), before, "the script is not saved");
        await vscode.window.showTextDocument(copy, { viewColumn: vscode.ViewColumn.One });
        await run("undo");
        await until("the code as it was", () => (document.getText() === before ? true : undefined));
        await document.save();
      } finally {
        Object.assign(vscode.window, { showQuickPick });
      }
      await run("workbench.action.closeAllEditors");
      rmSync(join(site, "open-workspace/Configuration Recommended Item"), { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
      await run("argano.bml.refreshExplorer");
    });
    await check("the menu of several selected rows has only what works on all of them", async () => {
      await run("argano.bml.openInExplorer", vscode.Uri.file(join(site, `${LIBRARIES}/other/other.bml`)));
      await until("the selected library", async () => ((await selectedRow()) === "other.bml" ? true : undefined));
      await until("the second row", () => clickRow("tax.bml", "ctrlClick"));
      const menu = await until("the menu", () => menuOfRow("tax.bml"));
      assert.deepEqual(menu, ["Compare Selected Scripts", "Export as Zip..."]);
      await until("one row again", () => clickRow("other.bml", "click"));
      assert.ok(!(await until("the menu of one row", () => menuOfRow("other.bml"))).includes("Compare Selected Scripts"));
      await run("workbench.action.closeAllEditors");
    });

    await check("opening the version on this computer selects its row, in the libraries and in All Code", async () => {
      await run("argano.bml.openInExplorer", vscode.Uri.file(join(site, "commerceAndDocuments/processDefinition/oraclecpqo/transaction/libraries/total/total.bml")));
      await until("the selected library", async () => ((await selectedRow()) === "total.bml" ? true : undefined));
      await run("argano.bml.openInExplorer", vscode.Uri.file(join(site, "all-code/Commerce Process/Quote/Access Rule Action/Check.bml")));
      await until("the selected rule", async () => ((await selectedRow()) === "Check.bml" ? true : undefined));
      await until("the closed BML row", async () => {
        // While the tree is scrolled down, the open rows above it are pinned to its top.
        await scrollExplorer(-2000);
        await new Promise((done) => setTimeout(done, 500));
        if ((await clickRow("Util Libraries", "find")) === undefined) return true;
        await clickRow("BML", "click");
        await new Promise((done) => setTimeout(done, 500));
      });
      await run("workbench.action.closeAllEditors");
    });

    await check("while a step runs the other buttons are off, and Run All Steps runs the ticked ones", async () => {
      let answer = (_text: string): void => undefined;
      said.answers.push(new Promise<string>((done) => (answer = done)));
      const step = run("argano.bml.getAllCode", { customerName: "acme", environmentName: "site" });
      await run("argano.bml.manageEnvironments", { customerName: "acme", environmentName: "site" });
      const all = `doc.querySelector('[data-action="runAllSteps"]')`;
      await until("the running step on the page", () => isInPage("#running", `(!doc.querySelector("#running").hidden && ${all}.disabled && /^Running/.test(doc.querySelector('[data-action="getAllCode"]').textContent))`));
      assert.equal(await run("argano.bml.fetchDataTables", { customerName: "acme", environmentName: "site" }), false);
      assert.match(said.messages.at(-1) ?? "", /Step 2: Get All Code of acme \/ site \(DEV\) is still running/);
      answer("");
      assert.equal(await step, false);
      await until("the buttons to work again", () => isInPage("#running", `(doc.querySelector("#running").hidden && !${all}.disabled)`));

      const { showQuickPick } = vscode.window;
      Object.assign(vscode.window, { showQuickPick: async (items: { action: string }[]) => items.filter((i) => i.action === "getAllCode") });
      try {
        await clickInPage('[data-action="runAllSteps"]');
        await until("the end of the run", () => said.messages.find((m) => m.startsWith("Run All Steps finished 1 step for acme / site (DEV).")));
      } finally {
        Object.assign(vscode.window, { showQuickPick });
      }
      await run("workbench.action.closeAllEditors");
    });

    await check("a run that stops halfway leaves a tick only at the step that finished", async () => {
      const { showQuickPick } = vscode.window;
      await run("argano.bml.manageEnvironments", { customerName: "acme", environmentName: "site" });
      Object.assign(vscode.window, { showQuickPick: async (items: { action: string }[]) => items.filter((i) => ["getAllCode", "fetchDataTables"].includes(i.action)) });
      try {
        await until("the page", () => inWebview('[data-action="runAllSteps"]:enabled', "true"));
        await clickInPage('[data-action="runAllSteps"]');
        await until("the stopped run", () => said.messages.find((m) => m.startsWith("Run All Steps for acme / site (DEV) stopped at")));
      } finally {
        Object.assign(vscode.window, { showQuickPick });
      }
      const isDone = (action: string): string => `!!doc.querySelector('li.done [data-action="${action}"]')`;
      await until("one tick", () => isInPage("#steps", `(${isDone("getAllCode")} && !${isDone("fetchDataTables")})`));
      await run("workbench.action.closeAllEditors");
    });

    await check("the tabs of the Script panel: typing stays, a version is previewed and restored, and Validate asks from there", async () => {
      const other = script("other");
      await run("argano.bml.openExplorerScript", vscode.Uri.file(other));
      const field = '#panel-metadata #description';
      await until("the form in the Script panel", async () => ((await inWebview(field, "")) ? true : undefined));
      const goTo = async (tab: string, ready: string): Promise<void> => {
        await clickInPage(`#tab-${tab}`);
        await until(`the ${tab} tab`, async () => ((await isInPage(`#panel-${tab}:not([hidden]) ${ready}`, "true")) ? true : undefined));
      };
      await inWebview(field, `doc.querySelector('${field}').value = "Half a sen"; doc.querySelector('${field}').dispatchEvent(new Event("input", { bubbles: true }))`);
      await goTo("cpq", '[data-option="prePublishCheck"]');
      await goTo("code", "[data-option]");
      await goTo("review", '[data-option="reviewScript"]');
      await goTo("document", '[data-option="createDeveloperDocument"]');
      await goTo("metadata", "#description");
      assert.ok(await isInPage(field, `doc.querySelector('${field}').value === "Half a sen"`), "what the user typed is still there");
      await goTo("versions", '[data-version="toggle"]');
      assert.ok(await isInPage("#panel-versions strong", "true"), "the dates");
      // The first one is the last fetched version, which is the same as the file; the second is what the Save replaced.
      await inWebview('[data-version="toggle"]', `doc.querySelectorAll('[data-version="toggle"]')[1].click()`);
      await until("the preview", async () => ((await isInPage('[data-version="restore"]', "true")) ? true : undefined));
      const before = textOf(other);
      said.answers.push("Restore");
      await clickInPage('[data-version="restore"]');
      await until("the restored version", () => (said.messages.some((text) => /^other is the version of/.test(text)) ? true : undefined));
      assert.notEqual(textOf(other), before);
      assert.equal(cpq.posts.length, 0, "nothing is sent to CPQ");

      await clickInPage('#top [data-option="validateOnServer"]');
      await goTo("cpq", ".note");
      await until("the result in the CPQ tab", () => isInPage("#panel-cpq", `doc.querySelector("#panel-cpq").textContent.includes("Validate: passed")`));
      await run("workbench.action.closeAllEditors");
    });

    await check("the saved developer document of a library becomes a PDF from its tab", async () => {
      const document = join(site, "bml-developer-docs", "tax.md");
      const pdf = join(site, "..", "tax-document.pdf");
      const { showSaveDialog, showInformationMessage } = vscode.window;
      mkdirSync(join(site, "bml-developer-docs"), { recursive: true });
      writeFileSync(document, "# Developer document: tax\n\n## Segments\n\n```bml\nreturn 1;\n```\n");
      try {
        Object.assign(vscode.window, { showSaveDialog: async () => vscode.Uri.file(pdf), showInformationMessage: async () => undefined });
        await run("argano.bml.editMetadata", { path: script("tax") });
        await until("the tabs", () => isInPage("#tab-document", "true"));
        await clickInPage("#tab-document");
        await until("the document", () => isInPage('[data-document="pdf"]', "true"));
        await clickInPage('[data-document="pdf"]');
        await until("the PDF", () => (existsSync(pdf) && /%%EOF\s*$/.test(readFileSync(pdf).toString("latin1"))) || undefined);
        await clickInPage("#tab-metadata");
        rmSync(pdf);
        await run("argano.bml.saveDocumentAsPdf", vscode.Uri.file(document));
        assert.ok(existsSync(pdf), "also from the document itself");
        await run("workbench.action.closeAllEditors");
        await run("argano.bml.openDeveloperDocument", { path: document });
        await until("the document beside its script", () => isInPage('#panel-document [data-document="pdf"]', "true"));
      } finally {
        Object.assign(vscode.window, { showSaveDialog, showInformationMessage });
        for (const file of [document, pdf]) rmSync(file, { force: true });
      }
      await run("workbench.action.closeAllEditors");
    });

    await check("Open Script Panel on a library row opens its panel, and the internal files can be shown again", async () => {
      await run("argano.bml.editMetadata", { path: script("tax") });
      await until("the Script panel", () => (vscode.window.tabGroups.all.flatMap((g) => g.tabs).some((tab) => tab.label === "Script: tax") ? true : undefined));
      await until("the list of scripts that call the library", async () => ((await isInPage("#used-by h2", 'doc.querySelector("#used-by h2").textContent.startsWith("Used by (")')) ? true : undefined));
      const excluded = (): unknown => vscode.workspace.getConfiguration("files").get<Record<string, unknown>>("exclude")?.["**/developerTools/bmlLibrary/**/*-meta.json"];
      assert.equal(excluded(), true);
      await run("argano.bml.showAllFiles");
      await until("all files", () => (excluded() === false ? true : undefined));
      await run("argano.bml.hideInternalFiles");
      await until("the hidden files", () => (excluded() === true ? true : undefined));
      await run("argano.bml.openExplorer");
      await run("workbench.action.closeAllEditors");
    });

    await check("Delete Customer removes an empty customer, and one with two environments and their files", async () => {
      const names = (): string[] => (vscode.workspace.getConfiguration("argano.bml").get<{ name: string }[]>("customers") ?? []).map((c) => c.name);
      const saved = vscode.workspace.getConfiguration("argano.bml").get<object[]>("customers") ?? [];
      const old = join(root, "leaving/old");
      put(join(old, "note.txt"), "x");
      await bml.update("customers", [...saved, { name: "empty", environments: [] }, { name: "leaving", environments: [{ ...environment, name: "old" }, { ...environment, name: "new" }] }], vscode.ConfigurationTarget.Global);
      said.answers.push("Delete");
      assert.equal(await run("argano.bml.deleteCustomer", { customerName: "empty" }), true);
      assert.deepEqual(names(), ["acme", "leaving"]);
      assert.equal(await run("argano.bml.deleteCustomer", { customerName: "leaving" }), false, "no answer deletes nothing");
      assert.ok(existsSync(old));
      said.answers.push("Delete Everything");
      assert.equal(await run("argano.bml.deleteCustomer", { customerName: "leaving" }), true);
      assert.deepEqual([names(), existsSync(old)], [["acme"], false]);
    });

    await check("the guides open, follow links and find a page; Help opens the page about a page", async () => {
      const shows = (title: string): Promise<true> => until(`the guide page ${title}`, () => isInPage("h1", `doc.querySelector("h1").textContent === ${JSON.stringify(title)}`));
      await run("argano.bml.openUserGuide");
      await until("the link", () => inWebview('[data-ref="getting-started/requirements"]', `doc.querySelector('[data-ref="getting-started/requirements"]').click()`));
      await shows("What you need");
      await run("argano.bml.openGuidePage", "how-to/validate", "when-it-fails");
      await shows("Validate scripts");
      await until("pictures and headings", () => isInPage("#when-it-fails", "true"));
      await until("the link", () => inWebview('[data-ref="how-to/send-to-cpq"]', `doc.querySelector('[data-ref="how-to/send-to-cpq"]').click()`));
      await shows("Save and deploy a script");
      await inWebview("input[type=search]", 'const box = doc.querySelector("input[type=search]"); box.value = "conflict"; box.dispatchEvent(new Event("input", { bubbles: true }))');
      await until("the page in the results", () => isInPage('[data-ref="how-to/resolve-conflict"] , h1', `[...doc.querySelectorAll('[data-ref="how-to/resolve-conflict"]')].length > 0`));
      await run("argano.bml.showLegend");
      await until("the legend", () => isInPage(".band a", 'doc.querySelector("h1").textContent === "Legend"'));
      await run("workbench.action.closeOtherEditors");
      await until("Help on the legend", () => mouseClickInPage(".band a"));
      await shows("Colours and marks");
      await run("workbench.action.closeAllEditors");
    });

    await check("Compare Libraries counts the libraries of both sides", async () => {
      assert.equal(await run("argano.bml.compareLibraries", { customerName: "acme", environmentName: "site" }), true);
      await until("the counts", () => isInPage("table", "(doc.body.textContent.includes('Quote (oraclecpqo)') && doc.body.textContent.includes('Only on this computer (2)'))"));
      await run("workbench.action.closeAllEditors");
    });

    await check("the CPQ Tasks page searches after a click, filters without CPQ, opens a log, and shows its tasks in the Explorer", async () => {
      const before = cpq.requests.length;
      const asked = (): string[] => cpq.requests.slice(before).filter((r) => /tasks/i.test(r));
      await run("argano.bml.explorer.focus");
      for (const name of ["acme", "site (DEV)"]) await until(`the open row ${name}`, () => clickRow(name, "expand"));
      await until("a click on Tasks", async () => (await clickRow("Tasks", "click")) ?? scrollExplorer(60));
      await until("the page", () => isInPage("#search", "true"));
      assert.equal(asked().length, 0, "nothing is read before Search");
      const isAll = (yes: boolean): Promise<true | undefined> => until("the tick of All categories", () => isInPage("#allCategories", `doc.querySelector("#allCategories").checked === ${yes}`));
      await isAll(true);
      await clickInPage('[data-criterion="26"]');
      await isAll(false);
      await clickInPage('[data-criterion="26"]');
      await isAll(true);
      await clickInPage("#search");
      await until("the newest task", () => isInPage('[data-row="t12"]', "true"));
      const searched = asked().length;
      await clickInPage('[data-act="sort"][data-column="id"]');
      assert.equal(asked().length, searched, "sorting does not call CPQ");
      await clickInPage('[data-act="openTask"][data-key="t12"]');
      await until("the file of the task", () => isInPage('[data-act="openFile"][data-key="t12"]', "true"));
      await clickInPage('[data-act="showFile"][data-key="t12"]');
      await until("the text on the page", () => isInPage("pre.file", `doc.querySelector("pre.file").textContent.includes("12 rows exported")`));
      await clickInPage('[data-act="openFile"][data-key="t12"]');
      const log = await until("the log in a tab", () => vscode.workspace.textDocuments.find((d) => d.uri.scheme === "argano-bml-task-file"));
      assert.equal(log.getText(), "12 rows exported\n");
      await until("the open row Tasks", async () => (await clickRow("Tasks", "expand")) ?? scrollExplorer(60));
      await until("a task in the Explorer", async () => (await clickRow("Export 12", "find")) ?? scrollExplorer(60));
      assert.match(await workbenchText(), /Tasksas of \d\d:\d\d/);
      const files = asked().filter((r) => r.includes("run.log")).length;
      await run("workbench.action.closeAllEditors");
      await until("the task again", async () => (await clickRow("Export 12", "click")) ?? scrollExplorer(60));
      await until("the file from the cache", () => isInPage('[data-act="openFile"][data-key="t12"]', "true"));
      await clickInPage('[data-act="openFile"][data-key="t12"]');
      await until("the log again", () => vscode.window.activeTextEditor?.document.uri.scheme === "argano-bml-task-file");
      assert.equal(asked().filter((r) => r.includes("run.log")).length, files, "the file came from the cache");
      assert.equal(cpq.posts.length, 0);
      await run("workbench.action.closeAllEditors");
    });

    await check("Deploy Process asks once, follows the task through the queue and shows the date on the process row", async () => {
      await until("the BML row", async () => (await clickRow("BML", "expand")) ?? scrollExplorer(-2000));
      await until("the Commerce row", () => clickRow("Commerce", "expand"));
      assert.deepEqual(await until("the menu of the process", () => menuOfRow("Quote (oraclecpqo)")), ["New Library", "Commerce Operations", "Revert All Changes...", "Export as Zip..."]);
      said.questions.length = 0;
      await run("argano.bml.deployProcess", row);
      assert.equal(cpq.posts.length, 0, "nothing is sent without an answer");
      assert.deepEqual(said.questions, ["Deploy the whole commerce process Quote (oraclecpqo) on acme / site (DEV)?"]);
      said.answers.push("Deploy Process");
      await run("argano.bml.deployProcess", row);
      assert.deepEqual(cpq.posts.map((p) => p.body), [{ category: "DEPLOY_PROCESS", sendEmail: false }]);
      assert.match(said.messages.at(-1) ?? "", /^Quote \(oraclecpqo\) on acme \/ site \(DEV\) is deployed\.( Took \d+ s\.)?$/);
      await until("the deployment on the row", async () => (/deployed from here .*, 6 min/.test(await workbenchText()) ? true : undefined));
      said.answers.push("Repopulate Column Data");
      await run("argano.bml.repopulateColumnData", row);
      assert.deepEqual(cpq.posts.at(-1)?.body, { category: "REPOPULATE_COLUMN_DATA", sendEmail: false });
      assert.match(said.messages.at(-1) ?? "", /^Quote \(oraclecpqo\) on acme \/ site \(DEV\) has new column data\.( Took \d+ s\.)?$/);
    });

    await usersChecks({ site, people: cpq.people, said, setEnvironment, check, until });

    await check("production has no Commerce Operations, and both commands refuse", async () => {
      const sent = cpq.requests.length;
      await setEnvironment({ tag: "DEV", type: "prod", restVersion: 18 });
      await until("the row of the production environment", async () => ((await workbenchText()).includes("site (DEV)PROD") ? true : undefined));
      assert.deepEqual(await until("the menu of the process", () => menuOfRow("Quote (oraclecpqo)")), ["New Library", "Revert All Changes...", "Export as Zip..."]);
      for (const command of ["deployProcess", "repopulateColumnData"]) {
        await run(`argano.bml.${command}`, row);
        assert.match(said.messages.at(-1) ?? "", /not available for production/);
      }
      assert.equal(cpq.requests.length, sent, "CPQ is not called");
    });
  } catch (error) {
    report(`  messages before the failure:\n    ${said.messages.slice(-5).join("\n    ")}\n  requests:\n    ${cpq.requests.slice(-5).join("\n    ")}\n  rows:\n${await workbenchText()}\n  pages:\n${(await webviewPages()).map((p) => p.replace(/<(style|script)[\s\S]*?<\/\1>|<[^>]+>/g, " ").replace(/\s+/g, " ")).join("\n")}`);
    throw error;
  } finally {
    restore();
    cpq.stop();
    await bml.update("customers", undefined, vscode.ConfigurationTarget.Global);
    await run("workbench.action.closeAllEditors");
  }
}
