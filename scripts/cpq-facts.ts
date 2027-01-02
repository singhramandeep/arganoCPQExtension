// Answers tests 2 and 3 of docs/spec-safe-updates.md on a real non-production site: can one script be read without the full download?
// Only GET requests. Nothing is saved. The output has counts only: no code, names or addresses, so it can be pasted anywhere.
//
//   node --use-system-ca scripts/cpq-facts.ts
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline/promises";
import { pathToFileURL } from "node:url";
import { cpqAuthHeader, CpqHttpError, cpqRequest, downloadAdminMeta, fetchAllPages, fetchAllScripts, JSON_TIMEOUT_MS, readBoundedJson } from "../src/client/cpq-api.ts";
import { cpqRestBase, parseCustomers } from "../src/shared/environments.ts";
import type { Environment } from "../src/shared/environments.ts";
import { isBmlPath } from "../src/shared/file-kinds.ts";
import { extractZip } from "../src/shared/zip.ts";

type Json = Record<string, unknown>;
interface Script {
  key: string;
  isUtil: boolean;
  name: string;
  code: string;
  meta: Json | null;
}
interface Snapshot {
  scripts: Script[];
  /** Null: the request does not work on this site. */
  utilList: Json[] | null;
  search: Json[] | null;
}

const UTILS_AT_MOST = 20;
const lines = (text: unknown): string => String(text ?? "").replace(/\r\n?/g, "\n");
const isObject = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value);

async function get(env: Environment, password: string, path: string): Promise<unknown> {
  const headers = { Authorization: await cpqAuthHeader(env, password), Accept: "application/json" };
  return cpqRequest({ call: "searchScripts", env }, `${cpqRestBase(env)}${path}`, { method: "GET", headers }, JSON_TIMEOUT_MS, async (response) => {
    if (!response.ok) throw new CpqHttpError("The request failed", response.status);
    return readBoundedJson(response);
  });
}

/** An error without the address or the answer of the site. */
const reason = (error: unknown): string => (error instanceof CpqHttpError ? `HTTP ${error.status}` : error instanceof Error ? error.name : "unknown error");

