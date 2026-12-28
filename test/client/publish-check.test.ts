// Save and Deploy against a fake CPQ: nobody's change is replaced unseen, and what is replaced on purpose is stored.
import { afterEach, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { env, output, read, reset, script, seen, write } from "../helpers/vscode-stub.ts";
import { applyDeps } from "../helpers/versions.ts";
import { createZip } from "../../src/shared/zip.ts";

const { applyDownload } = await import("../../src/client/apply-download.ts");
const { historyOf, registerConflicts, restoreStored } = await import("../../src/client/commands/conflicts.ts");
const { connectPanel } = await import("../../src/client/panel-link.ts");
const { publishBmlCommand } = await import("../../src/client/commands/publish.ts");
const { EnvironmentService } = await import("../../src/client/environment-service.ts");
const { CPQ_VERSION_DAYS } = await import("../../src/client/script-versions.ts");

type Say = (text: string, ...rest: unknown[]) => Promise<unknown>;
type Handler = (...args: unknown[]) => Promise<unknown>;
const stub = (globalThis as unknown as { vscodeStub: { window: Record<"showWarningMessage" | "showErrorMessage", Say>; Uri: object; workspace: Record<string, unknown> & { getConfiguration(): { update(key: string, value: unknown): Promise<void>; get(key: string): unknown } }; commands: { registerCommand: unknown } } }).vscodeStub;
stub.workspace.registerTextDocumentContentProvider = () => ({ dispose: () => undefined });
(stub.Uri as Record<symbol, unknown>)[Symbol.hasInstance] = (value?: { fsPath?: string }) => value?.fsPath !== undefined;

const util = (name: string): string => `developerTools/bmlLibrary/${name}/${name}.bml`;
const COMMERCE = script("alpha", "calc");
const TAX = util("tax");
const metaPath = (path: string): string => path.replace(/\.bml$/, "-meta.json");
const metaText = (description = "d"): string => JSON.stringify({ name: "Tax", description, returnType: "String", parameters: [], libraryFunctions: [], attributes: [] });
const at = (relative: string): string => join(env, relative);
const bytes = (text: string): Uint8Array => new TextEncoder().encode(text);

let cpq: Record<string, string>;
let requests: string[];
/** Runs when CPQ gets an upload. Returns the answer, or throws like a lost connection. */
let onUpload: () => Response;
let onRead: (route: string) => Response | undefined;
let answers: string[];
let deps: ReturnType<typeof applyDeps> & Record<string, unknown>;
const commands = new Map<string, Handler>();
const realFetch = globalThis.fetch;

const zipOf = (files: Record<string, string>): Uint8Array<ArrayBuffer> => new Uint8Array(createZip(Object.entries(files).map(([path, text]) => ({ path, data: bytes(text) }))));
const accepted = (): Response => new Response(zipOf({ "validation.log": "No errors\n" }));
const setOnCpq = (path: string, bml: string, description = "d"): void => void Object.assign(cpq, { [path]: bml, [metaPath(path)]: metaText(description) });
const uploads = (): string[] => requests.filter((r) => r.startsWith("POST"));
const publish = (path: string, action: "save" | "deploy" = "save"): Promise<void> => publishBmlCommand(action, deps as never, { fsPath: at(path) } as never);
const fetchAll = () => applyDownload(env, Object.entries(cpq).map(([path, text]) => ({ path, data: bytes(text) })), { ...deps, envName: "DEV", missing: [], output, since: deps.versions.mark() });
/** The read back runs after the command: waits for its request, and until its answer had an effect. */
async function readBackDone(hasEffect: () => boolean = () => true): Promise<void> {
  const isRead = (): boolean => requests.lastIndexOf("GET /bml/library/functions/tax") > requests.lastIndexOf(uploads().at(-1) ?? "");
  for (let i = 0; i < 500 && !(isRead() && hasEffect()); i++) await new Promise((resolve) => setTimeout(resolve, 10));
  await new Promise((resolve) => setTimeout(resolve, 30));
}

beforeEach(async () => {
  reset();
  [cpq, requests, answers] = [{}, [], []];
  onUpload = accepted;
  onRead = () => undefined;
  const service = new EnvironmentService({ get: async () => "secret" } as never, output);
  const noop = (): void => undefined;
  const statusBar = { clearFor: noop, showPass: noop, showFail: noop };
  deps = { ...applyDeps(service), service, output: Object.assign({}, output, { show: noop }), diagnostics: { delete: noop, set: noop }, statusBar, aiDescriptions: { beforePublish: async () => undefined } };
  stub.window.showWarningMessage = async (text, ...rest) => {
    seen.messages.push(text);
    if (rest.includes("Continue Anyway")) return "Continue Anyway"; // Not validated: another question than the ones tested here.
    const next = answers[0];
    return next !== undefined && rest.includes(next) ? answers.shift() : undefined;
  };
  stub.window.showErrorMessage = async (text) => void seen.messages.push(text);
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    const route = decodeURIComponent(new URL(String(url)).pathname).replace(/^\/rest\/v\d+/, "");
    requests.push(`${init?.method ?? "GET"} ${route}`);
    if (init?.method === "POST") return onUpload();
    const special = onRead(route);
    if (special !== undefined) return special;
    if (route === "/adminMeta") return new Response(zipOf(cpq));
    const name = /^\/bml\/library\/functions\/(.+)$/.exec(route)?.[1];
    const path = name === undefined ? "" : util(name);
    if (cpq[path] === undefined) return Response.json({ message: "Not found" }, { status: 404 });
    return Response.json({ ...(JSON.parse(cpq[metaPath(path)]) as object), scriptText: cpq[path] });
  }) as typeof fetch;
  const { registerCommand } = stub.commands;
  stub.commands.registerCommand = (name: string, handler: Handler) => (commands.set(name, handler), { dispose: noop });
  registerConflicts({ subscriptions: [] } as never, deps as never);
  stub.commands.registerCommand = registerCommand;
  setOnCpq(TAX, "one");
  setOnCpq(util("other"), "other one");
  setOnCpq(COMMERCE, "calc one");
  await fetchAll();
  write(TAX, "mine");
  write(COMMERCE, "calc mine");
});
afterEach(() => void (globalThis.fetch = realFetch));

