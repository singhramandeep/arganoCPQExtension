import "../helpers/vscode-stub.ts";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { accessSnapshot } from "../shared/service-contract-examples.ts";
import type { ServiceApi } from "../../src/client/service-api.ts";
import type { ActionEvent, RegisterRequest, SyncRequest } from "../../src/shared/service-contract.ts";

const { AccessFolder } = await import("../../src/client/access-folder.ts");
const { AccessService, askForPerson } = await import("../../src/client/access-service.ts");
const { serviceApi, ServiceError } = await import("../../src/client/service-api.ts");
const { parseCheckWriteRequest, parseMyActivityRequest, parseRegisterRequest, parseSyncRequest, parseTakeGenerationRequest } = await import("../../src/shared/service-contract.ts");

type Context = { after: (run: () => void) => void };
const NOW = Date.parse("2027-01-10T12:00:00.000Z");
const COMPUTER = { machineName: "PC-1", windowsUser: "u1", editor: "vscode", extensionVersion: "0.1.129", osVersion: "Windows 11" } as const;

const event = (): ActionEvent => ({
  id: randomUUID(), type: "action", at: new Date(NOW).toISOString(), action: "argano.bml.save", host: null, customer: null, environment: null,
  scriptName: null, scriptType: null, durationMs: null, result: "done", reason: null, version: "0.1.129", editor: "vscode",
});

function setUp(t: Context, existing?: string) {
  const path = existing ?? mkdtempSync(join(tmpdir(), "bml-access-"));
  if (existing === undefined) t.after(() => rmSync(path, { recursive: true, force: true }));
  const calls: { registered: RegisterRequest[]; synced: SyncRequest[]; checked: (number | undefined)[]; reports: string[] } = { registered: [], synced: [], checked: [], reports: [] };
  const server = { problem: undefined as string | undefined, known: false, access: accessSnapshot, clock: NOW, generations: new Set<string>() };
  const answer = (): void => {
    if (server.problem !== undefined) throw new ServiceError(server.problem);
  };
  const api: ServiceApi = {
    register: async (request) => {
      answer();
      assert.ok(parseRegisterRequest(request).ok);
      calls.registered.push(request);
      server.known = true;
      return { contract: 1, access: server.access };
    },
    sync: async (request) => {
      answer();
      if (!server.known) throw new ServiceError("unknown_computer");
      assert.ok(parseSyncRequest(request).ok);
      calls.synced.push(request);
      const changed = request.knownRevision !== server.access.revision;
      return { contract: 1, changed, access: changed ? server.access : null, refusedEvents: [] };
    },
    checkWrite: async (request, timeLimitMs) => {
      answer();
      assert.ok(parseCheckWriteRequest(request).ok);
      calls.checked.push(timeLimitMs);
      return { contract: 1, access: server.access };
    },
    takeGeneration: async (request) => {
      answer();
      assert.ok(parseTakeGenerationRequest(request).ok);
      const isNew = !server.generations.has(request.generationId);
      const taken = !isNew || request.alreadyDone || server.generations.size < 2;
      if (taken) server.generations.add(request.generationId);
      return { contract: 1, taken, limits: { day: 2, month: null, usedDay: server.generations.size, usedMonth: server.generations.size } };
    },
    returnGeneration: async (request) => {
      answer();
      const returned = server.generations.delete(request.generationId);
      return { contract: 1, returned, limits: { day: 2, month: null, usedDay: server.generations.size, usedMonth: server.generations.size } };
    },
    myActivity: async (request) => {
      answer();
      assert.ok(parseMyActivityRequest(request).ok);
      return { contract: 1, blocked: false, computers: [], days: [], events: [] };
    },
  };
  const folder = new AccessFolder(path);
  const service = new AccessService({ api, folder, computer: () => COMPUTER, now: () => server.clock, report: (message) => calls.reports.push(message) });
  t.after(() => service.dispose());
  return { api, path, folder, service, server, calls };
}

