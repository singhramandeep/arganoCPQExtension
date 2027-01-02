// Run All Steps, the lock on the setup steps, the seconds in a progress notification and Delete Environment Folder.
import { beforeEach, mock, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { env, output, reset, root, seen, write } from "../helpers/vscode-stub.ts";
import { ALL_SETUP_ACTIONS } from "../../src/shared/environment-setup.ts";
import type { AnySetupStep } from "../../src/shared/environment-setup.ts";
import { CONFIG_ATTRIBUTES_JSON } from "../../src/shared/config-attributes.ts";
import { elapsedText, withTook } from "../../src/shared/elapsed.ts";
import { STEP_RUN_STATE_KEY } from "../../src/shared/step-run.ts";
import type { StepOptions } from "../../src/client/step-lock.ts";

const { EnvironmentService } = await import("../../src/client/environment-service.ts");
const { runAllSteps } = await import("../../src/client/run-all-steps.ts");
const { asStep, StepLock, stepLock } = await import("../../src/client/step-lock.ts");
const { withElapsed } = await import("../../src/client/progress.ts");
const { deleteEnvironmentFolder } = await import("../../src/client/commands/delete-environment-folder.ts");

const service = new EnvironmentService({ get: async () => "secret" } as never, output);
const stub = (globalThis as unknown as { vscodeStub: { window: Record<string, unknown> } }).vscodeStub.window;
const original = { ...stub };
const ROW = { customerName: "Acme", environmentName: "DEV" };

let saved: Map<string, unknown>;
let state: { get: (key: string) => never; update: (key: string, value: unknown) => Promise<void> };
let asked: string[];
/** The answer to each question, by a part of its text. */
let answers: Record<string, string>;
/** The steps that the list shows as ticked, and those the user leaves ticked. */
let shown: AnySetupStep[];
let ticked: (step: AnySetupStep) => boolean;

beforeEach(() => {
  reset();
  Object.assign(stub, original);
  saved = new Map();
  state = { get: (key) => saved.get(key) as never, update: async (key, value) => void saved.set(key, value) };
  [asked, answers, shown, ticked] = [[], {}, [], () => true];
  stub.showQuickPick = async (items: { action: AnySetupStep; picked: boolean }[]) => {
    shown = items.filter((i) => i.picked).map((i) => i.action);
    return items.filter((i) => ticked(i.action));
  };
  stub.showWarningMessage = async (text: string, options?: unknown) => {
    seen.messages.push(text);
    if (typeof options === "object") asked.push(text);
    return Object.entries(answers).find(([part]) => text.includes(part))?.[1];
  };
});

async function runAll({ outcome = () => true }: { outcome?: (step: AnySetupStep, options: StepOptions) => boolean } = {}): Promise<{ step: AnySetupStep; options: StepOptions }[]> {
  const ran: { step: AnySetupStep; options: StepOptions }[] = [];
  const environment = service.findEnvironment("Acme", "DEV")!.environment;
  await runAllSteps(
    {
      service,
      output,
      state: state as never,
      lock: { show: () => undefined },
      runStep: async (step, options) => {
        ran.push({ step, options });
        return outcome(step, options);
      },
    },
    "Acme",
    environment,
  );
  return ran;
}
const FIRST_TICKS = ALL_SETUP_ACTIONS.filter((step) => step !== "getUsersAndGroups");
const noFamilies = (step: AnySetupStep): boolean => step !== "fetchConfigAttributes" && step !== "getUsersAndGroups";

test("Run All Steps runs the ticked steps in order, asks nothing when nothing can be lost, and remembers the ticks", async () => {
  ticked = noFamilies;
  const ran = await runAll();
  assert.deepEqual(shown, FIRST_TICKS, "all steps but the one for personal data are ticked the first time");
  assert.deepEqual(ran.map((r) => r.step), ALL_SETUP_ACTIONS.filter(noFamilies));
  assert.deepEqual(asked, []);
  assert.equal(ran[1].options.replaceAllCode, true);
  assert.match(seen.messages.at(-1) ?? "", /^Run All Steps finished 7 steps for Acme \/ DEV\./);
  await runAll();
  assert.deepEqual(shown, ALL_SETUP_ACTIONS.filter(noFamilies));
});

test("the product families of the last time are used again without a question", async () => {
  ticked = (step) => step === "fetchConfigAttributes";
  write(`metadata/${CONFIG_ATTRIBUTES_JSON}`, JSON.stringify({ fetchedAt: "2026-01-01", environment: "DEV", families: [{ variableName: "lamps", label: "Lamps", isChosen: true }], isAllProductsKnown: false, products: [] }));
  assert.equal((await runAll())[0].options.families, "last");
});

test("the download needs no question, because it does not replace changes of the user", async () => {
  ticked = (step) => step === "downloadEnvironment";
  assert.equal((await runAll()).length, 1);
  assert.deepEqual(asked, []);
});

test("folders of processes that are not selected are deleted only when the user chooses that", async () => {
  ticked = (step) => step === "downloadEnvironment";
  write("commerceAndDocuments/processDefinition/beta/transaction/libraries/x/x.bml", "");
  assert.deepEqual(await runAll(), [], "Cancel stops everything");
  answers = { "Delete the folders": "Keep Folders" };
  assert.deepEqual((await runAll())[0].options.agreedFolders, []);
  answers = { "Delete the folders": "Delete Folders" };
  assert.deepEqual((await runAll())[0].options.agreedFolders?.map((f) => f.replace(/\\/g, "/")), ["commerceAndDocuments/processDefinition/beta"]);
});

test("a required step that fails ends the run; an optional one does not, unless it was cancelled", async () => {
  ticked = noFamilies;
  const required = await runAll({ outcome: (step) => step !== "fetchAttributes" });
  assert.equal(required.at(-1)?.step, "fetchAttributes");
  assert.match(seen.messages.at(-1) ?? "", /stopped at Step 4: .* Finished: Step 1: .*Step 2: .*Step 3: /);
  const optional = await runAll({ outcome: (step) => step !== "getAllCode" });
  assert.equal(optional.length, 7);
  assert.match(seen.messages.at(-1) ?? "", /finished 6 steps .*Step 2: Get All Code did not finish/);
  const cancelled = await runAll({
    outcome: (step, options) => {
      if (step === "getAllCode") options.onCancel?.();
      return step !== "getAllCode";
    },
  });
  assert.equal(cancelled.length, 2);
});

test("a cancelled step ends the run also when it saved a part, and the message names what did not finish", async () => {
  ticked = noFamilies;
  const ran = await runAll({
    outcome: (step, options) => {
      if (step === "fetchDataTables") options.onCancel?.();
      return step !== "getAllCode";
    },
  });
  assert.equal(ran.at(-1)?.step, "fetchDataTables");
  const message = seen.messages.at(-1) ?? "";
  assert.match(message, /stopped at Step \d: .* Step 2: Get All Code did not finish/);
  assert.doesNotMatch(message.split("Finished:")[1], /Data Tables/);
});

test("missing system attributes are asked about before the first step", async () => {
  ticked = (step) => step === "analyzeCode";
  assert.deepEqual(await runAll(), [], "Cancel stops everything");
  answers = { "Run Step 3": "Run It Too" };
  assert.deepEqual((await runAll()).map((r) => r.step), ["fetchSystemAttributes", "analyzeCode"]);
  asked.length = 0;
  write("metadata/system-attributes.json", JSON.stringify({ systemAttributes: [{ variableName: "_flag", label: "", description: "", type: null }] }));
  assert.deepEqual((await runAll()).map((r) => r.step), ["analyzeCode"]);
  assert.deepEqual(asked, []);
});

test("the message at the end names product families that are new in CPQ", async () => {
  ticked = noFamilies;
  await runAll({ outcome: (step, options) => (step === "getAllCode" && options.onNote?.("New product families, read too: Lamps (lamps)."), true) });
  assert.match(seen.messages.at(-1) ?? "", /finished 7 steps .*New product families, read too: Lamps \(lamps\)\./);
});

test("one step runs at a time, and a part of a run does not wait for itself", async () => {
  let finish = (_ok: boolean): void => undefined;
  const slow = asStep("analyzeCode", () => new Promise<boolean>((done) => (finish = done)));
  const other = asStep("fetchDataTables", async () => true);
  const first = slow({ customer: "Acme", environment: { name: "DEV" } });
  assert.equal(stepLock.running?.action, "analyzeCode");
  assert.equal(await other(ROW), false);
  assert.match(seen.messages.at(-1) ?? "", /^Step 8: Analyze Code of Acme \/ DEV is still running \(0 s\)/);
  assert.equal(await other(ROW, { isPart: true }), true);
  finish(true);
  assert.equal(await first, true);
  assert.equal(stepLock.running, null);
  await assert.rejects(new StepLock().run({ action: null, title: "", place: "" }, () => Promise.reject(new Error("x"))));
  assert.equal(await other(ROW), true, "free again");
});

test("a progress notification counts the seconds behind its message", async () => {
  mock.timers.enable({ apis: ["setInterval", "Date"] });
  try {
    const texts: (string | undefined)[] = [];
    stub.withProgress = (_options: unknown, run: (progress: unknown) => unknown) => run({ report: ({ message }: { message?: string }) => texts.push(message) });
    let finish = (): void => undefined;
    const running = withElapsed({ location: 1 } as never, async (progress) => {
      progress.report({ message: "Extracting files" });
      await new Promise<void>((done) => (finish = done));
    });
    mock.timers.tick(1000);
    mock.timers.tick(1000);
    finish();
    await running;
    mock.timers.tick(5000);
    assert.deepEqual(texts, ["Extracting files", "Extracting files · 1 s", "Extracting files · 2 s"]);
  } finally {
    mock.timers.reset();
  }
  assert.deepEqual([elapsedText(12_900), elapsedText(65_000)], ["12 s", "1 min 5 s"]);
  assert.equal(withTook("Saved.", Date.now()), "Saved.");
  assert.match(withTook("Saved.", Date.now() - 3500), /^Saved\. Took 3 s\.$/);
});

test("the notifications of a step go on counting from its start, and show the total during Run All Steps", async () => {
  mock.timers.enable({ apis: ["setInterval", "Date"] });
  const withProgress = stub.withProgress;
  try {
    const texts: string[] = [];
    stub.withProgress = (_options: unknown, task: (p: unknown, t: unknown) => unknown) => task({ report: ({ message }: { message?: string }) => texts.push(message ?? "") }, {});
    const show = (seconds: number) =>
      withElapsed({ location: 1 } as never, async (progress) => {
        progress.report({ message: "Busy" });
        for (let i = 0; i < seconds; i++) mock.timers.tick(1000);
      });
    await stepLock.run({ action: "downloadEnvironment", title: "Step", place: "" }, async () => {
      await show(2);
      mock.timers.tick(3000);
      await show(1);
    });
    assert.deepEqual(texts, ["Busy", "Busy · 1 s", "Busy · 2 s", "Busy · 5 s", "Busy · 6 s"]);
    texts.length = 0;
    await stepLock.run({ action: null, title: "All", place: "" }, async () => {
      const run = { startedAt: Date.now(), steps: ["downloadEnvironment", "analyzeCode"] as AnySetupStep[] };
      stepLock.show({ action: "downloadEnvironment", title: "1", place: "", run });
      mock.timers.tick(65_000);
      stepLock.show({ action: "analyzeCode", title: "8", place: "", run });
      await show(1);
    });
    assert.deepEqual(texts, ["Busy · Step 8: 0 s · Total: 1 min 5 s", "Busy · Step 8: 1 s · Total: 1 min 6 s"]);
    texts.length = 0;
    await show(1);
    assert.deepEqual(texts, ["Busy", "Busy · 1 s"], "something else starts at 0");
  } finally {
    stub.withProgress = withProgress;
    mock.timers.reset();
  }
});

test("steps that do not finish in Run All Steps are remembered, also after a cancel", async () => {
  ticked = (step) => step === "downloadEnvironment" || step === "fetchDataTables" || step === "analyzeCode";
  write("metadata/system-attributes.json", JSON.stringify({ attributes: [] }));
  answers = { "Run ": "Run It Too" };
  await runAll({ outcome: (step, options) => (step === "fetchDataTables" && options.onCancel?.(), true) });
  // The page takes a finished step out of the list; here only the run itself writes it.
  assert.ok((saved.get("argano.bml.pendingSteps") as Record<string, string[]>)["Acme/DEV"].includes("fetchDataTables"));
});

test("Delete Environment Folder says what is lost, deletes only after a yes, and the steps count as not run", async () => {
  write("developerTools/bmlLibrary/tax/tax.bml", "return 1;");
  write("open-workspace/Util Library Function/copy.bml", "return 1;");
  saved.set(STEP_RUN_STATE_KEY, { "Acme/DEV/analyzeCode": { endedAt: 1, durationMs: 1 }, "Acme/TEST/analyzeCode": { endedAt: 1, durationMs: 1 } });
  let detail = "";
  const warn = stub.showWarningMessage as (text: string, options: unknown) => Promise<string | undefined>;
  stub.showWarningMessage = (text: string, options: { detail: string }) => ((detail = options.detail), warn(text, options));
  const forgotten: string[] = [];
  const deps = { service, versions: { forgetFolder: async (folder: string) => void forgotten.push(folder) }, tracker: { countUndeployed: async (paths: readonly string[]) => paths.length }, users: { forget: async ({ environment }: { environment: string }) => void forgotten.push(environment) }, state: state as never, lock: new StepLock(), output };
  assert.equal(await deleteEnvironmentFolder(deps, ROW), false);
  assert.match(detail, /1 script not deployed, 1 copy in the Open Workspace/);
  assert.ok(existsSync(env));
  answers = { "Delete the folder of": "Delete Folder" };
  assert.equal(await deleteEnvironmentFolder(deps, ROW), true);
  assert.ok(!existsSync(env) && existsSync(root));
  assert.deepEqual(forgotten, [env, "DEV"], "the users of production in memory go too");
  assert.match(detail, /users and groups/);
  assert.deepEqual(Object.keys(saved.get(STEP_RUN_STATE_KEY) as object), ["Acme/TEST/analyzeCode"]);
});

test("the folder that is open in VS Code is never deleted", async () => {
  answers = { "Delete the folder of": "Delete Folder" };
  const deps = { service: { environmentFolder: () => root, labelOf: () => "Acme / DEV" }, versions: { forgetFolder: async () => undefined }, tracker: { countUndeployed: async () => 0 }, users: { forget: async () => undefined }, state: state as never, lock: new StepLock(), output };
  assert.equal(await deleteEnvironmentFolder(deps, ROW), false);
  assert.deepEqual(asked, []);
  assert.ok(existsSync(root));
});

test("a step without an environment in its command succeeds only for the one that the user picked", async (t) => {
  const places: string[] = [];
  t.mock.method(stepLock, "succeeded", ({ place }: { place: string }) => void places.push(place));
  await asStep("analyzeCode", async () => {
    stepLock.picked("Acme/DEV");
    stepLock.picked("Acme/TEST");
    return true;
  })();
  assert.deepEqual(places, ["Acme/DEV"]);
});
