// Messages of the administrator: seen once, one notification for all windows, and never more than text on the page.

import "../helpers/vscode-stub.ts";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { PERMISSION_NAMES } from "../../src/shared/access.ts";
import type { AccessMessage, AccessSnapshot } from "../../src/shared/service-contract.ts";
import { accessSnapshot } from "../shared/service-contract-examples.ts";

const { AccessFolder } = await import("../../src/client/access-folder.ts");
const { AccessMessages } = await import("../../src/client/access-messages.ts");
const { myAccessHtml } = await import("../../src/client/webviews/my-access-html.ts");
const vscode = await import("vscode");

const ID = "0b7f6a52-8f0c-4c3e-9a51-6f1f1f6a2b11";
const important: AccessMessage = { id: ID, kind: "important", title: "Freeze", text: "No deploys today", link: "https://intranet.example.com/a", endsAt: null, seen: false };

function windows(t: { after: (run: () => void) => void }, count: number, messages: AccessMessage[]) {
  const path = mkdtempSync(join(tmpdir(), "bml-messages-"));
  t.after(() => rmSync(path, { recursive: true, force: true }));
  const state = { access: { ...accessSnapshot, messages } as AccessSnapshot, firstStartAt: "2027-01-01T00:00:00.000Z", lastContactAt: null };
  const calls = { shown: [] as string[], syncs: 0, commands: [] as string[], opened: [] as string[], choice: undefined as string | undefined };
  Object.assign(vscode.window, { showInformationMessage: async (text: string) => (calls.shown.push(text), calls.choice) });
  Object.assign(vscode.commands, { executeCommand: async (id: string) => void calls.commands.push(id) });
  Object.assign(vscode.env, { openExternal: async (uri: unknown) => void calls.opened.push(String(uri)) });
  const all = Array.from(
    { length: count },
    () =>
      new AccessMessages({
        access: { current: state, sync: async () => void (calls.syncs += 1) },
        folder: new AccessFolder(path),
        now: Date.now,
        report: (_text, error) => assert.fail(String(error)),
      }),
  );
  return { all, calls, state, folder: new AccessFolder(path) };
}

const settled = (): Promise<void> => new Promise((done) => setImmediate(done));

test("two windows show one notification, and seeing it takes the row away in both", async (t) => {
  const info: AccessMessage = { ...important, id: ID.replace(/11$/, "22"), kind: "info" };
  const { all, calls, folder } = windows(t, 2, [important, info]);
  const [first, second] = all;
  assert.ok(first && second);
  first.refresh();
  second.refresh();
  first.refresh();
  assert.deepEqual(calls.shown, ["Freeze: No deploys today"]);
  await settled();
  assert.deepEqual(folder.seenMessages(), [ID]);
  assert.deepEqual([first.open().length, second.open().length], [1, 1], "only the information is left");
  assert.equal(calls.syncs, 1, "the service hears it at once");
  assert.equal(first.current().length, 2, "My Access still shows both");
});

test("the button opens the link and nothing else", async (t) => {
  const { all, calls } = windows(t, 1, [important]);
  calls.choice = "Open Link";
  all[0]?.refresh();
  await settled();
  assert.equal(calls.opened.length, 1);
  assert.deepEqual(calls.commands, []);
});

test("what the service does not send any more is forgotten", (t) => {
  const { all, state, folder } = windows(t, 1, [important]);
  all[0]?.markSeen([ID]);
  assert.deepEqual(folder.seenMessages(), [ID]);
  state.access = { ...state.access, messages: [] };
  all[0]?.refresh();
  assert.deepEqual(folder.seenMessages(), []);
});

test("My Access shows every text as text", () => {
  const bad = `<img src=x onerror="alert(1)">`;
  const at = "2027-01-01T00:00:00.000Z";
  const html = myAccessHtml({
    person: { name: bad, email: bad },
    machineName: bad,
    contact: bad,
    isDifferentKey: true,
    limits: [["Today (IST)", bad]],
    titles: {},
    nonce: "n",
    cspSource: "c",
    places: [{ label: bad, level: "Read-only", reasons: [bad] }],
    permissions: [{ name: PERMISSION_NAMES.save, refusal: { reason: "permission", text: bad } }],
    messages: [{ ...important, title: bad, text: bad, link: `https://x.example/"onclick="a` }],
    activity: {
      contract: 1,
      blocked: false,
      days: [],
      computers: [{ machineName: bad, editor: "vscode", extensionVersion: bad, firstSeenAt: at, lastSeenAt: at }],
      events: [{ id: ID, type: "action", at, action: "saveToServer", host: null, customer: bad, environment: bad, scriptName: bad, scriptType: null, durationMs: 1, result: "done", reason: null, version: "0.1.129", editor: "vscode" }],
    },
  });
  assert.doesNotMatch(html, /<img/);
  assert.doesNotMatch(html, /"onclick=/);
});
