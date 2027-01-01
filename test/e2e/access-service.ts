// Checks of the access service, against a fake one on this computer that takes only what the contract allows.

import assert from "node:assert/strict";
import { once } from "node:events";
import { existsSync, readFileSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { join } from "node:path";
import * as vscode from "vscode";
import { parseRegisterRequest, parseSyncRequest, type AccessSnapshot, type RegisterRequest, type SyncRequest } from "../../src/shared/service-contract.ts";
import { inputBoxText, pressEscape } from "./webview-text.ts";

type Check = (name: string, run: () => Promise<void>) => Promise<void>;
type Until = <T>(description: string, probe: () => T | undefined | Promise<T | undefined>, timeoutMs?: number) => Promise<T>;

class FakeAccessService {
  readonly registered: RegisterRequest[] = [];
  readonly synced: SyncRequest[] = [];
  readonly problems: string[] = [];
  readonly access: AccessSnapshot = {
    revision: "1".repeat(32), reviewed: false, differentKey: false, accessForNew: "readWrite", rules: [], switches: [], minimumVersion: null, messages: [],
    limits: { day: null, month: null, usedDay: 0, usedMonth: 0 }, lastContactAt: new Date().toISOString(),
  };
  private readonly server = createServer((request, response) => void this.answer(request, response));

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
  } finally {
    service.stop();
  }
}