test("a new computer registers by itself, then asks only for changes", async (t) => {
  const { service, calls, server } = setUp(t);
  const seen: (string | undefined)[] = [];
  service.onDidChange(({ access }) => seen.push(access?.revision));
  await service.sync();
  await service.sync();
  assert.equal(calls.registered.length, 1);
  assert.equal(calls.registered[0]?.machineName, "PC-1");
  assert.deepEqual(calls.synced.map((c) => c.knownRevision), [accessSnapshot.revision, accessSnapshot.revision]);
  assert.equal(seen.length, 1, "an answer without a change says nothing");
  server.access = { ...accessSnapshot, revision: "f".repeat(32), accessForNew: "readOnly" };
  await service.sync();
  assert.equal(service.current.access?.accessForNew, "readOnly");
  assert.equal(seen.length, 2);
});

test("without the service nothing throws, the last access stays, and the log gets one line", async (t) => {
  const first = setUp(t);
  await first.service.sync();
  const second = setUp(t, first.path);
  second.server.problem = "no_connection";
  second.server.clock = NOW + 3_600_000;
  await second.service.sync();
  await second.service.sync();
  assert.equal(second.service.current.access?.revision, accessSnapshot.revision);
  assert.equal(second.service.current.lastContactAt, new Date(NOW).toISOString());
  assert.equal(second.calls.reports.length, 1);
});

test("activity waits while the service is down, survives a restart and arrives once", async (t) => {
  const first = setUp(t);
  first.server.problem = "http_503";
  const waiting = event();
  first.service.record(waiting);
  await first.service.sync();
  await first.service.close();
  const second = setUp(t, first.path);
  second.server.clock = Date.now() + 600_000;
  await second.service.tick(false);
  assert.deepEqual(second.calls.synced.flatMap((c) => c.events.map((e) => e.id)), [waiting.id]);
  await second.service.sync();
  assert.equal(second.calls.synced.at(-1)?.events.length, 0);
});

test("a computer that the service does not know any more registers again, and its activity arrives", async (t) => {
  const { service, server, calls } = setUp(t);
  await service.sync();
  server.known = false;
  service.record(event());
  await service.sync();
  assert.equal(calls.registered.length, 2);
  assert.equal(calls.synced.at(-1)?.events.length, 1);
});

test("a window that nobody uses is quiet, and a change of focus does not send a call each time", async (t) => {
  const { service, server, calls } = setUp(t);
  await service.tick(false);
  const after = calls.synced.length;
  await service.tick(false);
  await service.focused();
  assert.equal(calls.synced.length, after);
  server.clock += 10_000;
  await service.focused();
  await service.tick(true);
  assert.equal(calls.synced.length, after + 2);
});

test("files that cannot be written stop nothing", async (t) => {
  const { path, calls } = setUp(t);
  const notAFolder = join(path, "file");
  writeFileSync(notAFolder, "");
  const { service } = setUp(t, notAFolder);
  service.record(event());
  await service.tick(true);
  await service.close();
  assert.equal(service.current.access, null);
  assert.equal(calls.reports.length, 0);
});

test("the question comes once; closing it keeps what was typed and never brings it back", async (t) => {
  const { folder, path } = setUp(t);
  const stub = (globalThis as unknown as { vscodeStub: { window: { showInputBox: unknown } } }).vscodeStub.window;
  const before = stub.showInputBox;
  t.after(() => (stub.showInputBox = before));
  const shown: string[] = [];
  const answers: (string | undefined)[] = [" Jane Smith ", undefined];
  stub.showInputBox = async ({ prompt }: { prompt: string }) => (shown.push(prompt), answers.shift());
  await askForPerson(folder);
  await askForPerson(new AccessFolder(path));
  assert.deepEqual(shown, ["Your name", "Your work email"]);
  assert.deepEqual(new AccessFolder(path).person(), { name: "Jane Smith", email: "" });
});

