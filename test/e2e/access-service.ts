// Checks of the access service, against a fake one on this computer that takes only what the contract allows.

import assert from "node:assert/strict";
import { once } from "node:events";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import * as vscode from "vscode";
import { parseCheckWriteRequest, parseMyActivityRequest, parseRegisterRequest, parseSyncRequest, type AccessRule, type AccessSnapshot, type RegisterRequest, type SyncRequest } from "../../src/shared/service-contract.ts";
import { answerDialogs, FakeCpq, libraryMeta, PASSWORD } from "./cpq-server.ts";
import { usersPrivacyCheck } from "./users-privacy-check.ts";
import { inputBoxText, pressEscape, webviewPages, workbenchText } from "./webview-text.ts";

type Check = (name: string, run: () => Promise<void>) => Promise<void>;
type Until = <T>(description: string, probe: () => T | undefined | Promise<T | undefined>, timeoutMs?: number) => Promise<T>;

class FakeAccessService {
  readonly registered: RegisterRequest[] = [];
  readonly synced: SyncRequest[] = [];
  readonly problems: string[] = [];
  checks = 0;
  access: AccessSnapshot = {
    revision: "1".repeat(32), reviewed: false, differentKey: false, accessForNew: "readWrite", rules: [], switches: [], minimumVersion: null, messages: [],
    limits: { day: null, month: null, usedDay: 0, usedMonth: 0 }, lastContactAt: new Date().toISOString(),
  };
  private readonly server = createServer((request, response) => void this.answer(request, response));

  /** What the super admin changes in the console. */
  change(next: Partial<AccessSnapshot>): void {
    this.access = { ...this.access, ...next, revision: (BigInt(`0x${this.access.revision}`) + 1n).toString(16).padStart(32, "0") };
  }

  async start(url: string): Promise<void> {
    this.server.listen(Number(new URL(url).port), "127.0.0.1");
    await once(this.server, "listening");
  }

  stop(): void {
    this.server.close();
    this.server.closeAllConnections();
  }

  private async answer(request: IncomingMessage, response: ServerResponse): Promise<void> {
    let body = "";
    for await (const chunk of request) body += String(chunk);
    const send = (status: number, answer: object): void => void response.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(answer));
    const refuse = (problem: string): void => {
      this.problems.push(problem);
      send(400, { message: "invalid_request" });
    };
    if (request.method !== "POST" || request.headers.apikey !== process.env.BML_SERVICE_KEY) return refuse("not a POST with the key");
    const { payload } = JSON.parse(body) as { payload: unknown };
    if (request.url === "/rest/v1/rpc/ext_register") {
      const parsed = parseRegisterRequest(payload);
      if (!parsed.ok) return refuse(parsed.problem);
      this.registered.push(parsed.value);
      return send(200, { contract: 1, access: this.access });
    }
    if (request.url === "/rest/v1/rpc/ext_sync") {
      const parsed = parseSyncRequest(payload);
      if (!parsed.ok) return refuse(parsed.problem);
      if (this.registered.length === 0) return send(400, { message: "unknown_computer" });
      this.synced.push(parsed.value);
      const changed = parsed.value.knownRevision !== this.access.revision;
      return send(200, { contract: 1, changed, access: changed ? this.access : null, refusedEvents: [] });
    }
    if (request.url === "/rest/v1/rpc/ext_check_write") {
      const parsed = parseCheckWriteRequest(payload);
      if (!parsed.ok) return refuse(parsed.problem);
      this.checks += 1;
      return send(200, { contract: 1, access: this.access });
    }
    if (request.url === "/rest/v1/rpc/ext_my_activity") {
      const parsed = parseMyActivityRequest(payload);
      if (!parsed.ok) return refuse(parsed.problem);
      const at = new Date().toISOString();
      return send(200, { contract: 1, blocked: false, days: [], events: [], computers: [{ machineName: "PC-FROM-SERVICE", editor: "vscode", extensionVersion: "0.1.129", firstSeenAt: at, lastSeenAt: at }] });
    }
    return refuse(`unknown path ${request.url}`);
  }
}

