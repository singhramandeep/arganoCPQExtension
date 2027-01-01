// The console in a real browser (Edge or Chrome, without a window), with the real database functions. `npm run test:console`
// in `service/`. With a folder as argument it also saves a picture of each page.

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
// @ts-expect-error A script without types.
import { startConsole } from "../../scripts/console.mjs";
import { addDemoData, addHistory, ALL_PEOPLE, BAD_NAME, keyOf } from "./demo-data.ts";
import { CODE, FakeSupabase, PASSWORD } from "./fake-supabase.ts";

const BROWSERS = [process.env.BROWSER_PATH, "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", "C:/Program Files/Google/Chrome/Application/chrome.exe", "/usr/bin/google-chrome", "/usr/bin/chromium"];
const pictures = process.argv[2];

const browserPath = BROWSERS.find((path) => path !== undefined && existsSync(path));
if (browserPath === undefined) throw new Error("No browser was found. Set BROWSER_PATH to Edge or Chrome.");

const supabase = await FakeSupabase.start();
await addDemoData(supabase.db);
await addHistory(supabase.db);
const site = (await startConsole({ port: 0 })) as { url: string; stop: () => void };
const profile = mkdtempSync(join(tmpdir(), "bml-console-"));
const downloads = mkdtempSync(join(tmpdir(), "bml-console-csv-"));
const browser = spawn(browserPath, ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--no-first-run", "--window-size=1400,1000", site.url], { stdio: "ignore" });

async function until<T>(what: string, read: () => Promise<T | undefined> | T | undefined, ms = 15_000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const found = await Promise.resolve(read()).catch(() => undefined);
    if (found !== undefined && found !== false) return found as T;
    if (Date.now() > end) throw new Error(`Timed out: ${what}`);
    await wait(50);
  }
}

const port = await until("the browser", () => (existsSync(join(profile, "DevToolsActivePort")) ? readFileSync(join(profile, "DevToolsActivePort"), "utf8").split("\n")[0] : undefined));
const target = await until("the page", async () => ((await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()) as { type: string; url: string; webSocketDebuggerUrl: string }[]).find((one) => one.type === "page" && one.url.startsWith(site.url)));
const socket = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((done) => socket.addEventListener("open", done, { once: true }));
let lastId = 0;
const waiting = new Map<number, (result: any) => void>();
const problems: string[] = [];
const questions: string[] = [];
socket.addEventListener("message", ({ data }) => {
  const message = JSON.parse(String(data));
  if (message.id !== undefined) waiting.get(message.id)?.(message.result ?? message.error);
  if (message.method === "Runtime.exceptionThrown") problems.push(JSON.stringify(message.params.exceptionDetails.exception?.description ?? message.params));
  if (message.method === "Log.entryAdded" && message.params.entry.level === "error" && !/status of 4\d\d/.test(message.params.entry.text)) problems.push(message.params.entry.text);
  if (message.method === "Page.javascriptDialogOpening") {
    questions.push(message.params.message);
    void send("Page.handleJavaScriptDialog", { accept: true });
  }
});
const send = (method: string, params: object = {}): Promise<any> => new Promise((done) => {
  const id = (lastId += 1);
  waiting.set(id, done);
  socket.send(JSON.stringify({ id, method, params }));
});
const run = async (expression: string): Promise<any> => {
  const { result, exceptionDetails } = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
  if (exceptionDetails !== undefined) throw new Error(exceptionDetails.exception?.description ?? "The page refused the script");
  return result.value;
};
const text = (): Promise<string> => run("document.body.innerText");
const idle = (): Promise<unknown> => until("the page to finish", async () => ((await run(`document.querySelector("[aria-busy]") === null`)) ? true : undefined));
const shows = (part: string | RegExp): Promise<unknown> => until(`the text ${part}`, async () => ((typeof part === "string" ? (await text()).includes(part) : part.test(await text())) ? true : undefined)).catch(async (error) => { throw new Error(`${error.message}\n${(await text()).slice(0, 1500)}`); });
/** Clicks the button with this text, inside the first element that matches `within`. */
const click = async (label: string, within = "body"): Promise<void> => {
  assert.equal(await run(`(() => { const all = [...document.querySelectorAll(${JSON.stringify(within)})].flatMap((e) => [...e.querySelectorAll("button, summary")]); const found = all.find((b) => b.innerText.trim().split("\\n")[0] === ${JSON.stringify(label)}); found?.click(); return found !== undefined; })()`), true, `button ${label} in ${within}`);
  await wait(20);
  await idle();
};
/** Fills in a form and sends it, as the browser does: with its own checks of the fields. */
const fill = async (form: string, values: Record<string, string>): Promise<void> => {
  const isValid = await run(`(() => { const form = document.querySelector(${JSON.stringify(`form[data-form="${form}"]`)}); for (const [name, value] of Object.entries(${JSON.stringify(values)})) form.elements[name].value = value; const ok = form.checkValidity(); form.requestSubmit(); return ok; })()`);
  assert.equal(isValid, true, `the fields of ${form}`);
  await wait(20);
  await idle();
};
const picture = async (name: string, isWhole = false): Promise<void> => {
  if (pictures === undefined) return;
  mkdirSync(pictures, { recursive: true });
  await run("window.scrollTo(0, 0)");
  await wait(250);
  writeFileSync(join(pictures, `${name}.png`), Buffer.from((await send("Page.captureScreenshot", { format: "png", captureBeyondViewport: isWhole })).data, "base64"));
};
let count = 0;
const check = async (name: string, work: () => Promise<void>): Promise<void> => {
  await work();
  count += 1;
  console.log(`  ok - ${name}`);
};
const rows = (sql: string): Promise<any[]> => supabase.db.rows(sql);
const personId = async (machine: string): Promise<string> => (await rows(`select person_id as id from access.computers where machine_name = '${machine}' limit 1`))[0].id;
const accessOn = async (machine: string): Promise<any> => (await supabase.db.call("ext_check_write", { contract: 1, computerKey: keyOf(machine) })).access;