test("the client refuses an address without https and hides what a proxy answers", async (t) => {
  assert.throws(() => serviceApi({ url: "http://example.com", publishableKey: "k" }), /https/);
  const { fetch } = globalThis;
  t.after(() => void (globalThis.fetch = fetch));
  const api = serviceApi({ url: "https://service.example.com", publishableKey: "k" });
  const codeOf = (): Promise<unknown> => api.register({} as never).then(() => "no error", (error: unknown) => (error instanceof ServiceError ? error.code : error));
  const answers: [() => Response, string][] = [
    [() => Response.json({ message: "unknown_computer" }, { status: 400 }), "unknown_computer"],
    [() => Response.json({ message: "Blocked for jsmith" }, { status: 403 }), "http_403"],
    [() => new Response("<html>"), "bad_answer"],
    [() => Response.json({ contract: 1, access: null }), "bad_answer"],
    [() => { throw new TypeError("fetch failed"); }, "no_connection"],
  ];
  for (const [answer, code] of answers) {
    globalThis.fetch = async () => answer();
    assert.equal(await codeOf(), code);
  }
});

test("just before a change the access of this moment is asked, and without an answer the last one stays", async (t) => {
  const { service, calls, server } = setUp(t);
  await service.askNow();
  assert.deepEqual(calls.checked, [], "a computer that never reached the service has nothing to check");
  await service.sync();
  server.access = { ...accessSnapshot, revision: "e".repeat(32), accessForNew: "noAccess" };
  await service.askNow();
  assert.equal(service.current.access?.accessForNew, "noAccess");
  assert.deepEqual(calls.checked, [5_000]);
  server.problem = "no_connection";
  server.access = accessSnapshot;
  await service.askNow();
  assert.equal(service.current.access?.accessForNew, "noAccess");
});

test("an answer to an older question never replaces a newer access", async (t) => {
  const { service, api, server } = setUp(t);
  await service.sync();
  const { sync } = api;
  const old = { ...accessSnapshot, revision: "a".repeat(32) };
  let release = (): void => undefined;
  api.sync = async (...request) => {
    const answer = await sync(...request);
    await new Promise<void>((done) => (release = done));
    return { ...answer, changed: true, access: old };
  };
  const slow = service.sync();
  await new Promise((done) => setImmediate(done));
  server.access = { ...accessSnapshot, revision: "b".repeat(32) };
  await service.askNow();
  release();
  await slow;
  assert.equal(service.current.access?.revision, "b".repeat(32));
});

test("the limit is counted by the service; what was used without it is counted at the next contact, once", async (t) => {
  const { service, server, folder } = setUp(t);
  await service.sync();
  const [first, second, third, offline, givenUp] = Array.from({ length: 5 }, () => randomUUID());
  assert.equal(await service.takeGeneration(first), true);
  assert.equal(await service.takeGeneration(second), true);
  assert.equal(await service.takeGeneration(third), false);
  assert.equal(service.current.access?.limits.usedDay, 2);
  await service.returnGeneration(second);
  assert.equal(service.current.access?.limits.usedDay, 1);
  server.problem = "no_connection";
  assert.equal(await service.takeGeneration(offline), true, "the work goes on");
  assert.equal(await service.takeGeneration(givenUp), true);
  await service.returnGeneration(givenUp);
  assert.deepEqual(folder.generations(), [offline]);
  server.problem = undefined;
  await service.sync();
  await service.sync();
  assert.deepEqual([...server.generations], [first, offline]);
  assert.deepEqual(folder.generations(), []);
});

test("a generation whose answer was lost is given back at the service too", async (t) => {
  const { service, server, folder } = setUp(t);
  await service.sync();
  const id = randomUUID();
  server.problem = "no_connection";
  await service.takeGeneration(id);
  server.problem = undefined;
  // The service had counted it before the connection broke.
  server.generations.add(id);
  await service.returnGeneration(id);
  assert.deepEqual([[...server.generations], folder.generations()], [[], []]);
});

test("a message that was seen here is told to the service until the service knows it", async (t) => {
  const { service, folder, calls, server } = setUp(t);
  const message = { id: randomUUID(), kind: "info", title: "T", text: "x", link: null, endsAt: null, seen: false } as const;
  server.access = { ...accessSnapshot, messages: [message] };
  await service.sync();
  folder.markSeen(message.id);
  await service.sync();
  assert.deepEqual(calls.synced.at(-1)?.seenMessages, [message.id]);
  server.access = { ...server.access, revision: "e".repeat(32), messages: [{ ...message, seen: true }] };
  await service.sync();
  await service.sync();
  assert.deepEqual(calls.synced.at(-1)?.seenMessages, []);
});