export async function accessServiceChecks(root: string, check: Check, until: Until): Promise<void> {
  const url = process.env.BML_SERVICE_URL ?? "";
  const folder = process.env.BML_SERVICE_FOLDER ?? "";
  const service = new FakeAccessService();
  const script = vscode.Uri.file(join(root, "acme/dev/developerTools/bmlLibrary/selectme/selectme.bml"));

  await check("the question for the name comes at the first start, and can be closed", async () => {
    await until("the question", async () => ((await inputBoxText()).includes("Your name") ? true : undefined));
    await pressEscape();
    await until("the question is gone", async () => ((await inputBoxText()).includes("Your name") ? undefined : true));
    assert.deepEqual(JSON.parse(readFileSync(join(folder, "person.json"), "utf8")), { name: "", email: "" });
  });

  await check("with the service down and no name, a script opens and can be changed and saved", async () => {
    const document = await vscode.workspace.openTextDocument(script);
    const editor = await vscode.window.showTextDocument(document);
    assert.ok(await editor.edit((edit) => edit.insert(new vscode.Position(0, 0), "// changed\n")));
    assert.ok(await document.save());
    assert.match(readFileSync(script.fsPath, "utf8"), /^\/\/ changed/);
  });

  await service.start(url);
  try {
    await check("the computer registers within a minute after the service is back", async () => {
      await until("a registration", () => service.registered[0], 70_000);
      const [request] = service.registered;
      assert.equal(request?.computerKey, readFileSync(join(folder, "computer-key"), "utf8"));
      assert.equal(request?.name, "");
      assert.notEqual(request?.machineName, "");
      await until("the saved access", () => (existsSync(join(folder, "access.json")) && readFileSync(join(folder, "access.json"), "utf8").includes(service.access.revision) ? true : undefined));
      assert.deepEqual(service.problems, []);
    });

    await check("a command that the user starts arrives as activity, without a path or a text", async () => {
      await vscode.commands.executeCommand("argano.bml.showLegend");
      const event = await until("the activity", () => service.synced.flatMap((request) => request.events).find((e) => e.type === "action" && e.action === "showLegend"), 70_000);
      assert.equal(event.type === "action" && event.result, "done");
      assert.doesNotMatch(JSON.stringify(service.synced), new RegExp(JSON.stringify(root).slice(1, -1).replaceAll("\\", "\\\\"), "i"));
      assert.deepEqual(service.problems, []);
    });

    await check("a new script and the minute of work arrive as activity", async () => {
      const made = vscode.Uri.file(join(root, "acme/dev/developerTools/bmlLibrary/made/made.bml"));
      const edit = new vscode.WorkspaceEdit();
      edit.createFile(made);
      assert.ok(await vscode.workspace.applyEdit(edit));
      const sent = () => service.synced.flatMap((request) => request.events);
      const event = await until("the new script", () => sent().find((e) => e.type === "lines" && e.created), 70_000);
      assert.deepEqual(event.type === "lines" && [event.scriptName, event.scriptType], ["made", "Util Library"]);
      assert.ok(sent().some((e) => e.type === "active"));
      assert.deepEqual(service.problems, []);
    });

    await rulesChecks(root, folder, service, check, until);
  } finally {
    service.stop();
  }
}