try {
  await send("Page.enable");
  await send("Runtime.enable");
  await send("Log.enable");
  await send("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: downloads });

  await check("signing in needs the password and the authenticator, and the secret key is refused", async () => {
    await shows("Access console");
    await picture("sign-in");
    await fill("signIn", { url: supabase.url, key: "sb_secret_x", email: "admin@example.com", password: PASSWORD });
    await shows("This is a secret key");
    await fill("signIn", { url: supabase.url, key: "sb_publishable_x", email: "admin@example.com", password: "wrong" });
    await shows("The email or the password is not right.");
    await fill("signIn", { url: supabase.url, key: "sb_publishable_x", email: "admin@example.com", password: PASSWORD });
    await shows("Scan this code");
    assert.equal(await until("the QR code", async () => ((await run(`document.querySelector("img.qr").naturalWidth`)) > 0 ? true : undefined)), true);
    await fill("code", { code: "000000" });
    await shows("The code is not right.");
    await fill("code", { code: CODE });
    await shows("people used the extension in the last 30 days");
  });

  await check("the Dashboard shows the five answers, for each period and customer", async () => {
    for (const part of ["Path to CPQ", "Active people", "Who writes the code", "Quality", "Hours saved (estimate)", "Needs attention"]) await shows(part);
    const isDrawn = (): Promise<boolean> => run(`[...document.querySelectorAll("[data-chart]")].every((box) => box.querySelector("svg") !== null)`);
    await picture("dashboard", true);
    for (const days of ["7 days", "90 days"]) {
      await click(days, ".top");
      await shows(`in the last ${days}`);
      assert.equal(await isDrawn(), true);
      assert.doesNotMatch(await run("document.body.innerHTML"), /NaN|undefined|Infinity/);
    }
    await picture("dashboard-90", true);
    await click("Borealis", "main");
    await shows(/worked for Borealis in the last 90 days/);
    await click("30 days", ".top");
    await run(`document.querySelector('.chip [data-do="customer"]').click()`);
    await shows("people used the extension in the last 30 days");
  });

  await check("the hours saved follow the numbers, and count for everyone after Save", async () => {
    const range = (): Promise<string> => run(`document.querySelector("[data-range]").textContent`);
    const before = await range();
    await run(`(() => { const box = document.querySelector('form[data-form="assumptions"] [name="search"]'); box.value = "120"; box.dispatchEvent(new Event("input", { bubbles: true })); })()`);
    const typed = await range();
    assert.notEqual(typed, before);
    await click("Save these numbers");
    await shows("The numbers are saved.");
    assert.equal(await range(), typed);
  });

  await check("the PDF has two pages, in light colours and without a name, a computer or a script", async () => {
    await run("window.print = () => undefined");
    await click("Dark mode");
    await picture("dashboard-dark", true);
    await click("Save as PDF");
    const paper: string = await run(`document.querySelector("#print").textContent`);
    for (const secret of ["Alex Example", "Dana Sample", "ACME-PC", "EX-PC", "203.0.113", "calc", "taxTable", "priceLines"]) assert.equal(paper.includes(secret), false, secret);
    assert.ok(paper.includes("Borealis") && paper.includes("Page 2 of 2"));
    assert.equal(await run("document.documentElement.dataset.theme"), "dark");
    await click("Light mode");
    const pdf = Buffer.from((await send("Page.printToPDF", { preferCSSPageSize: true, printBackground: true })).data, "base64");
    if (pictures !== undefined) writeFileSync(join(pictures, "report.pdf"), pdf);
    assert.equal(pdf.toString("latin1").match(/\/Type\s*\/Page\b/g)?.length, 2);
  });

  await check("a name of a user is only text", async () => {
    await click("People", "nav");
    await shows("Alex Example");
    assert.ok((await text()).includes(BAD_NAME));
    assert.equal(await run("document.title"), "Access console");
    assert.equal(await run(`document.querySelectorAll("img").length`), 0);
    await picture("people");
  });

  await check("two computers of one person are merged, and split again", async () => {
    const laptop = await personId("ACME-LAPTOP");
    await run(`document.querySelector('main [data-do="openPerson"][data-id="${laptop}"]').click()`);
    await shows("May be the same person as");
    await picture("person", true);
    await click("Merge", "main");
    await picture("merge");
    await fill("merge", { into: await personId("ACME-PC-01") });
    await shows("The two people are merged.");
    await shows("2 computers");
    assert.equal(await personId("ACME-LAPTOP"), await personId("ACME-PC-01"));
    assert.match(questions.at(-1) ?? "", /All computers and activity go to/);
    await click("Split off as another person");
    await shows("The computer is a person of its own now.");
    assert.notEqual(await personId("ACME-LAPTOP"), await personId("ACME-PC-01"));
  });

  await check("Different key is answered, and a person is marked as reviewed", async () => {
    await click("Inbox", "nav");
    await shows("The last deploy of taxTable to production failed");
    await picture("inbox");
    await click("Another computer");
    await shows("The computer is a person of its own now.");
    assert.equal((await rows("select 1 from access.installations where not confirmed")).length, 0);
    await click("Mark all as reviewed");
    await shows("people are marked as reviewed.");
    assert.equal((await rows("select 1 from access.people where not reviewed")).length, 0);
  });

  await check("a rule for everyone says first how many people it concerns, and the extension gets it", async () => {
    await click("Environments", "nav");
    await shows("All environments");
    await run(`document.querySelector('button.cell[data-target="everyone:"][data-host="acme.example.com"]').click()`);
    await shows("Acme PROD, acme.example.com");
    await picture("environments");
    await fill("rule", { level: "readOnly", bmlSearch: "no" });
    await shows("The access is saved.");
    assert.match(questions.at(-1) ?? "", new RegExp(`^Everyone: this changes something for ${ALL_PEOPLE} of ${ALL_PEOPLE} people`));
    assert.deepEqual((await accessOn("ACME-PC-03")).rules, [{ who: "everyone", host: "acme.example.com", level: "readOnly", permissions: { bmlSearch: false } }]);
    await shows("Read-only, 1 off");
    assert.equal(await run(`document.activeElement?.dataset.host`), "acme.example.com", "the focus goes back to the cell");
    await run(`document.querySelector('button.cell[data-target="everyone:"][data-host="acme.example.com"]').click()`);
    await wait(50);
    await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
    await until("the panel to close", async () => ((await run(`document.querySelector("#panel") === null`)) === true ? true : undefined));
  });

  await check("a site gets its customer and type, and a new one is added", async () => {
    await run(`document.querySelector('button.site[data-host="acme-test.example.com"]').click()`);
    await shows("Save site");
    await fill("site", { customer: "Acme", type: "TEST" });
    await shows("The site is saved.");
    assert.deepEqual(await rows("select customer, type from access.sites where host = 'acme-test.example.com'"), [{ customer: "Acme", type: "TEST" }]);
    await click("Add a site");
    await fill("site", { host: "not a site" });
    await shows("This is not a site address.");
    assert.equal(await run(`document.querySelector('#panel [name="host"]').value`), "not a site", "what was entered stays");
    await fill("site", { host: "https://echo-dev.example.com/admin", customer: "Echo", type: "DEV" });
    await shows("Echo");
  });

  await check("a group gets people, a rule and a limit", async () => {
    await click("Groups and limits", "nav");
    await click("New group");
    await fill("group", { name: "Deployers" });
    await shows("The group is saved.");
    await click("People", "nav");
    await click("Billie Example");
    const [{ id }] = await rows("select id from access.groups");
    await click("Change group");
    await fill("person", { groupId: id });
    await click("Environments", "nav");
    await run(`document.querySelector('button.cell[data-target="group:${id}"][data-host="acme.example.com"]').click()`);
    await shows("Group Deployers");
    await fill("rule", { level: "readWrite" });
    await shows("The access is saved.");
    assert.match(questions.at(-1) ?? "", new RegExp(`1 of ${ALL_PEOPLE} people`));
    await click("Groups and limits", "nav");
    await run(`document.querySelector('[data-panel="limit"][data-target="everyone:"]').click()`);
    await shows("Each month");
    await fill("limit", { day: "20" });
    await shows("The limit is saved.");
    assert.deepEqual([(await accessOn("ACME-PC-01")).limits.day, (await accessOn("ACME-PC-01")).limits.month], [20, null]);
    await picture("groups");
  });

  await check("a message, a switch and a minimum version arrive", async () => {
    await click("Messages", "nav");
    await click("New message");
    await picture("message");
    await fill("message", { target: "everyone:", kind: "important", title: "Freeze on Friday", text: "No deploys on PROD.", link: "https://intranet.example.com/freeze" });
    await shows("The message is sent.");
    await picture("messages");
    await click("Switches and versions", "nav");
    await run(`document.querySelector('.switch[data-permission="aiExtension"]').click()`);
    await shows("Reason that the user sees");
    await fill("switch", { toVersion: "0.1.130", reason: "Problem in 0.1.129, please update" });
    await shows("The feature is switched off.");
    assert.match(questions.at(-1) ?? "", new RegExp(`${ALL_PEOPLE} of ${ALL_PEOPLE} people use such a version`));
    await fill("settings", { minimumVersion: "0.1.129", accessForNew: "readOnly" });
    await shows("The settings are saved.");
    const access = await accessOn("ACME-PC-01");
    assert.deepEqual([access.messages[0].title, access.switches[0].permission, access.minimumVersion, access.accessForNew], ["Freeze on Friday", "aiExtension", "0.1.129", "readOnly"]);
    assert.equal(await run(`document.querySelector('.switch[data-permission="aiExtension"]').getAttribute("aria-checked")`), "false");
    await picture("switches", true);
  });

  await check("the activity can be filtered and saved, and a name is never a formula in the CSV", async () => {
    await click("Activity", "nav");
    await shows("Validate on CPQ Server");
    await picture("activity");
    await click("Save all entries as CSV");
    await click("Save days as CSV");
    const files = await until("the two files", () => { const all = readdirSync(downloads).filter((name) => name.endsWith(".csv")); return all.length === 2 ? all : undefined; });
    const all = files.map((name) => readFileSync(join(downloads, name), "utf8"));
    for (const csv of all) assert.doesNotMatch(csv, /(^|,|\n)"[=+\-@]/);
    assert.ok(all.some((csv) => csv.includes(`"'=HYPERLINK(""x"")`)) && all.some((csv) => csv.includes(`"'@SUM(A1)`)));
    await run(`(() => { const box = document.querySelector('form[data-form="filter"] [name="result"]'); box.value = "refused"; box.dispatchEvent(new Event("change", { bubbles: true })); })()`);
    await until("only refused entries", async () => ((await text()).includes("Validate on CPQ Server") ? undefined : true));
    await shows("Refused: the environment is Read-only");
    await run(`document.querySelector('.chip [data-do="clearFilter"]').click()`);
    await shows("Validate on CPQ Server");
    await click("Columns");
    await run(`document.querySelector("#column-totals-generations").click()`);
    assert.equal(await run(`document.querySelector("#sort-totals-generations") === null`), true);
    await run(`document.querySelector("#sort-totals-actions").click()`);
    await until("the sorted table", async () => ((await run(`document.querySelector("#sort-totals-actions").closest("th").getAttribute("aria-sort")`)) === "descending" ? true : undefined));
  });

  await check("every change is in the Change log, in words", async () => {
    await click("Change log", "nav");
    for (const part of ["Changed access: Everyone, acme.example.com: Read-only, BML Search: not allowed", "Merged two people", "Sent a message to Everyone: Freeze on Friday", "Changed an AI limit: Everyone: 20 a day", "minimum version 0.1.129"]) await shows(part);
    const changes = supabase.calls.filter((name) => !["admin_people", "admin_state", "admin_days", "admin_events", "admin_change_log", "admin_dashboard", "admin_inbox"].includes(name) && name.startsWith("admin_")).length;
    assert.equal((await rows("select 1 from access.change_log")).length, changes);
    await picture("change-log");
    // A small window: nothing may be wider than it, apart from tables that scroll.
    await send("Emulation.setDeviceMetricsOverride", { width: 420, height: 900, deviceScaleFactor: 1, mobile: false });
    for (const page of ["Dashboard", "Environments", "Activity", "Groups and limits"]) {
      await click(page, "nav");
      await picture(`narrow-${page.split(" ")[0]?.toLowerCase()}`, true);
      assert.ok((await run("document.documentElement.scrollWidth")) <= 420, `${page} is too wide`);
    }
    await send("Emulation.clearDeviceMetricsOverride");
  });

  await check("after a reload the sign-in is still there, each renewal works once, and a database without functions says what to run", async () => {
    for (let times = 0; times < 2; times += 1) {
      await run("document.body.dataset.old = 1");
      await send("Page.reload");
      await until("the new page", async () => ((await run("document.body?.dataset.old === undefined")) ? true : undefined));
      await shows("people used the extension");
    }
    assert.doesNotMatch(await run("JSON.stringify(localStorage)"), /correct horse/);
    supabase.isSetUp = false;
    await click("Refresh");
    await shows("npm run service:setup");
    supabase.isSetUp = true;
  });
  await check("signing out forgets everything", async () => {
    await click("Sign out");
    await shows("Password");
    assert.equal(await run(`JSON.stringify(Object.keys(localStorage).sort()) + sessionStorage.length`), `["access-console-email","access-console-site","access-console-tables","access-console-theme"]0`);
    await send("Page.reload");
    await shows("Password");
    assert.equal(await run(`document.querySelector("[name=email]").value`), "admin@example.com");
    assert.doesNotMatch(await run(`localStorage.getItem("access-console-site")`), /token|password/i);
  });
  assert.deepEqual(problems, [], "nothing went wrong in the page, also not with its security policy");
  console.log(`\nconsole: passed (${count} checks)`);
} catch (error) {
  console.error(error);
  console.error("Problems in the page:", problems);
  process.exitCode = 1;
} finally {
  socket.close();
  browser.kill();
  site.stop();
  supabase.stop();
  await wait(500);
  for (const folder of [profile, downloads]) rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}
