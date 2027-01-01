// Generates <envRoot>/metadata/library-directory.md (using vscode.lm in parallel when available, with static fallback) and provides AI summary lookup & hover.

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import * as vscode from "vscode";
import {
  SUMMARY_CODE_CHARS,
  countLines,
  detectCallsAndEffects,
  directoryKey,
  hashScriptInputs,
  lookupAiSummary,
  librarySummaryMode,
  normalizeSummary,
  parseExistingDirectory,
  renderLibraryDirectory,
  staticSummaryForScript,
  summaryConsentText,
  summaryCountsText,
  summaryStateOf,
} from "../shared/library-directory.ts";
import { breather } from "../shared/breathe.ts";
import { counted } from "../shared/counted.ts";
import type { LibraryDirectoryEntry, LibraryLink, SummaryCounts, SummaryState } from "../shared/library-directory.ts";
import { parseMeta } from "../shared/meta.ts";
import { escapeMarkdown } from "../shared/features/markdown.ts";
import { classifyScriptFile, environmentRoot } from "../shared/pathing.ts";
import type { ScriptKind, ScriptTarget } from "../shared/pathing.ts";
import { isInUnselectedProcess } from "../shared/selected-processes.ts";
import type { SelectedProcesses } from "../shared/selected-processes.ts";
import { showQuickPick } from "./dialogs.ts";
import { log, writeTextFile } from "./files.ts";
import { withElapsed } from "./progress.ts";
import { isBmlPath } from "../shared/file-kinds.ts";
import { chooseModel, completeWithModel } from "./lm-models.ts";
import type { LmChatModel } from "./lm-models.ts";

const SKIP_DIRS = new Set(["metadata", "node_modules", ".git"]);
export const DIRECTORY_FILE = "library-directory.md";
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


function collectBmlFiles(dir: string, selected: SelectedProcesses, out: string[]): void {
  if (!existsSync(dir)) return;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name) && !isInUnselectedProcess(`${full}/`, selected)) collectBmlFiles(full, selected, out);
    } else if (isBmlPath(entry.name)) {
      out.push(full);
    }
  }
}

