// Generates <envRoot>/metadata/library-directory.md (using vscode.lm when available, with static fallback) and reads AI summaries for the Metadata editor.

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import * as vscode from "vscode";
import {
  buildLibrarySignature,
  detectCallsAndEffects,
  directoryKey,
  hashScriptInputs,
  lookupAiSummary,
  normalizeSummary,
  parseExistingDirectory,
  renderLibraryDirectory,
  staticSummaryForScript,
} from "../shared/library-directory.ts";
import type { LibraryDirectoryEntry } from "../shared/library-directory.ts";
import { parseMeta } from "../shared/meta.ts";
import { classifyScriptFile, environmentRoot } from "../shared/pathing.ts";
import type { ScriptKind, ScriptTarget } from "../shared/pathing.ts";
import { log, writeTextFile } from "./files.ts";

const SKIP_DIRS = new Set(["metadata", "node_modules", ".git"]);
const DIRECTORY_FILE = "library-directory.md";

interface DiscoveredLibrary {
  kind: ScriptKind;
  process?: string;
  variableName: string;
  bmlText: string;
  metaText: string;
}

interface LmChatModel {
  sendRequest: (
    messages: unknown[],
    options: Record<string, unknown>,
    token: vscode.CancellationToken,
  ) => Promise<{ text: AsyncIterable<string> }>;
}

function collectBmlFiles(dir: string, out: string[]): void {
  if (!existsSync(dir)) return;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) collectBmlFiles(full, out);
    } else if (entry.name.endsWith(".bml")) {
      out.push(full);
    }
  }
}

function discoverLibraries(envRoot: string): DiscoveredLibrary[] {
  const bmlFiles: string[] = [];
  collectBmlFiles(envRoot, bmlFiles);
  const libraries: DiscoveredLibrary[] = [];
  for (const bmlPath of bmlFiles) {
    const info = classifyScriptFile(bmlPath);
    if (!info || info.file !== "code") continue;
    const { kind, process, varName } = info.location;
    const metaPath = `${bmlPath.slice(0, -".bml".length)}-meta.json`;
    const bmlText = readFileSync(bmlPath, "utf8");
    const metaText = existsSync(metaPath) ? readFileSync(metaPath, "utf8") : "";
    libraries.push({ kind, process: process ?? undefined, variableName: varName, bmlText, metaText });
  }
  return libraries;
}

async function selectLmModel(output: vscode.OutputChannel): Promise<LmChatModel | null> {
  const lm = (vscode as unknown as { lm?: { selectChatModels?: (sel?: Record<string, unknown>) => Promise<LmChatModel[]> } }).lm;
  if (typeof lm?.selectChatModels !== "function") return null;
  try {
    const models = await lm.selectChatModels({});
    return models[0] ?? null;
  } catch (error) {
    log(output, "Could not select VS Code language model; falling back to static summaries", error);
    return null;
  }
}

async function summarizeWithLm(
  model: LmChatModel,
  signature: string,
  metaDescription: string,
  bmlText: string,
  token: vscode.CancellationToken,
  output: vscode.OutputChannel,
): Promise<string | null> {
  const ChatMessage = (vscode as unknown as { LanguageModelChatMessage?: { User: (text: string) => unknown } }).LanguageModelChatMessage;
  if (!ChatMessage?.User) return null;
  const prompt = [
    "Summarize this Oracle CPQ BML library in ONE concise sentence of 120-160 characters.",
    "Explain what it does and when to reuse it. Return only the sentence, no markdown or quotes.",
    `Signature: ${signature}`,
    metaDescription ? `Existing description: ${metaDescription}` : "",
    "Code:",
    bmlText.slice(0, 6000),
  ]
    .filter(Boolean)
    .join("\n");
  try {
    const response = await model.sendRequest([ChatMessage.User(prompt)], {}, token);
    let text = "";
    for await (const chunk of response.text) text += chunk;
    const cleaned = normalizeSummary(text.replace(/^["']|["']$/g, ""));
    return cleaned || null;
  } catch (error) {
    log(output, `AI summary failed for ${signature}; using static fallback`, error);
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
  const model = await selectLmModel(output);
  if (!model) {
    log(output, `No vscode.lm chat model available for ${label}; generating library-directory.md with static summaries.`);
  }

  const entries: LibraryDirectoryEntry[] = [];
  let aiCount = 0;
  let reusedCount = 0;

  await vscode.window.withProgress(
    { location: vscode.ProgressLocation.Notification, title: `Building Library Directory for ${label}...`, cancellable: true },
    async (progress, token) => {
      for (let i = 0; i < libraries.length; i++) {
        if (token.isCancellationRequested) break;
        const lib = libraries[i];
        progress.report({ message: `${i + 1}/${libraries.length}: ${lib.variableName}`, increment: 100 / libraries.length });
        const parsed = lib.metaText ? parseMeta(lib.metaText).meta : null;
        const signature = parsed ? buildLibrarySignature(lib.kind, parsed) : `${lib.kind}.${lib.variableName}() -> String`;
        const hash = hashScriptInputs(lib.bmlText, lib.metaText);
        const key = directoryKey(lib.kind, lib.variableName, lib.process);
        const prev = existing.get(key);

        let summary: string;
        if (prev && prev.hash === hash && prev.summary) {
          summary = prev.summary;
          reusedCount++;
        } else {
          const ai = model ? await summarizeWithLm(model, signature, parsed?.description ?? "", lib.bmlText, token, output) : null;
          if (ai) aiCount++;
          summary = ai ?? staticSummaryForScript(parsed, lib.bmlText);
        }

        entries.push({
          kind: lib.kind,
          process: lib.process,
          variableName: lib.variableName,
          signature,
          summary,
          calls: detectCallsAndEffects(lib.bmlText),
          userNotes: prev?.userNotes ?? "",
          hash,
        });
      }
    },
  );

  if (entries.length > 0) {
    await writeTextFile(dirPath, renderLibraryDirectory(entries));
    log(output, `Updated ${dirPath}: ${entries.length} libraries (${aiCount} AI-summarized, ${reusedCount} unchanged).`);
  }
  return entries.length;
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
