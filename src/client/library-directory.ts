// Generates <envRoot>/metadata/library-directory.md (using vscode.lm in parallel when available, with static fallback) and provides AI summary lookup & hover.

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { homedir } from "node:os";
import { CLAUDE_CLI_MODEL_ID, claudeCliCandidates, findClaudeCli, runClaudePrompt } from "../shared/claude-cli.ts";
import * as vscode from "vscode";
import {
  SUMMARY_CODE_CHARS,
  countLines,
  defaultSummaryModel,
  detectCallsAndEffects,
  directoryKey,
  hashScriptInputs,
  lookupAiSummary,
  librarySummaryMode,
  normalizeSummary,
  orderSummaryModels,
  parseExistingDirectory,
  renderLibraryDirectory,
  staticSummaryForScript,
  summaryConsentText,
} from "../shared/library-directory.ts";
import type { LibraryDirectoryEntry, LibraryLink, SummaryModelInfo } from "../shared/library-directory.ts";
import { parseMeta } from "../shared/meta.ts";
import { escapeMarkdown } from "../shared/features/markdown.ts";
import { classifyScriptFile, environmentRoot } from "../shared/pathing.ts";
import type { ScriptKind, ScriptTarget } from "../shared/pathing.ts";
import { log, writeTextFile } from "./files.ts";
import { isBmlPath } from "../shared/file-kinds.ts";

const SKIP_DIRS = new Set(["metadata", "node_modules", ".git"]);
const DIRECTORY_FILE = "library-directory.md";
const CONCURRENCY = 5;

interface DiscoveredLibrary {
  key: string;
  kind: ScriptKind;
  process?: string;
  variableName: string;
  relPath: string;
  bmlText: string;
  metaText: string;
  effects: string[];
  rawCalls: { kind: ScriptKind; name: string }[];
}

interface LmChatModel extends SummaryModelInfo {
  sendRequest: (
    messages: unknown[],
    options: Record<string, unknown>,
    token: vscode.CancellationToken,
  ) => Promise<{ text: AsyncIterable<string> }>;
  /** Set for sources that take plain text (Claude Code), instead of VS Code chat messages. */
  completeText?: (prompt: string, token: vscode.CancellationToken) => Promise<string>;
}

/** Claude Code's CLI as a summary source, when it is installed (the Claude Code extension or a user install). */
function claudeCodeSource(): LmChatModel | null {
  const ext = vscode.extensions.getExtension("anthropic.claude-code");
  const bin = findClaudeCli(claudeCliCandidates(ext?.extensionPath, homedir(), process.platform === "win32"));
  if (bin === undefined) return null;
  return {
    id: CLAUDE_CLI_MODEL_ID,
    name: "Claude Code (Haiku)",
    vendor: "Claude Code",
    family: "haiku",
    sendRequest: () => Promise.reject(new Error("Claude Code takes plain text")),
    completeText: (prompt, token) => {
      const controller = new AbortController();
      const sub = token.onCancellationRequested(() => controller.abort());
      return runClaudePrompt(bin, prompt, { signal: controller.signal }).finally(() => sub.dispose());
    },
  };
}

function collectBmlFiles(dir: string, out: string[]): void {
  if (!existsSync(dir)) return;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) collectBmlFiles(full, out);
    } else if (isBmlPath(entry.name)) {
      out.push(full);
    }
  }
}