async function discoverLibraries(envRoot: string, selected: SelectedProcesses): Promise<DiscoveredLibrary[]> {
  const pause = breather();
  const bmlFiles: string[] = [];
  collectBmlFiles(envRoot, selected, bmlFiles);
  const metaDir = join(envRoot, "metadata");
  const libraries: DiscoveredLibrary[] = [];
  for (const bmlPath of bmlFiles) {
    await pause();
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

/** The mode comes from user (global) settings only, so a workspace's .vscode/settings.json cannot switch on sending code. */
function summaryMode(): ReturnType<typeof librarySummaryMode> {
  const inspected = vscode.workspace.getConfiguration("argano.bml").inspect<string>(SUMMARY_MODE_SETTING);
  return librarySummaryMode(inspected?.globalValue);
}

/** Picks the model for AI summaries, or null to send nothing (the rules are in chooseModel). */
async function chooseSummaryModel(pendingCount: number, counts: SummaryCounts, label: string, output: vscode.OutputChannel): Promise<LmChatModel | null> {
  const choice = await chooseModel({
    mode: summaryMode(),
    subject: `AI library summaries for ${label}`,
    fallback: "using static summaries",
    consentTitle: summaryConsentText(pendingCount, label, counts),
    settingName: SUMMARY_MODE_SETTING,
    declineLabel: "Use static summaries",
    declineDetail: "Summaries come from -meta.json descriptions and the code, on this machine.",
    lastModelKey: LAST_MODEL_KEY,
    state: globalState,
    output,
  });
  return choice.model;
}

/** Which libraries may go to a model. Asks only when there are both changed ones and ones without a summary, and a question is allowed. */
async function chooseSummaryScope(counts: SummaryCounts, label: string): Promise<readonly SummaryState[]> {
  const both: readonly SummaryState[] = ["changed", "missing"];
  if (counts.changed === 0 || counts.missing === 0 || summaryMode() !== "ask") return both;
  type Item = vscode.QuickPickItem & { states: readonly SummaryState[] };
  const items: Item[] = [
    { label: "Changed only", description: counted(counts.changed, "library", "libraries"), states: ["changed"] },
    { label: "Changed and missing", description: counted(counts.changed + counts.missing, "library", "libraries"), states: both },
    { label: "None", description: "Send nothing", states: [] },
  ];
  const picked = await showQuickPick(items, {
    title: `AI summaries for ${label}: ${summaryCountsText(counts)}`,
    placeHolder: "Which libraries may an AI model summarize? You choose the model next.",
    ignoreFocusOut: true,
  });
  return picked?.states ?? [];
}

async function summarizeWithLm(
  model: LmChatModel,
  variableName: string,
  metaDescription: string,
  bmlText: string,
  token: vscode.CancellationToken,
  output: vscode.OutputChannel,
): Promise<string | null> {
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
    const text = await completeWithModel(model, prompt, token);
    const cleaned = normalizeSummary(text.replace(/^["']|["']$/g, ""));
    return cleaned || null;
  } catch (error) {
    log(output, `AI summary failed for ${variableName}; using static fallback`, error);
    return null;
  }
}

/** With `onlyKey` (from `directoryKey`) only that library can get a new summary; a changed one of the others waits for the next full update. */
export async function generateLibraryDirectory(
  envRoot: string,
  label: string,
  output: vscode.OutputChannel,
  selected: SelectedProcesses,
  onlyKey?: string,
): Promise<number> {
  const libraries = await discoverLibraries(envRoot, selected);
  const dirPath = join(envRoot, "metadata", DIRECTORY_FILE);
  // An existing file is left alone, because it holds the User Notes. Its readers leave out unselected processes themselves.
  if (libraries.length === 0) return 0;

  const existing = existsSync(dirPath) ? parseExistingDirectory(readFileSync(dirPath, "utf8")) : new Map();
  const { callsMap, calledByMap } = buildCallGraph(libraries);
  // Ask (or check the setting) only when some script has no up-to-date summary, so unchanged environments never prompt.
  const scripts = libraries.map((lib) => {
    const meta = lib.metaText ? parseMeta(lib.metaText).meta : null;
    const fallback = staticSummaryForScript(meta, lib.bmlText);
    return { ...lib, meta, fallback, state: summaryStateOf(existing.get(lib.key), { ...lib, meta }, fallback) };
  });
  const inScope = scripts.filter((lib) => onlyKey === undefined || lib.key === onlyKey);
  const countOf = (state: SummaryState): number => inScope.filter((lib) => lib.state === state).length;
  const counts: SummaryCounts = { changed: countOf("changed"), missing: countOf("missing"), current: countOf("current") };
  const states = counts.changed + counts.missing === 0 ? [] : await chooseSummaryScope(counts, label);
  const pendingCount = states.reduce((sum, state) => sum + counts[state], 0);
  const model = pendingCount > 0 ? await chooseSummaryModel(pendingCount, counts, label, output) : null;

  const entries: (LibraryDirectoryEntry | null)[] = new Array(libraries.length).fill(null);
  let nextIndex = 0;
  let completed = 0;
  let aiCount = 0;
  let reusedCount = 0;

  await withElapsed(
    { location: vscode.ProgressLocation.Notification, title: `Building Library Directory for ${label}...`, cancellable: true },
    async (progress, token) => {
      const pause = breather();
      const worker = async (): Promise<void> => {
        // After Cancel nothing more is sent, but every library keeps its row, or its summary would be lost.
        for (;;) {
          await pause();
          const i = nextIndex++;
          if (i >= libraries.length) return;
          const lib = scripts[i];
          const prev = existing.get(lib.key);
          const isLeftForLater = onlyKey !== undefined && lib.key !== onlyKey;
          // Keeping the old hash (or none) is what makes the next full update write the summary.

          let summary: string;
          let hash: string;
          if (lib.state === "current" && prev !== undefined) {
            summary = prev.summary;
            hash = hashScriptInputs(lib, true);
            reusedCount++;
          } else {
            const isSent = model !== null && !isLeftForLater && states.includes(lib.state) && !token.isCancellationRequested;
            const ai = isSent ? await summarizeWithLm(model, lib.variableName, lib.meta?.description ?? "", lib.bmlText, token, output) : null;
            if (ai) aiCount++;
            summary = ai ?? (isLeftForLater ? prev?.summary : undefined) ?? lib.fallback;
            // A library that was not sent is offered again: as changed while its old hash stays, else as missing.
            hash = isLeftForLater ? (prev?.hash ?? "") : hashScriptInputs(lib, ai !== null);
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
