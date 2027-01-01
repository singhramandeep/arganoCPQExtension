// AI tools that answer from the environment's own metadata and checks (CAPABILITIES.md A5):
// #bmlAttribute, #bmlLibraries, #bmlDataTable, #bmlValidate, #bmlDiagnostics.
// Each tool works out the environment from the file path (or the active editor) so the agent never guesses paths.

import * as vscode from "vscode";
import { productPathOf, usableAttributes } from "../shared/config-attributes.ts";
import type { ToolAction } from "../shared/permissions.ts";
import { workspaceScriptOf } from "../shared/open-workspace.ts";
import { refusalForAssistant } from "../shared/access.ts";
import { messageForAssistant } from "./access-gate.ts";
import { noteFailed, runTool } from "./action-scope.ts";
import { readConfigAttributes, readConfigUses } from "./config-attributes.ts";
import { dirname, resolve } from "node:path";
import { readFile } from "node:fs/promises";
import { setupStepTitle } from "../shared/environment-setup.ts";
import { parseProcessAttributesJson } from "../shared/attributes.ts";
import { parseDataTablesJson } from "../shared/data-tables.ts";
import { parseSystemAttributesJson } from "../shared/system-attributes.ts";
import { parseMeta } from "../shared/meta.ts";
import { isBmlPath } from "../shared/file-kinds.ts";
import { chooseProcess, groupMetadata } from "../shared/metadata-locator.ts";
import type { EnvironmentMetadata } from "../shared/metadata-locator.ts";
import { librarySignature, parseLibraryDirectory, searchAttributes, searchConfigAttributes, searchDataTables, searchLibraries, wrongAttributeNamed } from "../shared/ai-lookups.ts";
import { isProcessSelected, isSameProcess, PROCESS_NOT_SELECTED_FOR_AI } from "../shared/selected-processes.ts";
import { loadAttributeNotes } from "./attribute-notes-store.ts";
import type { EnvironmentService } from "./environment-service.ts";
import { findMetadataPaths } from "./metadata-files.ts";
import { scriptRules } from "./script-rules.ts";
import { validateForAgent } from "./commands/validate.ts";
import type { ServerActionDeps } from "./commands/validate.ts";

interface ToolInput {
  query?: string;
  filePath?: string;
  level?: string;
  kind?: string;
  process?: string;
  product?: string;
}

interface ToolApi {
  registerTool?: (
    name: string,
    tool: {
      invoke: (options: { input: ToolInput }, token: vscode.CancellationToken) => Promise<unknown>;
      prepareInvocation?: (options: { input: ToolInput }) => unknown;
    },
  ) => vscode.Disposable;
}

const json = (value: unknown): string => JSON.stringify(value, null, 2);

async function readText(path: string | undefined): Promise<string | null> {
  if (path === undefined) return null;
  try {
    return await readFile(path, "utf8");
  } catch {
    return null;
  }
}

/** The file the agent means: its filePath, else the active .bml editor. */
function targetFile(input: ToolInput): string | undefined {
  const given = typeof input.filePath === "string" && input.filePath.trim() !== "" ? input.filePath.trim() : undefined;
  if (given !== undefined) return given;
  const active = vscode.window.activeTextEditor?.document;
  return active !== undefined && active.uri.scheme === "file" ? active.uri.fsPath : undefined;
}

const requestedProcess = (input: ToolInput): string | undefined => (typeof input.process === "string" && input.process.trim() !== "" ? input.process.trim() : undefined);

/**
 * The environment for the file, or the only environment in the workspace; otherwise a message saying what to pass.
 * `file` decides the process, so the active editor is not returned when the agent named a process itself.
 */
async function environmentFor(service: EnvironmentService, input: ToolInput): Promise<{ env: EnvironmentMetadata; file: string | undefined } | string> {
  const near = targetFile(input);
  const isNamed = typeof input.filePath === "string" && input.filePath.trim() !== "";
  const file = isNamed || requestedProcess(input) === undefined ? near : undefined;
  if (file !== undefined && service.isUnselected(file)) return PROCESS_NOT_SELECTED_FOR_AI;
  const paths = await findMetadataPaths(service);
  const selectedNames = (folder: string): string[] => service.selectedProcessNames(folder);
  const scoped = near === undefined ? [] : groupMetadata(paths, near, selectedNames);
  if (scoped.length === 1) return { env: scoped[0], file };
  const all = scoped.length > 1 ? scoped : groupMetadata(paths, undefined, selectedNames);
  if (all.length === 1) return { env: all[0], file };
  if (all.length === 0) return "No metadata found. Ask the user to run BML: Download Environment Code, then BML: Analyze Code.";
  return `Several environments have metadata. Pass filePath (the .bml script you are working on) to pick one: ${all.map((e) => e.environment).join(", ")}`;
}

