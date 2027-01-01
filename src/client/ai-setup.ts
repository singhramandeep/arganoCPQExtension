// Automatically exposes bundled offline BML knowledge to the host IDE's AI assistant:
// - VS Code: registers local read-only language model tools (chatInstructions is declared in package.json).
// - Cursor / Antigravity: syncs a single user-level skill/rule file pointing to this extension's resources/ folder.
// Zero files are written to user workspaces.

import { readdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import * as vscode from "vscode";
import { metadataReport } from "../shared/metadata-locator.ts";
import type { ToolAction } from "../shared/permissions.ts";
import { aiSettingsReport, buildAntigravityRule, buildCursorSkill, composeAiRules, detectIde, lookupBmlFunction, searchBmlTopics } from "../shared/ai-knowledge.ts";
import type { TopicFile } from "../shared/ai-knowledge.ts";
import { createCatalog } from "../shared/catalog.ts";
import type { Catalog } from "../shared/catalog.ts";
import { PROCESS_NOT_SELECTED_FOR_AI } from "../shared/selected-processes.ts";
import { refusalForAssistant } from "../shared/access.ts";
import { runTool } from "./action-scope.ts";
import { showWarningMessage } from "./dialogs.ts";
import type { EnvironmentService } from "./environment-service.ts";
import { log } from "./files.ts";
import { loadGuides } from "./guide-files.ts";
import { findMetadataPaths } from "./metadata-files.ts";
import { writeFileIfChanged } from "./user-file.ts";

function syncUserFile(targetPath: string, content: string, output: vscode.OutputChannel): boolean {
  try {
    writeFileIfChanged(targetPath, content);
    return true;
  } catch (error) {
    log(output, `Could not sync AI rules file at ${targetPath}`, error);
    return false;
  }
}

let topics: TopicFile[] | null = null;

/** Read once: the files change only with a new version of the extension. */
function loadTopics(resourcesPath: string): TopicFile[] {
  const dir = join(resourcesPath, "topics");
  topics ??= readdirSync(dir)
    .filter((f) => f.endsWith(".md"))
    .sort()
    .map((name) => ({ name, content: readFileSync(join(dir, name), "utf8") }));
  return topics;
}

/** Search Docs reads the BML topics, or the guides of the extension when the assistant asks how to use it. */
function docsToSearch(resourcesPath: string, about: unknown): TopicFile[] {
  if (about !== "extension") return loadTopics(resourcesPath);
  return loadGuides(resourcesPath).pages.map((page) => ({ name: `${page.guide} > ${page.title}`, content: page.text }));
}

export function loadCatalog(resourcesPath: string): Catalog {
  const raw = JSON.parse(readFileSync(join(resourcesPath, "catalog.json"), "utf8"));
  const observed = JSON.parse(readFileSync(join(resourcesPath, "arity-observed.json"), "utf8"));
  return createCatalog(raw, observed);
}

/** The bundled BML rules with the user's AI settings applied. Tool notes stay for IDEs that have the tools. */
export function composeRulesFromSettings(resourcesPath: string, keepToolNotes: boolean): string {
  const cfg = vscode.workspace.getConfiguration("argano.bml");
  return composeAiRules(
    readFileSync(join(resourcesPath, "ai", "bml.instructions.md"), "utf8"),
    readFileSync(join(resourcesPath, "ai", "bml-prompt-comment.instructions.md"), "utf8"),
    cfg.get<boolean>("ai.includePromptComment", true),
    cfg.get<number>("ai.maxValidateRetries", 3),
    keepToolNotes,
    cfg.get<string>("authorName", ""),
    cfg.get<number>("ai.inlineCommentEveryLines"),
    cfg.get<boolean>("ai.debugPrints", true),
  );
}

/** What the settings tool returns (VS Code and the MCP bridge): the user's AI settings as JSON. */
function aiSettingsFromConfig(): string {
  const cfg = vscode.workspace.getConfiguration("argano.bml");
  return aiSettingsReport(
    cfg.get("ai.maxValidateRetries", 3),
    cfg.get("ai.includePromptComment", true),
    cfg.get("authorName", ""),
    cfg.get("ai.inlineCommentEveryLines"),
    cfg.get("ai.debugPrints", true),
  );
}

interface ToolInput {
  query?: string;
  filePath?: string;
  about?: string;
}

interface LmToolApi {
  registerTool?: (
    name: string,
    tool: { invoke: (options: { input: ToolInput }) => Promise<unknown> },
  ) => vscode.Disposable;
}

async function metadataTool(service: EnvironmentService, filePath: unknown): Promise<string> {
  const file = typeof filePath === "string" ? filePath : undefined;
  if (file !== undefined && service.isUnselected(file)) return PROCESS_NOT_SELECTED_FOR_AI;
  return metadataReport(await findMetadataPaths(service), file, (folder) => service.selectedProcessNames(folder));
}

function registerVsCodeTools(context: vscode.ExtensionContext, service: EnvironmentService, resourcesPath: string, output: vscode.OutputChannel): void {
  const lm = (vscode as unknown as { lm?: LmToolApi }).lm;
  const ToolResult = (vscode as unknown as { LanguageModelToolResult?: new (parts: unknown[]) => unknown }).LanguageModelToolResult;
  const TextPart = (vscode as unknown as { LanguageModelTextPart?: new (text: string) => unknown }).LanguageModelTextPart;
  if (typeof lm?.registerTool !== "function" || !ToolResult || !TextPart) return;
  const register = lm.registerTool.bind(lm);

  let catalog: Catalog | null = null;
  const textResult = (text: string): unknown => new ToolResult([new TextPart(text)]);
  const registerTool = (name: ToolAction, invoke: (input: ToolInput | undefined) => Promise<unknown>): vscode.Disposable =>
    register(name, { invoke: ({ input }) => runTool(name, () => invoke(input), async (refusal) => textResult(refusalForAssistant(refusal))) });

  try {
    context.subscriptions.push(
      registerTool("argano_bml_lookup_function", async (input) => {
        catalog ??= loadCatalog(resourcesPath);
        return textResult(lookupBmlFunction(catalog, String(input?.query ?? "")));
      }),
      registerTool("argano_bml_search_docs", async (input) => textResult(searchBmlTopics(docsToSearch(resourcesPath, input?.about), String(input?.query ?? "")))),
      registerTool("argano_bml_find_metadata", async (input) => textResult(await metadataTool(service, input?.filePath))),
      registerTool("argano_bml_get_settings", async () => textResult(aiSettingsFromConfig())),
      registerTool("argano_bml_get_rules", async () => textResult(composeRulesFromSettings(resourcesPath, true))),
    );
  } catch (error) {
    log(output, "Could not register VS Code language model tools", error);
  }
}

/** The knowledge tools for the MCP bridge (Claude Code and other MCP clients). Keys are the tool names in package.json. */
export function knowledgeToolHandlers(resourcesPath: string, service: EnvironmentService): Record<string, (input: Record<string, unknown>) => Promise<string>> {
  let catalog: Catalog | null = null;
  return {
    argano_bml_lookup_function: async (input) => {
      catalog ??= loadCatalog(resourcesPath);
      return lookupBmlFunction(catalog, String(input.query ?? ""));
    },
    argano_bml_search_docs: async (input) => {
      return searchBmlTopics(docsToSearch(resourcesPath, input.about), String(input.query ?? ""));
    },
    argano_bml_find_metadata: async (input) => {
      return metadataTool(service, input.filePath);
    },
    argano_bml_get_settings: async () => aiSettingsFromConfig(),
    argano_bml_get_rules: async () => composeRulesFromSettings(resourcesPath, true),
  };
}

const PROMPT_SETTING = "argano.bml.ai.includePromptComment";
const RETRIES_SETTING = "argano.bml.ai.maxValidateRetries";
const AUTHOR_SETTING = "argano.bml.authorName";
const INLINE_COMMENT_SETTING = "argano.bml.ai.inlineCommentEveryLines";
const DEBUG_PRINTS_SETTING = "argano.bml.ai.debugPrints";

function syncIdeRules(context: vscode.ExtensionContext, resourcesPath: string, ide: "cursor" | "antigravity", output: vscode.OutputChannel): boolean {
  try {
    const rules = composeRulesFromSettings(resourcesPath, false);
    if (ide === "cursor") {
      return syncUserFile(join(homedir(), ".cursor", "skills", "argano-bml", "SKILL.md"), buildCursorSkill(context.extensionPath, rules), output);
    }
    return syncUserFile(join(homedir(), ".gemini", "config", "rules", "argano-bml.md"), buildAntigravityRule(context.extensionPath, rules), output);
  } catch (error) {
    log(output, "Could not configure bundled AI knowledge", error);
    return false;
  }
}

/** Rewrites the Cursor skill / Antigravity rule from the installed version so updates do not leave a stale path. */
export async function syncAiRulesCommand(context: vscode.ExtensionContext, output: vscode.OutputChannel): Promise<void> {
  const resourcesPath = context.asAbsolutePath("resources");
  const ide = detectIde(vscode.env.appName);
  if (ide === "cursor" || ide === "antigravity") {
    const ok = syncIdeRules(context, resourcesPath, ide, output);
    await vscode.window.showInformationMessage(ok ? `Oracle CPQ BML Workbench AI rules synced for ${ide}.` : "Could not sync Oracle CPQ BML Workbench AI rules — see Output > Oracle CPQ BML Workbench.");
    return;
  }
  if (ide === "vscode") {
    await vscode.window.showInformationMessage("VS Code uses bundled chatInstructions; no user skill file to sync.");
    return;
  }
  await showWarningMessage(`Oracle CPQ BML Workbench AI sync is not supported in this IDE (${vscode.env.appName}).`);
}

export function registerAiKnowledge(context: vscode.ExtensionContext, service: EnvironmentService, output: vscode.OutputChannel): void {
  const resourcesPath = context.asAbsolutePath("resources");
  const ide = detectIde(vscode.env.appName);
  if (ide === "vscode") {
    registerVsCodeTools(context, service, resourcesPath, output);
    return;
  }
  if (ide !== "cursor" && ide !== "antigravity") return;
  syncIdeRules(context, resourcesPath, ide, output);
  context.subscriptions.push(
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration(PROMPT_SETTING) || e.affectsConfiguration(RETRIES_SETTING) || e.affectsConfiguration(AUTHOR_SETTING) || e.affectsConfiguration(INLINE_COMMENT_SETTING) || e.affectsConfiguration(DEBUG_PRINTS_SETTING)) {
        syncIdeRules(context, resourcesPath, ide, output);
      }
    }),
  );
}
