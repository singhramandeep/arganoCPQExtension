import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { assistantWriteOf, denial, parseAssistantWrite } from "../../src/shared/assistant-writes.ts";
import { copilotHookFile, upsertClaudeHook, writeHookWrapper } from "../../src/shared/claude-setup.ts";
import { accessSnapshot } from "./service-contract-examples.ts";

const HERE = resolve("/work");
const script = resolve("/work/a.bml");
const claude = (tool_name: string, tool_input: object, more: object = {}) => ({ hook_event_name: "PreToolUse", session_id: "s", prompt_id: "p", tool_use_id: "u", cwd: HERE, tool_name, tool_input, ...more });

test("only tools that write, and only scripts, are looked at", () => {
  const paths = (raw: unknown) => assistantWriteOf(raw, "claudeCode", HERE)?.paths ?? null;
  for (const tool of ["Write", "Edit", "MultiEdit", "create_file", "replace_string_in_file", "insert_edit_into_file"]) assert.deepEqual(paths(claude(tool, { file_path: script, content: "secret" })), [script], tool);
  assert.equal(paths(claude("Read", { file_path: script })), null);
  assert.equal(paths(claude("Bash", { command: `echo 1 > ${script}` })), null);
  assert.equal(paths(claude("Write", { file_path: resolve("/work/a.txt"), content: "about a.bml" })), null);
  for (const raw of [null, 1, "text", {}, { tool_name: "Write" }, claude("Write", { file_path: 5 })]) assert.equal(paths(raw), null);
});

test("the ways of Copilot to name a file are understood", () => {
  const paths = (raw: unknown) => assistantWriteOf(raw, "copilot", HERE)?.paths;
  assert.deepEqual(paths({ toolName: "create", toolArgs: JSON.stringify({ path: "a.bml" }), cwd: HERE }), [script]);
  assert.deepEqual(paths(claude("multi_replace_string_in_file", { replacements: [{ filePath: script }, { filePath: script }, { filePath: resolve("/work/b.txt") }] })), [script]);
  const patch = "*** Begin Patch\n*** Update File: a.bml\n@@\n-x\n+y\n*** Add File: notes.md\n*** End Patch";
  assert.deepEqual(paths(claude("apply_patch", { input: patch })), [script]);
  assert.deepEqual(paths({ toolName: "apply_patch", toolArgs: patch, cwd: HERE }), [script]);
  assert.deepEqual(paths(claude("apply_patch", { input: "*** Update File: a.txt\n*** Move to: a.bml\n" })), [script], "a file that becomes a script");
});

test("the message to the window holds no code, and the window checks it", () => {
  const write = assistantWriteOf(claude("Write", { file_path: script, content: "SECRET" }, { hook_event_name: "PostToolUse", transcript_path: "SECRET" }), "claudeCode", HERE);
  assert.deepEqual(write, { stage: "after", assistant: "claudeCode", request: "p", session: "s", use: "u", paths: [script] });
  assert.deepEqual(parseAssistantWrite(JSON.parse(JSON.stringify(write))), write);
  for (const bad of [null, { ...write, stage: "x" }, { ...write, assistant: "x" }, { ...write, paths: [] }, { ...write, paths: ["a.txt"] }, { ...write, request: 1 }]) assert.equal(parseAssistantWrite(bad), null);
});

test("our hooks for writing come and go in the settings of Claude Code, and others stay", () => {
  const other = { matcher: "Write", hooks: [{ type: "command", command: "other" }] };
  const before = JSON.stringify({ hooks: { PostToolUse: [other] } });
  const command = '"C:\\Users\\me\\.argano-bml\\assistant-write-hook.cmd" claudeCode 0.1.129';
  const added = upsertClaudeHook(before, null, command) ?? "";
  const { hooks } = JSON.parse(added) as { hooks: Record<string, { matcher: string }[]> };
  assert.deepEqual([hooks.PreToolUse.length, hooks.PostToolUse.length, hooks.PostToolUse[1].matcher], [1, 2, "Write|Edit|MultiEdit"]);
  assert.equal(upsertClaudeHook(added, null, command), null);
  assert.deepEqual(JSON.parse(upsertClaudeHook(added, null) ?? ""), { hooks: { PostToolUse: [other] } });
});

async function runHook(command: string, args: string[], home: string, input: unknown, shell = false): Promise<{ out: string; code: number | null }> {
  const child = spawn(command, args, { env: { ...process.env, USERPROFILE: home, HOME: home }, cwd: home, shell });
  let out = "";
  child.stdout.on("data", (chunk) => (out += String(chunk)));
  child.stdin.on("error", () => undefined);
  child.stdin.end(typeof input === "string" ? input : JSON.stringify(input));
  const [code] = (await once(child, "close")) as [number | null];
  return { out, code };
}