const stopped = (): number => seen.messages.filter((text) => /stopped: somebody changed or deleted/.test(text)).length;

test("a Util library that did not change on CPQ is read alone and then sent", async () => {
  await publish(TAX);
  assert.deepEqual(requests.slice(0, 2), ["GET /bml/library/functions/tax", "POST /adminMeta/actions/forceSave"]);
  assert.equal(deps.versions.fetched(at(TAX))?.bml, "mine");
  assert.equal(deps.versions.sent(at(TAX)), null);
});

for (const path of [TAX, COMMERCE]) {
  test(`somebody's change stops Save and Deploy, every time, until the user decides: ${path}`, async () => {
    setOnCpq(path, "theirs");
    for (const action of ["save", "save", "deploy"] as const) await publish(path, action);
    assert.deepEqual([uploads(), stopped()], [[], 3]);
    assert.equal(deps.versions.conflict(at(path))?.cpq?.bml, "theirs");
    assert.match(read(path), /mine$/);
  });
}

test("a change of only the Meta file on CPQ, and a deleted script, stop a Save too", async () => {
  setOnCpq(TAX, "one", "their description");
  await publish(TAX);
  setOnCpq(script("alpha", "stays"), "stays");
  delete cpq[COMMERCE];
  await publish(COMMERCE);
  assert.deepEqual([uploads(), stopped()], [[], 2]);
  assert.equal(deps.versions.conflict(at(COMMERCE))?.cpq, null);
});

