// Automatically exposes bundled offline BML knowledge to the host IDE's AI assistant:
// - VS Code: registers local read-only language model tools (chatInstructions is declared in package.json).
// - Cursor / Antigravity: syncs a single user-level skill/rule file pointing to this extension's resources/ folder.
// Zero files are written to user workspaces.

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import * as vscode from "vscode";
import { buildAntigravityRule, buildCursorSkill, composeAiRules, detectIde, lookupBmlFunction, searchBmlTopics } from "../shared/ai-knowledge.ts";
import type { TopicFile } from "../shared/ai-knowledge.ts";
import { createCatalog } from "../shared/catalog.ts";
import type { Catalog } from "../shared/catalog.ts";
import { log } from "./files.ts";

function syncUserFile(targetPath: string, content: string, output: vscode.OutputChannel): void {
  try {
    const existing = (() => {
      try {
        return readFileSync(targetPath, "utf8");
      } catch {
        return null;
      }
    })();
    if (existing === content) return;
    mkdirSync(dirname(targetPath), { recursive: true });
    writeFileSync(targetPath, content, "utf8");
  } catch (error) {
    log(output, `Could not sync AI rules file at ${targetPath}`, error);
  }
}

function loadTopics(resourcesPath: string): TopicFile[] {
  const dir = join(resourcesPath, "topics");
  return readdirSync(dir)
    .filter((f) => f.endsWith(".md"))
    .sort()
    .map((name) => ({ name, content: readFileSync(join(dir, name), "utf8") }));
}

function loadCatalog(resourcesPath: string): Catalog {
  const raw = JSON.parse(readFileSync(join(resourcesPath, "catalog.json"), "utf8"));
  const observed = JSON.parse(readFileSync(join(resourcesPath, "arity-observed.json"), "utf8"));
  return createCatalog(raw, observed);
}

interface LmToolApi {
  registerTool?: (
    name: string,
    tool: { invoke: (options: { input: { query?: string } }) => Promise<unknown> },
  ) => vscode.Disposable;
}

function registerVsCodeTools(context: vscode.ExtensionContext, resourcesPath: string, output: vscode.OutputChannel): void {
  const lm = (vscode as unknown as { lm?: LmToolApi }).lm;
  const ToolResult = (vscode as unknown as { LanguageModelToolResult?: new (parts: unknown[]) => unknown }).LanguageModelToolResult;
  const TextPart = (vscode as unknown as { LanguageModelTextPart?: new (text: string) => unknown }).LanguageModelTextPart;
  if (typeof lm?.registerTool !== "function" || !ToolResult || !TextPart) return;

  let catalog: Catalog | null = null;
  let topics: TopicFile[] | null = null;
  const textResult = (text: string): unknown => new ToolResult([new TextPart(text)]);

  try {
    context.subscriptions.push(
      lm.registerTool("argano_bml_lookup_function", {
        invoke: async ({ input }) => {
          catalog ??= loadCatalog(resourcesPath);
          return textResult(lookupBmlFunction(catalog, String(input?.query ?? "")));
        },
      }),
      lm.registerTool("argano_bml_search_docs", {
        invoke: async ({ input }) => {
          topics ??= loadTopics(resourcesPath);
          return textResult(searchBmlTopics(topics, String(input?.query ?? "")));
        },
      }),
    );
  } catch (error) {
    log(output, "Could not register VS Code language model tools", error);
  }
}

const PROMPT_SETTING = "argano.bml.ai.includePromptComment";

function syncIdeRules(context: vscode.ExtensionContext, resourcesPath: string, ide: "cursor" | "antigravity", output: vscode.OutputChannel): boolean {
  try {
    const baseRules = readFileSync(join(resourcesPath, "ai", "bml.instructions.md"), "utf8");
    const promptRules = readFileSync(join(resourcesPath, "ai", "bml-prompt-comment.instructions.md"), "utf8");
    const includePrompt = vscode.workspace.getConfiguration("argano.bml").get<boolean>("ai.includePromptComment", true);
    const rules = composeAiRules(baseRules, promptRules, includePrompt);
    if (ide === "cursor") {
      syncUserFile(join(homedir(), ".cursor", "skills", "argano-bml", "SKILL.md"), buildCursorSkill(context.extensionPath, rules), output);
    } else {
      syncUserFile(join(homedir(), ".gemini", "config", "rules", "argano-bml.md"), buildAntigravityRule(context.extensionPath, rules), output);
    }
    return true;
  } catch (error) {
    log(output, "Could not configure bundled AI knowledge", error);
    return false;
  }
}

/** Forces a rewrite of the Cursor skill / Antigravity rule so upgrades do not leave a stale path. */
export async function syncAiRulesCommand(context: vscode.ExtensionContext, output: vscode.OutputChannel): Promise<void> {
  const resourcesPath = context.asAbsolutePath("resources");
  const ide = detectIde(vscode.env.appName);
  if (ide === "cursor" || ide === "antigravity") {
    const ok = syncIdeRules(context, resourcesPath, ide, output);
    await vscode.window.showInformationMessage(ok ? `Argano BML AI rules synced for ${ide}.` : "Could not sync Argano BML AI rules — see Output > Argano BML.");
    return;
  }
  if (ide === "vscode") {
    await vscode.window.showInformationMessage("VS Code uses bundled chatInstructions; no user skill file to sync.");
    return;
  }
  await vscode.window.showWarningMessage(`Argano BML AI sync is not supported in this IDE (${vscode.env.appName}).`);
}

export function registerAiKnowledge(context: vscode.ExtensionContext, output: vscode.OutputChannel): void {
  const resourcesPath = context.asAbsolutePath("resources");
  const ide = detectIde(vscode.env.appName);
  context.subscriptions.push(
    vscode.commands.registerCommand("argano.bml.syncAiRules", () => syncAiRulesCommand(context, output)),
  );
  if (ide === "vscode") {
    registerVsCodeTools(context, resourcesPath, output);
    return;
  }
  if (ide !== "cursor" && ide !== "antigravity") return;
  syncIdeRules(context, resourcesPath, ide, output);
  context.subscriptions.push(
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration(PROMPT_SETTING)) syncIdeRules(context, resourcesPath, ide, output);
    }),
  );
}