test("the hook of Copilot runs in its shell, gives the refusal through, and never fails", async (t) => {
  const home = mkdtempSync(join(tmpdir(), "bml it's hook-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const windows = process.platform === "win32";
  // Stands for the real program: it gives back its arguments and what it was sent.
  const program = join(home, "echo.cjs");
  writeFileSync(program, 'process.stdout.write(process.argv.slice(2).join(" ") + "|" + require("node:fs").readFileSync(0, "utf8"));');
  const wrapper = writeHookWrapper(windows, process.execPath, program);
  const path = join(home, wrapper.name);
  const { hooks } = JSON.parse(copilotHookFile(path, "0.1.129")) as { hooks: Record<string, { powershell: string; bash: string; timeoutSec: number }[]> };
  assert.deepEqual(hooks.PreToolUse, hooks.PostToolUse);
  const [hook] = hooks.PreToolUse;
  assert.equal(hook.timeoutSec, 15);
  const shells = windows ? ["powershell.exe", "pwsh.exe"] : ["bash"];
  const input = { tool_name: "Write" };
  const runAll = () =>
    Promise.all(
      shells.map(async (shell) => {
        const args = windows ? ["-NoProfile", "-NonInteractive", "-Command", hook.powershell] : ["-c", hook.bash];
        // PowerShell 7 is not on every computer.
        return runHook(shell, args, home, input).catch((error: NodeJS.ErrnoException) => {
          if (shell === "pwsh.exe" && error.code === "ENOENT") return null;
          throw error;
        });
      }),
    );
  for (const result of await runAll()) if (result !== null) assert.deepEqual(result, { out: "", code: 0 }, "without the wrapper");
  writeFileSync(path, wrapper.content, { mode: 0o755 });
  for (const result of await runAll()) if (result !== null) assert.deepEqual({ ...result, out: result.out.trim() }, { out: `copilot 0.1.129|${JSON.stringify(input)}`, code: 0 });
});

test("the hook program asks the window; without one the saved access decides; any problem allows", async (t) => {
  const home = mkdtempSync(join(tmpdir(), "bml-hook-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const program = resolve("src/mcp/assistant-write-hook.ts");
  const run = (input: unknown, assistant = "claudeCode") => runHook(process.execPath, ["--experimental-strip-types", "--no-warnings", program, assistant, "0.1.129"], home, input);
  const write = claude("Write", { file_path: join(home, "a.bml"), content: "return 1;" });
  const nothing = { out: "", code: 0 };
  const folder = join(home, ".argano-bml");
  const save = (allowed: boolean): void => {
    mkdirSync(folder, { recursive: true });
    const access = { ...accessSnapshot, reviewed: true, minimumVersion: null, switches: [], limits: { day: null, month: null, usedDay: 0, usedMonth: 0 }, rules: [{ who: "person", host: null, permissions: { aiWritesBml: allowed } }] };
    writeFileSync(join(folder, "access.json"), JSON.stringify({ firstStartAt: new Date().toISOString(), lastContactAt: new Date().toISOString(), access }));
  };
  assert.deepEqual(await Promise.all([run(write), run("{ not json"), run(write, "unknown")]), [nothing, nothing, nothing], "no window and no access yet");
  save(false);
  const [refused, other, after, copilot] = await Promise.all([run(write), run(claude("Write", { file_path: join(home, "a.txt") })), run({ ...write, hook_event_name: "PostToolUse" }), run(write, "copilot")]);
  assert.match((JSON.parse(refused.out) as { hookSpecificOutput: { permissionDecisionReason: string } }).hookSpecificOutput.permissionDecisionReason, /^Refused: BML code written by AI assistants/);
  assert.equal((JSON.parse(copilot.out) as { permissionDecision: string }).permissionDecision, "deny");
  assert.deepEqual([other, after], [nothing, nothing]);
  assert.deepEqual(await run("{ not json"), nothing, "our own problem allows");
  const [left] = readdirSync(join(folder, "activity"));
  const { events } = JSON.parse(readFileSync(join(folder, "activity", left), "utf8")) as { events: { action: string; result: string; reason: string }[] };
  assert.deepEqual(events.map(({ action, result, reason }) => [action, result, reason]), [["assistantWrite", "failed", "other"]], "and is counted");

  const asked: string[] = [];
  let answer = { status: 200, body: JSON.stringify({ refusal: null }) };
  const window = createServer((request, response) => {
    let body = "";
    request.on("data", (chunk) => (body += String(chunk)));
    request.on("end", () => {
      asked.push(`${request.url} ${request.headers.authorization} ${body}`);
      response.writeHead(answer.status).end(answer.body);
    });
  });
  window.listen(0, "127.0.0.1");
  await once(window, "listening");
  t.after(() => window.close());
  mkdirSync(join(folder, "bridges"));
  writeFileSync(join(folder, "bridges", "1.json"), JSON.stringify({ pid: process.pid, port: (window.address() as AddressInfo).port, token: "T", folders: [home] }));
  assert.deepEqual(await run(write), nothing, "the window knows better than the saved access");
  assert.match(asked[0], /^\/assistant-write Bearer T /);
  assert.ok(!asked[0].includes("return 1"));
  answer = { status: 200, body: JSON.stringify({ refusal: "Refused: because" }) };
  assert.match((await run(write)).out, /Refused: because/);
  answer = { status: 500, body: "broken" };
  assert.match((await run(write)).out, /not allowed for you/, "a window with a problem: the saved access");
});

test("the wrapper succeeds also when VS Code or the extension is gone, because Copilot stops a tool when its hook fails", { skip: process.platform !== "win32" }, async (t) => {
  const home = mkdtempSync(join(tmpdir(), "bml hook "));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const crash = join(home, "crash.cjs");
  writeFileSync(crash, 'console.error("x"); process.exit(3);');
  const fine = join(home, "fine.cjs");
  writeFileSync(fine, "process.stdout.write(process.argv.slice(2).join());");
  const run = async (runtime: string, file: string) => {
    const wrapper = writeHookWrapper(true, runtime, file);
    const path = join(home, wrapper.name);
    writeFileSync(path, wrapper.content);
    return runHook(`"${path}" copilot 0.1.129`, [], home, "{}", true);
  };
  assert.deepEqual(await run(process.execPath, fine), { out: "copilot,0.1.129", code: 0 });
  assert.deepEqual(await run(process.execPath, crash), { out: "", code: 0 });
  assert.deepEqual(await run(process.execPath, join(home, "gone.cjs")), { out: "", code: 0 });
  assert.deepEqual(await run(join(home, "gone.exe"), fine), { out: "", code: 0 });
});