test("the full download of the check updates other scripts, and a conflict in one of them does not stop the Save", async () => {
  setOnCpq(util("other"), "other two");
  setOnCpq(TAX, "theirs");
  await publish(COMMERCE);
  assert.equal(uploads().length, 1);
  assert.equal(read(util("other")), "other two");
  assert.equal(deps.versions.conflict(at(TAX))?.cpq?.bml, "theirs");
  assert.equal(read(TAX), "mine");
  assert.equal(deps.versions.fetched(at(COMMERCE))?.bml, "calc mine");
});

test("a new script is sent, and one that somebody else created with the same name is not replaced", async () => {
  write(util("fresh"), "fresh");
  write(metaPath(util("fresh")), metaText());
  await publish(util("fresh"));
  assert.equal(uploads().length, 1);
  write(util("taken"), "taken here");
  write(metaPath(util("taken")), metaText());
  setOnCpq(util("taken"), "taken there");
  await publish(util("taken"));
  assert.deepEqual([uploads().length, stopped()], [1, 1]);
});

test("a check that fails sends nothing without a clear yes", async () => {
  onRead = () => Response.json({ message: "Down" }, { status: 503 });
  await publish(COMMERCE);
  assert.equal(uploads().length, 0);
  assert.ok(seen.messages.some((text) => text.startsWith("Could not check whether calc changed")));
  answers = ["Save Anyway"];
  await publish(COMMERCE);
  assert.equal(uploads().length, 1);
});

test("a cancelled check sends nothing and asks nothing", async () => {
  onRead = () => {
    (seen as unknown as { cancel?: () => void }).cancel?.();
    throw new DOMException("Aborted", "AbortError");
  };
  answers = ["Save Anyway"];
  await publish(TAX);
  assert.equal(uploads().length, 0);
  assert.deepEqual(answers, ["Save Anyway"]);
  assert.ok(seen.messages.some((text) => text.startsWith("Save cancelled")), seen.messages.join("\n"));
});

test("the setting turns the check off for non-prod only", async () => {
  const configuration = stub.workspace.getConfiguration();
  await configuration.update("publish.checkCpqFirst", false);
  setOnCpq(TAX, "theirs");
  await publish(TAX);
  assert.equal(uploads().length, 1);

  write(TAX, "mine again");
  setOnCpq(TAX, "theirs again");
  const customers = structuredClone(configuration.get("customers")) as { environments: { type: string }[] }[];
  customers[0].environments[0].type = "prod";
  await configuration.update("customers", customers);
  (seen as { aiMode: unknown }).aiMode = true; // The stand-in answers this for every user setting, so also for publish.allowProd.
  answers = ["Save"];
  await publish(TAX);
  assert.deepEqual([uploads().length, stopped()], [1, 1]);
});

test("a Save without an answer of CPQ is not taken for a change of somebody else", async () => {
  onUpload = () => {
    setOnCpq(TAX, "mine");
    throw new TypeError("connection lost");
  };
  await publish(TAX);
  assert.equal(deps.versions.fetched(at(TAX))?.bml, "one");
  assert.equal(deps.versions.sent(at(TAX))?.bml, "mine");
  write(TAX, "mine, second");
  onUpload = accepted;
  assert.equal((await fetchAll()).conflicts, 0);
  assert.equal(deps.versions.fetched(at(TAX))?.bml, "mine");
  await publish(TAX);
  assert.deepEqual([uploads().length, stopped()], [2, 0]);
});