/** For a script of a configuration rule, or when the assistant asks for configuration. It reads the saved list, never a script. */
async function configAttributeTool(service: EnvironmentService, input: ToolInput, query: string): Promise<string | null> {
  const file = targetFile(input);
  const script = file === undefined ? null : workspaceScriptOf(file);
  const ofScript = script === null ? null : productPathOf(script.segments);
  if (ofScript === null && input.level !== "configuration") return null;
  let root = script?.root;
  if (root === undefined) {
    const found = await environmentFor(service, input);
    if (typeof found === "string") return found;
    const saved = found.env.systemAttributesJson ?? found.env.libraryDirectory;
    root = saved === undefined ? undefined : (service.anyFolderOf(saved) ?? undefined);
  }
  const saved = root === undefined ? null : readConfigAttributes(root);
  if (root === undefined || saved === null) return `The configuration attributes are not fetched. Ask the user to run ${setupStepTitle("fetchConfigAttributes")} in BML: Manage Customer Environments.`;
  const path = ofScript ?? String(input.product ?? "").split(/[/:>]/).map((name) => name.trim()).filter((name) => name !== "");
  const usable = usableAttributes(saved, path, readConfigUses(root));
  const matches = searchConfigAttributes(usable, query);
  const suggestions = path.length === 0 ? " No product was named, so attributes of a family are only suggestions: a rule for all products can be sure only of those with level All Products." : "";
  return json({
    product: path.join("/") || "All Products",
    query,
    matches,
    note:
      matches.length === 0
        ? "No attribute of this product, its line or its family matches. Never invent a name: ask the user for the exact variable name."
        : `Use variableName exactly in BML, without a prefix or suffix. A script can use the attributes of its own product and of every level above it, never those of another product. An attribute with isArray is an array.${suggestions}`,
  });
}

async function attributeTool(service: EnvironmentService, input: ToolInput): Promise<string> {
  const query = String(input.query ?? "").trim();
  if (query === "") return "Pass query: a business term (\"fixture string\") or an exact variable name.";
  const configuration = await configAttributeTool(service, input, query);
  if (configuration !== null) return configuration;
  const found = await environmentFor(service, input);
  if (typeof found === "string") return found;
  const chosen = chooseProcess(Object.keys(found.env.processes), found.file, requestedProcess(input));
  if ("message" in chosen) return chosen.message;
  const { process } = chosen;
  const files = found.env.processes[process];
  const attributes = parseProcessAttributesJson((await readText(files?.attributes)) ?? "");
  if (attributes === null) return `No attributes.json for process ${process}. Ask the user to run BML: Fetch Commerce Attributes.`;
  // `<environment>/metadata/<process>/attributes.json`
  const envRoot = resolve(dirname(files?.attributes ?? ""), "..", "..");
  const selected = service.selectedProcesses(files?.attributes ?? "");
  const own = await loadAttributeNotes({ envRoot, process, selected });
  const ownSystem = await loadAttributeNotes({ envRoot, process: null, selected });
  const system = parseSystemAttributesJson(await readText(found.env.systemAttributesJson));
  const level = input.level === "header" || input.level === "line" ? input.level : undefined;
  const notes = { ...own?.notes, ...ownSystem?.notes };
  const matches = searchAttributes(attributes, notes, query, level, system);
  const wrong = wrongAttributeNamed(attributes, notes, query, level, system);
  return json({
    process,
    query,
    matches,
    ...(wrong === undefined ? {} : { markedWrong: `The ${wrong.level} attribute ${wrong.name} is marked as wrong in the Attributes panel. Do not use it, also when attributes.json lists it: ask the user which attribute to use.` }),
    note:
      matches.length === 0
        ? "No attribute matches. Never invent a name: ask the user for the exact variable name."
        : `${system === null ? `The system attributes are not fetched, so metaList is null where the list is not known: ask the user to run ${setupStepTitle("fetchSystemAttributes")} in BML: Manage Customer Environments. ` : ""}Use variableName exactly in BML and list it in the -meta.json list named by metaList. Use returnStringName, when present, only inside a return string. Line attributes are read on line documents (for example inside for line in transactionLine). Check type before atoi/atof.`,
  });
}