export async function run(env: Environment, password: string, ask: (question: string) => Promise<unknown>, say: (line: string) => void): Promise<void> {
  const timed = async <T>(what: string, work: () => Promise<T>): Promise<T | null> => {
    const started = Date.now();
    try {
      const result = await work();
      say(`  ${what}: ${((Date.now() - started) / 1000).toFixed(1)} s`);
      return result;
    } catch (error) {
      say(`  ${what}: does not work (${reason(error)})`);
      return null;
    }
  };

  const snapshot = async (): Promise<Snapshot | null> => {
    const zip = await timed("full download", () => downloadAdminMeta(env, password));
    if (zip === null) return null;
    const entries = extractZip(zip);
    const texts = new Map(entries.map(({ path, data }) => [path, new TextDecoder().decode(data)]));
    const scripts = entries.filter(({ path }) => isBmlPath(path)).map(({ path }): Script => {
      const metaText = texts.get(path.replace(/\.bml$/i, "-meta.json"));
      let meta: Json | null = null;
      try {
        const value: unknown = metaText === undefined ? null : JSON.parse(metaText);
        meta = isObject(value) ? value : null;
      } catch {
        // Counted as a script without a Meta file.
      }
      return { key: path, isUtil: /bmlLibrary\//i.test(path), name: path.split("/").pop()?.replace(/\.bml$/i, "") ?? "", code: texts.get(path) ?? "", meta };
    });
    const list = await timed("list of Util libraries", () => fetchAllPages(async (offset, limit) => (await get(env, password, `/bml/library/functions?offset=${offset}&limit=${limit}`)) as { items?: Json[]; hasMore?: boolean }, 200));
    const search = await timed("list of all scripts", async () => (await fetchAllScripts(env, password)).filter(isObject));
    return { scripts, utilList: list, search };
  };

  const oneUtil = async (name: string): Promise<Json | string> => {
    try {
      const value = await get(env, password, `/bml/library/functions/${encodeURIComponent(name)}`);
      return isObject(value) ? value : "no object";
    } catch (error) {
      return reason(error);
    }
  };

  const compareUtils = async (scripts: readonly Script[]): Promise<void> => {
    const count = { same: 0, sameButEnds: 0, different: 0 };
    const failures = new Map<string, number>();
    const fields = new Map<string, number>();
    const keys = { one: new Set<string>(), meta: new Set<string>() };
    let withMeta = 0;
    for (const { name, code, meta } of scripts) {
      const one = await oneUtil(name);
      if (typeof one === "string") {
        failures.set(one, (failures.get(one) ?? 0) + 1);
        continue;
      }
      Object.keys(one).forEach((key) => keys.one.add(key));
      if (lines(one.scriptText) === lines(code)) count.same++;
      else if (lines(one.scriptText).trim() === lines(code).trim()) count.sameButEnds++;
      else count.different++;
      if (meta === null) continue;
      withMeta++;
      Object.keys(meta).forEach((key) => keys.meta.add(key));
      const list = (value: unknown, of: (item: Json) => unknown): string => JSON.stringify((Array.isArray(value) ? value : []).map((item) => (isObject(item) ? of(item) : item)));
      const typeName = (value: unknown): string => String((isObject(value) ? value.displayValue : value) ?? "").toLowerCase();
      const parameter = (item: Json): unknown => [item.name, typeName(item.dataType ?? item.type)];
      const same: Record<string, boolean> = {
        name: one.name === meta.name,
        description: lines(one.description) === lines(meta.description),
        returnType: typeName(one.returnType) === typeName(meta.returnType),
        parameters: list(one.parameters, parameter) === list(meta.parameters, parameter),
        "parameter names": list(one.parameters, (item) => item.name) === list(meta.parameters, (item) => item.name),
        libraryFunctions: list(one.libraryFunctions, (item) => item.variableName ?? item.name) === list(meta.libraryFunctions, (item) => item.variableName ?? item.name),
      };
      for (const [field, isSame] of Object.entries(same)) fields.set(field, (fields.get(field) ?? 0) + (isSame ? 1 : 0));
    }
    say(`  code: ${count.same} same, ${count.sameButEnds} same except blank lines at the ends, ${count.different} different`);
    if (failures.size > 0) say(`  could not be read: ${[...failures].map(([why, n]) => `${n}x ${why}`).join(", ")}`);
    if (withMeta > 0) say(`  Meta file, same in how many of ${withMeta}: ${[...fields].map(([field, n]) => `${field} ${n}`).join(", ")}`);
    say(`  fields of the answer: ${[...keys.one].sort().join(", ")}`);
    say(`  fields of the Meta files: ${[...keys.meta].sort().join(", ")}`);
  };

  say("\n1. Reading the site");
  const before = await snapshot();
  if (before === null) return;
  const utils = before.scripts.filter(({ isUtil }) => isUtil);
  const commerce = before.scripts.filter(({ isUtil }) => !isUtil);
  say(`  the download has ${utils.length} Util and ${commerce.length} Commerce scripts`);

  say(`\n2. One Util library at a time (the first ${Math.min(utils.length, UTILS_AT_MOST)})`);
  await compareUtils(utils.slice(0, UTILS_AT_MOST));
  if (before.utilList !== null) say(`  the list has ${before.utilList.length} Util libraries, ${before.utilList.filter((item) => typeof item.lastModified === "string" && item.lastModified !== "").length} with lastModified`);

  if (before.search !== null) {
    say("\n3. The list of all scripts");
    const known = new Set(before.search.map((item) => lines(item.scriptText)));
    const trimmed = new Set([...known].map((text) => text.trim()));
    for (const [what, scripts] of [["Util", utils], ["Commerce", commerce]] as const) {
      const exact = scripts.filter(({ code }) => known.has(lines(code))).length;
      const nearly = scripts.filter(({ code }) => !known.has(lines(code)) && trimmed.has(lines(code).trim())).length;
      say(`  ${what}: ${exact} of ${scripts.length} have exactly the same code there, ${nearly} more except blank lines at the ends`);
    }
  }

  await ask("\n4. In CPQ, change a comment in one Util and one Commerce library. SAVE both, do NOT deploy. Then press Enter here ");
  const after = await snapshot();
  if (after === null) return;
  const old = new Map(before.scripts.map((script) => [script.key, script.code]));
  const changed = after.scripts.filter(({ key, code }) => old.get(key) !== code);
  say(`  the download shows ${changed.filter(({ isUtil }) => isUtil).length} changed Util and ${changed.filter(({ isUtil }) => !isUtil).length} changed Commerce scripts`);
  for (const { isUtil, name, code } of changed.slice(0, 6)) {
    const what = isUtil ? "Util" : "Commerce";
    if (isUtil) {
      const one = await oneUtil(name);
      say(`  ${what}, read alone: ${typeof one === "string" ? one : lines(one.scriptText).trim() === lines(code).trim() ? "has the change" : "does NOT have the change"}`);
      const dateIn = (list: Json[] | null): unknown => list?.find((item) => item.variableName === name && (item.namespace ?? "") === "")?.lastModified;
      say(`  ${what}, lastModified in the list: ${dateIn(after.utilList) === undefined ? "missing" : dateIn(before.utilList) === dateIn(after.utilList) ? "did NOT change" : "changed"}`);
    }
    const found = after.search?.filter((item) => lines(item.scriptText).trim() === lines(code).trim()) ?? [];
    say(`  ${what}, in the list of all scripts: ${found.length === 0 ? "does NOT have the change" : "has the change"}`);
    for (const item of found) {
      const earlier = before.search?.filter(({ path }) => path === item.path).map(({ dateModified }) => dateModified) ?? [];
      say(`  ${what}, dateModified there: ${earlier.length === 0 ? "not known before" : earlier.includes(item.dateModified) ? "did NOT change" : "changed"}${earlier.length > 1 ? ` (${earlier.length} scripts have this path)` : ""}`);
    }
  }
  say("\nDone. You can undo the two comments in CPQ. This output has no code, names or addresses, so you can paste it in the chat.");
}

/** Reads a line without showing it. */
export function askHidden(question: string): Promise<string> {
  const { stdin, stdout } = process;
  stdout.write(question);
  stdin.setRawMode(true);
  stdin.resume();
  stdin.setEncoding("utf8");
  return new Promise((resolve) => {
    let typed = "";
    const onData = (chunk: string): void => {
      for (const c of chunk) {
        if (c === "\u0003") process.exit(130);
        if (c === "\r" || c === "\n") {
          stdin.off("data", onData);
          stdin.setRawMode(false);
          stdin.pause();
          stdout.write("\n");
          return resolve(typed);
        }
        if (c === "\b" || c === "\u007f") typed = typed.slice(0, -1);
        else typed += c;
      }
    };
    stdin.on("data", onData);
  });
}

export async function ask(question: string): Promise<string> {
  const line = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return await line.question(question);
  } finally {
    line.close();
  }
}