function discoverLibraries(envRoot: string): DiscoveredLibrary[] {
  const bmlFiles: string[] = [];
  collectBmlFiles(envRoot, bmlFiles);
  const metaDir = join(envRoot, "metadata");
  const libraries: DiscoveredLibrary[] = [];
  for (const bmlPath of bmlFiles) {
    const info = classifyScriptFile(bmlPath);
    if (!info || info.file !== "code") continue;
    const { kind, process, varName } = info.location;
    const metaPath = `${bmlPath.slice(0, -".bml".length)}-meta.json`;
    const bmlText = readFileSync(bmlPath, "utf8");
    const metaText = existsSync(metaPath) ? readFileSync(metaPath, "utf8") : "";
    const { effects, calls } = detectCallsAndEffects(bmlText);
    const relPath = relative(metaDir, bmlPath).replace(/\\/g, "/");
    libraries.push({
      key: directoryKey(kind, varName, process ?? undefined),
      kind,
      process: process ?? undefined,
      variableName: varName,
      relPath,
      bmlText,
      metaText,
      effects,
      rawCalls: calls,
    });
  }
  return libraries;
}

function buildCallGraph(libraries: readonly DiscoveredLibrary[]): {
  callsMap: Map<string, LibraryLink[]>;
  calledByMap: Map<string, LibraryLink[]>;
} {
  const byKey = new Map<string, DiscoveredLibrary>();
  for (const lib of libraries) byKey.set(lib.key, lib);

  const callsMap = new Map<string, LibraryLink[]>();
  const calledByMap = new Map<string, LibraryLink[]>();

  for (const lib of libraries) {
    const outgoing: LibraryLink[] = [];
    for (const call of lib.rawCalls) {
      const targetKey = call.kind === "commerce" ? directoryKey("commerce", call.name, lib.process) : directoryKey("util", call.name);
      const target = byKey.get(targetKey);
      if (!target) continue;
      outgoing.push({ label: target.variableName, relPath: target.relPath });
      const incoming = calledByMap.get(target.key) ?? [];
      incoming.push({ label: lib.variableName, relPath: lib.relPath });
      calledByMap.set(target.key, incoming);
    }
    callsMap.set(lib.key, outgoing);
  }
  return { callsMap, calledByMap };
}

const SUMMARY_MODE_SETTING = "ai.librarySummaries";
const LAST_MODEL_KEY = "argano.bml.librarySummaryModelId";
let globalState: vscode.Memento | undefined;

/** Lists every chat model VS Code offers, from any vendor (Copilot, Claude or another provider extension). */
async function listLmModels(output: vscode.OutputChannel): Promise<LmChatModel[]> {
  const lm = (vscode as unknown as { lm?: { selectChatModels?: (sel?: Record<string, unknown>) => Promise<LmChatModel[]> } }).lm;
  let models: LmChatModel[] = [];
  if (typeof lm?.selectChatModels === "function") {
    try {
      models = await lm.selectChatModels({});
    } catch (error) {
      log(output, "Could not list VS Code language models", error);
    }
  }
  const claude = claudeCodeSource();
  return claude === null ? models : [...models, claude];
}

/** The mode comes from user (global) settings only, so a workspace's .vscode/settings.json cannot switch on sending code. */
function summaryMode(): ReturnType<typeof librarySummaryMode> {
  const inspected = vscode.workspace.getConfiguration("argano.bml").inspect<string>(SUMMARY_MODE_SETTING);
  return librarySummaryMode(inspected?.globalValue);
}

/**
 * Picks the model for AI summaries, or null to send nothing. "never" sends nothing; "always" uses the remembered model;
 * "ask" shows a picker that names how much code will be sent, with "Use static summaries" as the safe choice.
 */