async function librariesTool(service: EnvironmentService, input: ToolInput): Promise<string> {
  const query = String(input.query ?? "").trim();
  if (query === "") return "Pass query: what the library should do (\"split string\") or a library name.";
  const found = await environmentFor(service, input);
  if (typeof found === "string") return found;
  const directory = found.env.libraryDirectory;
  const markdown = await readText(directory);
  if (directory === undefined || markdown === null) return "No library-directory.md. Ask the user to run BML: Analyze Code.";
  const kind = input.kind === "util" || input.kind === "commerce" ? input.kind : undefined;
  // A Commerce library can be called only inside its own process, so with a known process the others are left out.
  const selected = service.selectedProcesses(directory);
  const listed = parseLibraryDirectory(markdown).filter((row) => row.process === undefined || isProcessSelected(row.process, selected));
  const processes = [...new Set([...Object.keys(found.env.processes), ...listed.flatMap((row) => (row.process === undefined ? [] : [row.process]))])];
  const chosen = processes.length === 0 ? undefined : chooseProcess(processes, found.file, requestedProcess(input));
  const process = chosen !== undefined && "process" in chosen ? chosen.process : undefined;
  const question = chosen !== undefined && "message" in chosen ? chosen.message : undefined;
  if (question !== undefined && (kind === "commerce" || requestedProcess(input) !== undefined)) return question;
  // Without a known process only the Util libraries are safe to offer; the note asks for the process.
  const usable = listed.filter((row) => row.process === undefined || (process !== undefined && isSameProcess(row.process, process)));
  const rows = searchLibraries(usable, query, kind);
  const metadataDir = dirname(directory);
  const matches = await Promise.all(
    rows.map(async (row) => {
      const bmlPath = resolve(metadataDir, row.relPath);
      const meta = parseMeta((await readText(bmlPath.replace(/\.bml$/i, "-meta.json"))) ?? "").meta;
      return {
        call: meta === null ? `${row.kind}.${row.variableName}(...)` : librarySignature(row.kind, meta),
        ...(row.process !== undefined ? { process: row.process } : {}),
        summary: row.summary,
        ...(row.userNotes !== "" ? { userNotes: row.userNotes } : {}),
        path: bmlPath,
      };
    }),
  );
  return json({
    query,
    matches,
    ...(question !== undefined && kind === undefined ? { commerceLibraries: `Not searched. ${question}` } : {}),
    note: matches.length === 0 ? "No existing library matches. Write the logic inline or create a new library; never call one that is not listed." : "Call only libraries listed here, with exactly these parameters. A commerce library can be called only from a script of the same process.",
  });
}

async function dataTableTool(service: EnvironmentService, input: ToolInput): Promise<string> {
  const query = String(input.query ?? "").trim();
  if (query === "") return "Pass query: a data table name or words describing it.";
  const found = await environmentFor(service, input);
  if (typeof found === "string") return found;
  const file = parseDataTablesJson((await readText(found.env.dataTables)) ?? "");
  if (file === null) return "No dataTables.json. Ask the user to run BML: Fetch Data Tables.";
  const matches = searchDataTables(file, query);
  return json({ query, matches, note: matches.length === 0 ? "No data table matches. Ask the user for the table name." : "Use table and column names exactly in bmql(). Filter on a column with index: true, always when largeTable is true. If none fits, tell the user which column needs an index." });
}

/** Opens the file if no editor has it (the language server only checks open documents) and waits for its diagnostics. */
async function freshDiagnostics(uri: vscode.Uri): Promise<readonly vscode.Diagnostic[]> {
  const key = uri.toString();
  const isOpen = vscode.workspace.textDocuments.some((d) => d.uri.toString() === key);
  if (isOpen) return vscode.languages.getDiagnostics(uri);
  const arrived = new Promise<void>((resolve) => {
    const timer = setTimeout(() => {
      sub.dispose();
      resolve();
    }, 5000);
    const sub = vscode.languages.onDidChangeDiagnostics((e) => {
      if (e.uris.some((u) => u.toString() === key)) {
        clearTimeout(timer);
        sub.dispose();
        resolve();
      }
    });
  });
  await vscode.workspace.openTextDocument(uri);
  await arrived;
  return vscode.languages.getDiagnostics(uri);
}

