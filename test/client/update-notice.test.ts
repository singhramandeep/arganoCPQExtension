// The messages about a new version and its installation, with a made-up GitHub, clock and extensions folder.
import { reset, seen } from "../helpers/vscode-stub.ts";
import { afterEach, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as vscode from "vscode";
import type { UpdateNotice as Notice, UpdateNoticeParts } from "../../src/client/update-notice.ts";
import { createZip } from "../../src/shared/zip.ts";

const { UpdateNotice } = await import("../../src/client/update-notice.ts");
const stub = (globalThis as Record<string, unknown>).vscodeStub as typeof vscode;

const HOUR = 3_600_000;
const NEW = "0.1.127";
const AVAILABLE = `Oracle CPQ BML Workbench ${NEW} is available. You have 0.1.126.`;
const INSTALLED = `Version ${NEW} is installed. Reload the window to use it.`;
const RELEASES = "https://github.com/singhramandeep/arganoCPQExtension/releases";
const vsix = (manifest: object): Uint8Array => createZip([{ path: "extension/package.json", data: new TextEncoder().encode(JSON.stringify(manifest)) }]);
const OURS = { publisher: "argano", name: "argano-oracle-cpq-bml", version: NEW };
const sha = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex");

let root = "";
let extensions = "";
let storage = "";
let clock = 0;
let isOn = true;
let checks = 0;
let logs: string[] = [];
/** What the user chooses, one for each message; afterwards every message is closed. */
let choices: string[] = [];
let buttons: string[][] = [];
/** What the editor does with the file it must install. */
let editorInstalls: (path: string) => void = () => undefined;
let newest: () => Promise<string>;
let file = vsix(OURS);
let checksum: string | null = sha(file);

const output = { appendLine: (line: string) => void logs.push(line) } as never;
const install = (version: string): void => {
  const folder = join(extensions, `argano.argano-oracle-cpq-bml-${version}`);
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, "package.json"), "{}");
};

function windowOf(change: Partial<UpdateNoticeParts> = {}): Notice {
  return new UpdateNotice({
    source: {
      newestVersion: () => {
        checks += 1;
        return newest();
      },
      checksumOf: async () => checksum,
      download: async () => file,
    },
    running: "0.1.126",
    startedAt: Date.now() - 1000,
    now: () => clock,
    extensions,
    storage,
    isAutomatic: () => isOn,
    output,
    ...change,
  });
}

const window = stub.window as unknown as Record<string, unknown>;
const original = { ...window };

beforeEach(() => {
  reset();
  root = mkdtempSync(join(tmpdir(), "update-notice-"));
  [extensions, storage] = [join(root, "extensions"), join(root, "storage", "updates")];
  mkdirSync(extensions);
  [clock, isOn, checks, logs, choices, buttons] = [1000 * HOUR, true, 0, [], [], []];
  newest = async () => NEW;
  file = vsix(OURS);
  checksum = sha(file);
  editorInstalls = () => install(NEW);
  const message = async (text: string, ...labels: string[]): Promise<string | undefined> => {
    seen.messages.push(text);
    buttons.push(labels);
    const choice = choices.shift();
    assert.ok(choice === undefined || labels.includes(choice), `${text} has no ${choice}`);
    return choice;
  };
  Object.assign(window, { showInformationMessage: message, showWarningMessage: message });
  stub.commands.registerCommand("workbench.extensions.installExtension", (uri: vscode.Uri) => editorInstalls(uri.fsPath));
});
afterEach(() => {
  for (const open of seen.pages) open.close();
  Object.assign(window, original);
  rmSync(root, { recursive: true, force: true });
});

const ran = (command: string): unknown[][] => seen.commands.filter(([id]) => id === command);
const downloads = (): string[] => (existsSync(storage) ? readdirSync(storage).filter((name) => !name.startsWith("shown-")) : []);
const page = (): string => seen.pages.at(-1)?.html() ?? "";

test("an older version shows the message; the newest and a newer one say nothing by themselves", async () => {
  await windowOf({ running: "0.1.99" }).checkWhenDue();
  assert.deepEqual(seen.messages, [`Oracle CPQ BML Workbench ${NEW} is available. You have 0.1.99.`]);
  assert.deepEqual(buttons, [["Install Update", "What Changed", "Later"]]);
  seen.messages = [];
  await windowOf({ running: NEW }).checkWhenDue();
  await windowOf({ running: "0.1.128" }).checkWhenDue();
  assert.deepEqual([seen.messages, logs], [[], []]);
});