test("CPQ's version is stored before a Save replaces it, and can be put back on this computer", async () => {
  await publish(TAX);
  assert.deepEqual(deps.versions.backups(at(TAX), "replaced").map(({ bml }) => bml), ["one"]);
  const count = requests.length;
  const opened: string[] = [];
  connectPanel({ open: async (uri, tab) => void opened.push(`${uri.fsPath} ${tab}`), ready: async () => undefined });
  await (commands.get("argano.bml.restoreCpqVersion") ?? assert.fail("not registered"))({ kind: "script", path: at(TAX) });
  assert.deepEqual(opened, [`${at(TAX)} versions`], "the user looks at the versions first");
  const replaced = historyOf(at(TAX), deps.versions).find(({ origin }) => origin === "replaced") ?? assert.fail("not in the list");
  const { showWarningMessage } = stub.window;
  stub.window.showWarningMessage = async () => "Restore";
  assert.equal(await restoreStored(at(TAX), replaced, deps as never), true);
  stub.window.showWarningMessage = showWarningMessage;
  assert.equal(read(TAX), "one");
  assert.equal(requests.length, count, "nothing is sent to CPQ");
  assert.equal(deps.versions.backups(at(TAX))[0]?.bml, "mine", "the user's version is stored too");
  const day = 86_400_000;
  await deps.versions.deleteOldBackups(Date.now() + (CPQ_VERSION_DAYS - 1) * day);
  assert.deepEqual([deps.versions.backups(at(TAX)).length, deps.versions.backups(at(TAX), "replaced").length], [0, 1]);
  await deps.versions.deleteOldBackups(Date.now() + (CPQ_VERSION_DAYS + 1) * day);
  assert.equal(deps.versions.backups(at(TAX), "replaced").length, 0);
});

test("a Util library is read back, and other code there becomes a conflict", async () => {
  onUpload = () => {
    setOnCpq(TAX, "mine\n\n");
    return accepted();
  };
  await publish(TAX);
  await readBackDone();
  assert.equal(deps.versions.conflict(at(TAX)), undefined, "blank lines at the end are no change");
  write(TAX, "mine 2");
  onUpload = () => {
    setOnCpq(TAX, "theirs at the same moment");
    return accepted();
  };
  await publish(TAX);
  await readBackDone(() => seen.messages.some((text) => text.startsWith("CPQ has other code")));
  assert.equal(deps.versions.conflict(at(TAX))?.cpq?.bml, "theirs at the same moment");
  assert.ok(seen.messages.some((text) => text.startsWith("CPQ has other code for tax than you sent")));
});

for (const path of [TAX, COMMERCE]) {
  test(`a download that brings somebody's change during the check stops the old text: ${path}`, async () => {
    onUpload = () => {
      setOnCpq(path, read(path));
      return accepted();
    };
    await publish(path); // now the file is not changed any more, so a download updates it
    if (path === TAX) await readBackDone();
    let isFirst = true;
    onRead = () => {
      if (!isFirst) return undefined;
      isFirst = false;
      setOnCpq(path, "theirs");
      return undefined;
    };
    // The answer of the check waits until the other download is done.
    const { fetch } = globalThis;
    globalThis.fetch = (async (...args: Parameters<typeof globalThis.fetch>) => {
      const response = await fetch(...args);
      if (args[1]?.method !== "POST" && read(path) !== "theirs") await fetchAll();
      return response;
    }) as typeof globalThis.fetch;
    const count = uploads().length;
    answers = ["Deploy"];
    await publish(path, "deploy");
    assert.equal(read(path), "theirs", "the download updated the file");
    assert.equal(uploads().length, count, "the text from before is not sent");
    assert.ok(seen.messages.some((text) => /was updated on this computer in the meantime/.test(text)), seen.messages.join("\n"));
  });
}

test("a change that was found is never sent over, also when it cannot be stored", async () => {
  setOnCpq(TAX, "theirs");
  deps.versions.setConflict = async () => {
    throw new Error("EBUSY");
  };
  answers = ["Save Anyway"];
  await publish(TAX);
  assert.deepEqual([uploads(), answers], [[], ["Save Anyway"]]);
  assert.ok(seen.messages.some((text) => text.startsWith("Save stopped: somebody changed or deleted tax")));
});