const LEFT_OUT_NOTE =
  "This file is left out of the checks (leftOut in .bmlrules.json), so only its syntax errors and the results of a server validation are listed. Never report it as free of problems: tell the user that it is left out. Run the validate tool for the server check.";

async function diagnosticsTool(input: ToolInput, output: vscode.OutputChannel): Promise<string> {
  const file = targetFile(input);
  if (file === undefined || !isBmlPath(file)) return "Pass filePath: the .bml script to check.";
  const uri = vscode.Uri.file(file);
  const problems = (await freshDiagnostics(uri)).map((d) => ({
    line: d.range.start.line + 1,
    column: d.range.start.character + 1,
    severity: ["error", "warning", "info", "hint"][d.severity] ?? "info",
    source: d.source,
    message: d.message,
  }));
  if (scriptRules(file, output).isLeftOut) return json({ file, leftOut: true, problems, note: LEFT_OUT_NOTE });
  return json({
    file,
    problems,
    note: problems.length === 0 ? "No local problems. Run the validate tool for the server check." : "Fix every error and every warning, then call this tool again.",
  });
}

export function registerAiTools(context: vscode.ExtensionContext, deps: ServerActionDeps): void {
  const lm = (vscode as unknown as { lm?: ToolApi }).lm;
  const ToolResult = (vscode as unknown as { LanguageModelToolResult?: new (parts: unknown[]) => unknown }).LanguageModelToolResult;
  const TextPart = (vscode as unknown as { LanguageModelTextPart?: new (text: string) => unknown }).LanguageModelTextPart;
  if (typeof lm?.registerTool !== "function" || !ToolResult || !TextPart) return;
  const result = (text: string): unknown => new ToolResult([new TextPart(text)]);
  const safe = (name: ToolAction, run: (input: ToolInput) => Promise<string> | string) => ({ input }: { input: ToolInput }) => runTool(name, async () => {
    try {
      return result(await run(input ?? {}));
    } catch (error) {
      noteFailed();
      deps.output.appendLine(`AI tool failed: ${error instanceof Error ? error.message : String(error)}`);
      return result(`The tool failed: ${messageForAssistant(error)}`);
    }
  }, async (refusal) => result(refusalForAssistant(refusal)));

  context.subscriptions.push(
    lm.registerTool("argano_bml_find_attribute", { invoke: safe("argano_bml_find_attribute", (input) => attributeTool(deps.service, input)) }),
    lm.registerTool("argano_bml_find_library", { invoke: safe("argano_bml_find_library", (input) => librariesTool(deps.service, input)) }),
    lm.registerTool("argano_bml_find_data_table", { invoke: safe("argano_bml_find_data_table", (input) => dataTableTool(deps.service, input)) }),
    lm.registerTool("argano_bml_get_diagnostics", { invoke: safe("argano_bml_get_diagnostics", (input) => diagnosticsTool(input, deps.output)) }),
    lm.registerTool("argano_bml_validate", {
      prepareInvocation: ({ input }) => ({
        invocationMessage: "Validating on the CPQ server",
        confirmationMessages: {
          title: "Validate on CPQ server?",
          message: `Send ${targetFile(input ?? {}) ?? "the active file"} to its non-production CPQ environment for validation. Nothing is saved or deployed on the server.`,
        },
      }),
      invoke: safe("argano_bml_validate", async (input) => {
        const file = targetFile(input);
        if (file === undefined || !isBmlPath(file)) return "Pass filePath: the .bml script to validate.";
        return validateForAgent(deps, vscode.Uri.file(file));
      }),
    }),
  );
}

/** The same tools for the MCP bridge (Claude Code and other MCP clients). Keys are the tool names in package.json. */
export function agentToolHandlers(deps: ServerActionDeps): Record<string, (input: Record<string, unknown>) => Promise<string>> {
  return {
    argano_bml_find_attribute: (input) => attributeTool(deps.service, input as ToolInput),
    argano_bml_find_library: (input) => librariesTool(deps.service, input as ToolInput),
    argano_bml_find_data_table: (input) => dataTableTool(deps.service, input as ToolInput),
    argano_bml_get_diagnostics: (input) => diagnosticsTool(input as ToolInput, deps.output),
    argano_bml_validate: async (input) => {
      const file = targetFile(input as ToolInput);
      if (file === undefined || !isBmlPath(file)) return "Pass filePath: the .bml script to validate.";
      return validateForAgent(deps, vscode.Uri.file(file));
    },
  };
}