async function chooseSummaryModel(pendingCount: number, label: string, output: vscode.OutputChannel): Promise<LmChatModel | null> {
  const mode = summaryMode();
  if (mode === "never") {
    log(output, `AI library summaries are off (argano.bml.${SUMMARY_MODE_SETTING} = never); using static summaries for ${label}.`);
    return null;
  }
  const models = await listLmModels(output);
  if (models.length === 0) {
    log(output, `No AI model available for ${label} (no VS Code language model and no Claude Code); generating library-directory.md with static summaries.`);
    return null;
  }
  const lastId = globalState?.get<string>(LAST_MODEL_KEY);
  if (mode === "always") {
    const model = defaultSummaryModel(models, lastId);
    if (model !== null) log(output, `AI library summaries for ${label} use ${model.name} (${model.vendor}).`);
    return model;
  }

  type Item = vscode.QuickPickItem & { model: LmChatModel | null };
  const items: Item[] = [
    ...orderSummaryModels(models, lastId).map((model) => ({
      label: `$(sparkle) ${model.name}`,
      description: [model.vendor, model.family].filter(Boolean).join(" · "),
      detail: model.id === lastId ? "Used last time" : undefined,
      model,
    })),
    { label: "$(circle-slash) Use static summaries", description: "Send nothing", detail: "Summaries come from -meta.json descriptions and the code, on this machine.", model: null },
  ];
  const picked = await vscode.window.showQuickPick(items, {
    title: summaryConsentText(pendingCount, label),
    placeHolder: `Choose the AI model that may read these scripts, or send nothing. Set argano.bml.${SUMMARY_MODE_SETTING} to "always" or "never" to stop this question.`,
    ignoreFocusOut: true,
  });
  if (picked?.model == null) {
    log(output, `AI library summaries declined for ${label}; using static summaries.`);
    return null;
  }
  await globalState?.update(LAST_MODEL_KEY, picked.model.id);
  log(output, `AI library summaries for ${label} use ${picked.model.name} (${picked.model.vendor}).`);
  return picked.model;
}