async function rulesChecks(root: string, folder: string, service: FakeAccessService, check: Check, until: Until): Promise<void> {
  const cpq = new FakeCpq();
  const url = await cpq.start();
  const bml = vscode.workspace.getConfiguration("argano.bml");
  const { said, restore } = answerDialogs();
  const { showInputBox } = vscode.window;
  Object.assign(vscode.window, { showInputBox: async () => PASSWORD });
  const script = (environment: string): vscode.Uri => vscode.Uri.file(join(root, "rules", environment, "developerTools/bmlLibrary/other/other.bml"));
  // Three hosts: this computer has two names, and nothing may ever be sent to the third.
  const urls = { writes: url, reads: url.replace("localhost", "127.0.0.1"), nothing: "https://nobody.example.com" };
  const environments = Object.entries(urls).map(([name, address]) => ({ name, type: "non-prod", url: address, username: "tester", restVersion: 18 }));
  for (const { name } of environments) {
    const path = script(name).fsPath;
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, cpq.otherCode);
    writeFileSync(path.replace(/\.bml$/, "-meta.json"), libraryMeta("other"));
  }
  const rule = (host: string, level: AccessRule["level"]): AccessRule => ({ who: "person", host, level });
  /** Runs a command that asks nothing but whether the script should be validated first. */
  const saidBy = async (command: string, environment: string): Promise<string> => {
    const from = said.messages.length;
    said.answers.splice(0, said.answers.length, "Continue Anyway");
    await vscode.commands.executeCommand(`argano.bml.${command}`, script(environment));
    return said.messages.slice(from).join("\n");
  };
  const savedRevision = (): string => (JSON.parse(readFileSync(join(folder, "access.json"), "utf8")) as { access: AccessSnapshot }).access.revision;
  try {
    await bml.update("customers", [{ name: "rules", environments }], vscode.ConfigurationTarget.Global);

    await check("Save asks for the access of this moment first, and then sends", async () => {
      const text = await saidBy("saveToServer", "writes");
      assert.equal(cpq.posts.length, 1, text);
      assert.equal(service.checks, 1);
      // After a Save the extension reads the script back.
      await until("the script that is read back", () => (cpq.requests.at(-1)?.startsWith("GET") ? true : undefined));
    });

    await check("after Read-only is chosen the next Save and Deploy are refused at once, and nothing is sent to CPQ", async () => {
      service.change({ rules: [rule("localhost", "readOnly")] });
      const requests = cpq.requests.length;
      assert.match(await saidBy("saveToServer", "writes"), /Your access to rules \/ writes is read-only/);
      assert.match(await saidBy("deployToServer", "writes"), /Your access to rules \/ writes is read-only/);
      assert.equal(cpq.requests.length, requests);
      assert.equal(service.checks, 2, "the second one was refused before the question");
    });

    await check("one person can write on one site, only read on another and do nothing on a third, in one window", async () => {
      service.change({ rules: [rule("localhost", "readWrite"), rule("127.0.0.1", "readOnly"), rule("nobody.example.com", "noAccess")] });
      // Arrives with the next sync, in this open window.
      await until("the changed access", () => (savedRevision() === service.access.revision ? true : undefined), 70_000);
      const posts = cpq.posts.length;
      await saidBy("saveToServer", "writes");
      assert.equal(cpq.posts.length, posts + 1);
      assert.match(await saidBy("saveToServer", "reads"), /rules \/ reads is read-only/);
      assert.match(await saidBy("validateOnServer", "reads"), /pass/i);
      assert.match(await saidBy("validateOnServer", "nothing"), /You have no access to rules \/ nothing/);
      assert.match(await saidBy("saveToServer", "nothing"), /You have no access to rules \/ nothing/);
      assert.equal(cpq.posts.length, posts + 1);
      assert.equal(readFileSync(script("nothing").fsPath, "utf8"), 'return "other on CPQ";\n', "the local file stays");
      assert.deepEqual(service.problems, []);
    });

    await check("AI tools that are switched off and on again follow at once, also when nobody uses the window", async () => {
      const bridges = join(homedir(), ".argano-bml", "bridges");
      const own = readdirSync(bridges).map((name) => JSON.parse(readFileSync(join(bridges, name), "utf8")) as { pid: number; port: number; token: string }).find(({ pid }) => pid === process.pid);
      assert.ok(own);
      const ask = async (): Promise<string> =>
        (await fetch(`http://127.0.0.1:${own.port}/call`, { method: "POST", headers: { authorization: `Bearer ${own.token}` }, body: JSON.stringify({ name: "argano_bml_get_settings", input: {} }) })).text();
      const { rules } = service.access;
      service.change({ rules: [...rules, { who: "person", host: null, permissions: { aiTools: false } }] });
      assert.match(await ask(), /^Refused: BML tools for AI assistants: not allowed/);
      service.change({ rules });
      // Tools that are used in the same 10 seconds share one question.
      await new Promise((done) => setTimeout(done, 10_500));
      assert.match(await ask(), /maxValidateRetries/);
    });

    await check("an Important message is one notification and a row in the Explorer; My Access shows the message, the levels and the activity", async () => {
      const important = { id: "0b7f6a52-8f0c-4c3e-9a51-6f1f1f6a2b11", kind: "important", title: "Freeze on Friday", text: "<b>No</b> [deploys](command:workbench.action.quit)", link: null, endsAt: null, seen: false } as const;
      const info = { ...important, id: "0b7f6a52-8f0c-4c3e-9a51-6f1f1f6a2b22", kind: "info", title: "New guide page" } as const;
      const from = said.messages.length;
      service.change({ messages: [important, info] });
      await until("the notification", () => (said.messages.slice(from).some((text) => text.includes("Freeze on Friday")) ? true : undefined), 70_000);
      assert.deepEqual(said.messages.slice(from), ["Freeze on Friday: <b>No</b> [deploys] (command:workbench.action.quit)"]);
      await vscode.commands.executeCommand("argano.bml.explorer.focus");
      await until("the row in the Explorer", async () => ((await workbenchText()).includes("New guide page") ? true : undefined));
      await vscode.commands.executeCommand("argano.bml.showMyAccess");
      const page = await until("My Access", async () => (await webviewPages()).find((html) => html.includes("My Access") && html.includes("Your computers")), 30_000);
      for (const text of ["New guide page", "&lt;b&gt;No&lt;/b&gt;", "rules / reads", "Your access to rules / reads is read-only", "PC-FROM-SERVICE"]) assert.ok(page.includes(text), text);
      await until("the seen messages", () => (service.synced.some(({ seenMessages }) => seenMessages.length === 2 || seenMessages.includes(info.id)) ? true : undefined), 70_000);
      await until("the Explorer without the row", async () => ((await workbenchText()).includes("New guide page") ? undefined : true));
      await vscode.commands.executeCommand("workbench.action.closeAllEditors");
      assert.deepEqual(service.problems, []);
    });

    await usersPrivacyCheck({ customer: "rules", environment: "writes", site: join(root, "rules/writes"), synced: service.synced, said, check, until });
  } finally {
    Object.assign(vscode.window, { showInputBox });
    restore();
    cpq.stop();
    await bml.update("customers", undefined, vscode.ConfigurationTarget.Global);
  }
}