/** The settings of VS Code can have comments and commas at the end of a list. */
export function savedCustomers(): unknown {
  const text = readFileSync(join(process.env.APPDATA ?? "", "Code", "User", "settings.json"), "utf8");
  const json = text.replace(/("(?:\\.|[^"\\])*")|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (_all, quoted?: string) => quoted ?? "").replace(/("(?:\\.|[^"\\])*")|,(?=\s*[}\]])/g, (_all, quoted?: string) => quoted ?? "");
  return (JSON.parse(json) as Json)["argano.bml.customers"];
}

async function main(): Promise<void> {
  if (!process.stdin.isTTY) throw new Error("Run this in a terminal of VS Code, because it asks for a password.");
  const choices = parseCustomers(savedCustomers()).customers.flatMap(({ name, environments }) => environments.filter(({ type }) => type === "non-prod").map((env) => ({ label: `${name} / ${env.name}`, env })));
  if (choices.length === 0) throw new Error("There is no non-production environment in BML: Manage Customer Environments.");
  choices.forEach(({ label }, i) => console.log(`  ${i + 1}. ${label}`));
  const choice = choices[Number(await ask("Which non-production environment? Number: ")) - 1];
  if (choice === undefined) throw new Error("There is no environment with that number.");
  const password = await askHidden(`Password of ${choice.label} (not shown): `);
  // The names above stay out of the part that is pasted.
  console.log("\n----- copy from here -----");
  await run(choice.env, password, ask, (line) => console.log(line));
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