async function summarizeWithLm(
  model: LmChatModel,
  variableName: string,
  metaDescription: string,
  bmlText: string,
  token: vscode.CancellationToken,
  output: vscode.OutputChannel,
): Promise<string | null> {
  const ChatMessage = (vscode as unknown as { LanguageModelChatMessage?: { User: (text: string) => unknown } }).LanguageModelChatMessage;
  if (model.completeText === undefined && !ChatMessage?.User) return null;
  const prompt = [
    "Summarize what this BML script does and when to reuse it in 1-2 complete sentences (up to 50 words).",
    "Start directly with an action verb (e.g. 'Computes...', 'Converts...', 'Validates...').",
    "Do NOT repeat the function name, 'Oracle CPQ', or 'BML library'. Return only plain text, no markdown or quotes.",
    metaDescription ? `Existing description: ${metaDescription}` : "",
    "Code:",
    bmlText.slice(0, SUMMARY_CODE_CHARS),
  ]
    .filter(Boolean)
    .join("\n");
  try {
    let text = "";
    if (model.completeText !== undefined) text = await model.completeText(prompt, token);
    else {
      const response = await model.sendRequest([ChatMessage!.User(prompt)], {}, token);
      for await (const chunk of response.text) text += chunk;
    }
    const cleaned = normalizeSummary(text.replace(/^["']|["']$/g, ""));
    return cleaned || null;
  } catch (error) {
    log(output, `AI summary failed for ${variableName}; using static fallback`, error);
    return null;
  }
}

export async function generateLibraryDirectory(
  envRoot: string,
  label: string,
  output: vscode.OutputChannel,
): Promise<number> {
  const libraries = discoverLibraries(envRoot);
  if (libraries.length === 0) return 0;

  const dirPath = join(envRoot, "metadata", DIRECTORY_FILE);
  const existing = existsSync(dirPath) ? parseExistingDirectory(readFileSync(dirPath, "utf8")) : new Map();
  const { callsMap, calledByMap } = buildCallGraph(libraries);
  // Ask (or check the setting) only when some script has no up-to-date summary, so unchanged environments never prompt.
  const pendingCount = libraries.filter((lib) => {
    const prev = existing.get(lib.key);
    return !(prev && prev.hash === hashScriptInputs(lib.bmlText, lib.metaText) && prev.summary);
  }).length;
  const model = pendingCount > 0 ? await chooseSummaryModel(pendingCount, label, output) : null;

  const entries: (LibraryDirectoryEntry | null)[] = new Array(libraries.length).fill(null);
  let nextIndex = 0;
  let completed = 0;
  let aiCount = 0;
  let reusedCount = 0;

  await vscode.window.withProgress(
    { location: vscode.ProgressLocation.Notification, title: `Building Library Directory for ${label}...`, cancellable: true },
    async (progress, token) => {
      const worker = async (): Promise<void> => {
        while (!token.isCancellationRequested) {
          const i = nextIndex++;
          if (i >= libraries.length) return;
          const lib = libraries[i];
          const parsed = lib.metaText ? parseMeta(lib.metaText).meta : null;
          const hash = hashScriptInputs(lib.bmlText, lib.metaText);
          const prev = existing.get(lib.key);

          let summary: string;
          if (prev && prev.hash === hash && prev.summary) {
            summary = prev.summary;
            reusedCount++;
          } else {
            const ai = model ? await summarizeWithLm(model, lib.variableName, parsed?.description ?? "", lib.bmlText, token, output) : null;
            if (ai) aiCount++;
            summary = ai ?? staticSummaryForScript(parsed, lib.bmlText);
          }

          entries[i] = {
            kind: lib.kind,
            process: lib.process,
            variableName: lib.variableName,
            relPath: lib.relPath,
            summary,
            loc: countLines(lib.bmlText),
            calledBy: calledByMap.get(lib.key) ?? [],
            calls: callsMap.get(lib.key) ?? [],
            effects: lib.effects,
            userNotes: prev?.userNotes ?? "",
            hash,
          };
          completed++;
          progress.report({ message: `${completed}/${libraries.length}: ${lib.variableName}`, increment: 100 / libraries.length });
        }
      };

      const workers = Array.from({ length: Math.min(CONCURRENCY, libraries.length) }, () => worker());
      await Promise.all(workers);
    },
  );

  const built = entries.filter((e): e is LibraryDirectoryEntry => e !== null);
  if (built.length > 0) {
    await writeTextFile(dirPath, renderLibraryDirectory(built));
    log(output, `Updated ${dirPath}: ${built.length} libraries (${aiCount} AI-summarized, ${reusedCount} unchanged).`);
  }
  return built.length;
}

export function readAiSummaryForTarget(target: ScriptTarget): string | null {
  const root = environmentRoot(target.codePath, new Set());
  const dirPath = join(root, "metadata", DIRECTORY_FILE);
  if (!existsSync(dirPath)) return null;
  try {
    return lookupAiSummary(readFileSync(dirPath, "utf8"), target.kind, target.varName, target.process ?? undefined);
  } catch {
    return null;
  }
}

export function registerLibrarySummaryHover(context: vscode.ExtensionContext, output: vscode.OutputChannel): void {
  globalState = context.globalState;
  context.subscriptions.push(
    vscode.languages.registerHoverProvider("bml", {
      provideHover(document, position) {
        const range = document.getWordRangeAtPosition(position, /\b(?:util|commerce)\.[A-Za-z_][A-Za-z0-9_]*/i);
        if (!range) return null;
        const text = document.getText(range);
        const dot = text.indexOf(".");
        const kind = text.slice(0, dot).toLowerCase() as ScriptKind;
        const name = text.slice(dot + 1);
        const root = environmentRoot(document.uri.fsPath, new Set());
        const dirPath = join(root, "metadata", DIRECTORY_FILE);
        if (!existsSync(dirPath)) return null;
        const info = classifyScriptFile(document.uri.fsPath);
        const process = kind === "commerce" ? (info?.location.process ?? undefined) : undefined;
        try {
          const summary = lookupAiSummary(readFileSync(dirPath, "utf8"), kind, name, process);
          if (!summary) return null;
          return new vscode.Hover(new vscode.MarkdownString(`**AI Summary:** ${escapeMarkdown(summary)}`), range);
        } catch (error) {
          log(output, `Could not read AI summary from ${dirPath}`, error);
          return null;
        }
      },
    }),
  );
}