test("without a store for CPQ's version, sending needs a clear yes", async () => {
  deps.versions.keepCpqVersion = deps.versions.setSent = async () => {
    throw new Error("ENOSPC");
  };
  await publish(TAX);
  assert.equal(uploads().length, 0);
  answers = ["Save Anyway"];
  await publish(TAX);
  assert.equal(uploads().length, 1);
});

test("a deleted script without a fetched version is not made again, until the user keeps it", async () => {
  await deps.versions.forgetFetched(at(TAX));
  delete cpq[TAX];
  await publish(TAX);
  assert.deepEqual([uploads(), stopped()], [[], 1]);
  assert.equal(deps.versions.conflict(at(TAX))?.cpq, null);
  await deps.versions.clearConflict(at(TAX)); // Keep Mine
  await publish(TAX);
  assert.equal(uploads().length, 1);
});

test("two Saves without an answer: the one that arrived is still the user's own", async () => {
  onUpload = () => {
    setOnCpq(TAX, "mine");
    throw new TypeError("connection lost");
  };
  await publish(TAX);
  write(TAX, "mine, second");
  onUpload = () => {
    throw new TypeError("connection lost");
  };
  await publish(TAX);
  write(TAX, "mine, third");
  onUpload = accepted;
  await publish(TAX);
  assert.deepEqual([uploads().length, stopped()], [3, 0]);
});

test("a slow read back of an earlier Save does not call the next Save a change of somebody else", async () => {
  onUpload = () => {
    setOnCpq(TAX, read(TAX));
    return accepted();
  };
  const { fetch } = globalThis;
  let release = (): void => undefined;
  const isReleased = new Promise<void>((resolve) => (release = resolve));
  let reads = 0;
  globalThis.fetch = (async (...args: Parameters<typeof globalThis.fetch>) => {
    if (args[1]?.method !== "POST" && ++reads === 2) await isReleased; // 1 is the check, 2 the read back
    return fetch(...args);
  }) as typeof globalThis.fetch;
  await publish(TAX);
  write(TAX, "mine 2");
  await publish(TAX);
  release();
  await readBackDone();
  assert.equal(uploads().length, 2);
  assert.equal(deps.versions.conflict(at(TAX)), undefined);
});

test("the user hears about a conflict that the check found in another script, once", async () => {
  setOnCpq(TAX, "theirs");
  const told = (): number => seen.messages.filter((text) => /needs your decision/.test(text)).length;
  await publish(COMMERCE);
  assert.equal(told(), 1);
  setOnCpq(COMMERCE, read(COMMERCE));
  write(COMMERCE, "calc mine 2");
  await publish(COMMERCE);
  assert.equal(told(), 1);
});

test("a library in a folder below bmlLibrary is never compared with one of the same name elsewhere", async () => {
  const nested = "developerTools/bmlLibrary/ns/tax/tax.bml";
  setOnCpq(nested, "nested one");
  await fetchAll();
  write(nested, "nested mine");
  requests = [];
  await publish(nested);
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.deepEqual(requests, ["GET /adminMeta", "POST /adminMeta/actions/forceSave"]);
  assert.equal(deps.versions.conflict(at(nested)), undefined);
});

test("a download without the process of the script is a failed check, not a deleted script", async () => {
  delete cpq[COMMERCE];
  await publish(COMMERCE);
  assert.deepEqual([uploads(), stopped()], [[], 0]);
  assert.ok(seen.messages.some((text) => text.startsWith("Could not check whether calc changed")));
});

test("the same version of CPQ is stored once, and its days start again", async () => {
  const version = { bml: "one", meta: null };
  await deps.versions.keepCpqVersion(at(TAX), version);
  const [first] = deps.versions.backups(at(TAX), "replaced");
  await new Promise((resolve) => setTimeout(resolve, 5));
  await deps.versions.keepCpqVersion(at(TAX), version);
  const [second, ...others] = deps.versions.backups(at(TAX), "replaced");
  assert.equal(others.length, 0);
  assert.ok(second.at > first.at);
});