test("after Later the message comes back after a day, also when the computer slept, and at the next start", async () => {
  const notice = windowOf();
  choices = ["Later"];
  await notice.checkWhenDue();
  clock += 23 * HOUR;
  await notice.checkWhenDue();
  assert.equal(seen.messages.length, 1);
  clock += 50 * HOUR;
  await notice.checkWhenDue();
  assert.equal(seen.messages.length, 2);
  clock += HOUR;
  await windowOf().checkWhenDue();
  assert.equal(seen.messages.length, 3);
});

test("windows that open together show one message, also when the minute changes between them", async () => {
  await Promise.all([windowOf(), windowOf(), windowOf()].map((notice) => notice.checkWhenDue()));
  assert.deepEqual(seen.messages, [AVAILABLE]);
  clock += 60_000;
  await windowOf().checkWhenDue();
  assert.equal(seen.messages.length, 1);
  await windowOf().checkNow();
  assert.equal(seen.messages.length, 2, "the command never looks at claims");
});

test("a window that is reloaded at once shows the message again, and another open window stays silent", async () => {
  const first = windowOf();
  const second = windowOf();
  await first.checkWhenDue();
  await second.checkWhenDue();
  second.dispose();
  await windowOf().checkWhenDue();
  assert.equal(seen.messages.length, 1, "the window with the message is still open");
  first.dispose();
  await windowOf().checkWhenDue();
  assert.equal(seen.messages.length, 2);
});

test("the message is shown when the claim cannot be written", async () => {
  writeFileSync(join(root, "storage"), "a file, not a folder");
  await windowOf().checkWhenDue();
  assert.deepEqual(seen.messages, [AVAILABLE]);
});

test("a failed automatic check writes one line to the log, and waits a day; the command shows the reason", async () => {
  newest = () => Promise.reject(new Error("GitHub answered with status 404"));
  const notice = windowOf();
  await notice.checkWhenDue();
  clock += HOUR;
  await notice.checkWhenDue();
  assert.deepEqual([seen.messages, logs, checks], [[], ["Could not check for updates: GitHub answered with status 404"], 1]);
  choices = ["See All Releases"];
  await notice.checkNow();
  assert.deepEqual(seen.messages, ["Could not check for updates: GitHub answered with status 404."]);
  assert.deepEqual(seen.opened, [RELEASES]);
});

test("with the setting off only the command looks; turned on, the window looks without a reload", async () => {
  isOn = false;
  const notice = windowOf();
  await notice.checkWhenDue();
  assert.equal(checks, 0);
  await notice.checkNow();
  assert.deepEqual([checks, seen.messages], [1, [AVAILABLE]]);
  isOn = true;
  await notice.checkWhenDue();
  assert.equal(checks, 2);
});

test("the command says that nothing is new", async () => {
  await windowOf({ running: NEW }).checkNow();
  assert.deepEqual(seen.messages, [`You have the newest version of Oracle CPQ BML Workbench (${NEW}).`]);
});

test("What Changed opens the release and shows the message again without a new check", async () => {
  choices = ["What Changed", "Later"];
  await windowOf().checkWhenDue();
  assert.deepEqual(seen.opened, [`${RELEASES}/tag/v${NEW}`]);
  assert.deepEqual([seen.messages, checks], [[AVAILABLE, AVAILABLE], 1]);
});

test("Install Update installs the checked file, deletes it, and reloads only after a click", async () => {
  const installed: boolean[] = [];
  editorInstalls = (path) => {
    installed.push(path.endsWith(`argano-oracle-cpq-bml-${NEW}.vsix`) && existsSync(path));
    install(NEW);
  };
  choices = ["Install Update", "Later"];
  await windowOf().checkWhenDue();
  assert.deepEqual([installed, seen.messages, downloads()], [[true], [AVAILABLE, INSTALLED], []]);
  assert.deepEqual(ran("workbench.action.reloadWindow"), []);
  choices = ["Install Update", "Reload Window"];
  await windowOf({ startedAt: Date.now() + HOUR }).checkNow();
  assert.equal(ran("workbench.action.reloadWindow").length, 1);
});

test("a wrong file is never installed, and the page says why", async () => {
  const cases: [Uint8Array, string | null, RegExp][] = [
    [vsix(OURS), sha(new Uint8Array()), /checksum is not the one from GitHub/],
    [vsix(OURS), null, /no checksum/],
    [vsix({ ...OURS, name: "other" }), "right", /is not Oracle CPQ BML Workbench/],
    [vsix({ ...OURS, version: "0.1.125" }), "right", /holds version 0\.1\.125/],
  ];
  for (const [bytes, given, reason] of cases) {
    [file, checksum, choices] = [bytes, given === "right" ? sha(bytes) : given, ["Install Update"]];
    await windowOf().checkNow();
    assert.match(page(), reason);
    assert.match(page(), /Download the \.vsix/);
  }
  assert.deepEqual([ran("workbench.extensions.installExtension"), downloads()], [[], []]);
});

test("when only the installation fails, the page shows where the file is", async () => {
  for (const fails of [() => assert.fail("not allowed here"), () => undefined]) {
    [editorInstalls, choices] = [fails, ["Install Update"]];
    await windowOf().checkNow();
    const path = join(storage, downloads().at(-1) ?? "", `argano-oracle-cpq-bml-${NEW}.vsix`);
    assert.ok(existsSync(path));
    await seen.pages[0].send({ type: "copyPath" });
    assert.match(page(), /already downloaded and checked/);
    assert.ok(existsSync(seen.clipboard) && page().includes("Copy Path"));
  }
  assert.match(page(), /VS Code did not install the file/);
  assert.deepEqual(ran("workbench.extensions.installExtension").length, 2, "no second try");
});

test("Cancel during the download installs nothing, leaves no file and says nothing", async () => {
  choices = ["Install Update"];
  const source = {
    newestVersion: async () => NEW,
    checksumOf: async () => checksum,
    download: (_version: string, signal: AbortSignal) =>
      new Promise<Uint8Array>((_resolve, reject) => {
        signal.addEventListener("abort", () => reject(signal.reason as Error));
        (seen.cancel as unknown as () => void)();
      }),
  };
  await windowOf({ source }).checkNow();
  assert.deepEqual([seen.messages, seen.pages, downloads(), ran("workbench.extensions.installExtension")], [[AVAILABLE], [], [], []]);
});

test("a second click while an installation runs does nothing", async () => {
  let finish = (): void => undefined;
  let started = 0;
  const source = {
    newestVersion: async () => NEW,
    checksumOf: async () => checksum,
    download: () =>
      new Promise<Uint8Array>((resolve) => {
        started += 1;
        finish = () => resolve(file);
      }),
  };
  const notice = windowOf({ source });
  choices = ["Install Update", "Install Update"];
  const first = notice.checkNow();
  while (started === 0) await new Promise((resume) => setImmediate(resume));
  await notice.checkNow();
  finish();
  await first;
  assert.equal(started, 1);
});

test("after an installation in another window this one offers only the reload", async () => {
  const notice = windowOf();
  install(NEW);
  await notice.checkWhenDue();
  assert.deepEqual([seen.messages, buttons], [[INSTALLED], [["Reload Window", "Later"]]]);
  seen.messages = [];
  await windowOf({ startedAt: Date.now() + HOUR }).checkNow();
  assert.deepEqual(seen.messages, [AVAILABLE], "it was there before the window started, so it can belong to another profile");
});

test("a folder without a readable package.json is not an installation", async () => {
  mkdirSync(join(extensions, `argano.argano-oracle-cpq-bml-${NEW}`));
  await windowOf().checkNow();
  assert.deepEqual(seen.messages, [AVAILABLE]);
});

test("clean-up keeps only fresh claims and downloads of newer versions", async () => {
  const minute = Math.floor(clock / 60_000);
  for (const name of ["0.1.126-a", "0.1.127-b", `shown-0.1.127-${minute - 3000}`, `shown-0.1.127-${minute}`]) mkdirSync(join(storage, name), { recursive: true });
  await windowOf().cleanUp();
  assert.deepEqual(readdirSync(storage).sort(), ["0.1.127-b", `shown-0.1.127-${minute}`]);
});
