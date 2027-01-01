// Language models for the features that send code to an AI: listing them, asking the user which one may read the code, and calling it.
// Used by library summaries, Script review, Regenerate Code and the developer document. Model choice stays vendor-neutral (Copilot, Claude or any other provider).

import { homedir } from "node:os";
import * as vscode from "vscode";
import { CLAUDE_CLI_MODEL_ID, claudeCliCandidates, findClaudeCli, runClaudePrompt } from "../shared/claude-cli.ts";
import { defaultSummaryModel, orderSummaryModels } from "../shared/library-directory.ts";
import type { LibrarySummaryMode, SummaryModelInfo } from "../shared/library-directory.ts";
import { showQuickPick } from "./dialogs.ts";
import type { AccessRefusal } from "../shared/access.ts";
import { accessRefusal, AccessRefusedError, tellRefusal } from "./access-gate.ts";
import { generationOfScope, noteGeneration, noteRefused, siteOfScope } from "./action-scope.ts";
import { log } from "./files.ts";

export interface LmChatModel extends SummaryModelInfo {
  sendRequest: (
    messages: unknown[],
    options: Record<string, unknown>,
    token: vscode.CancellationToken,
  ) => Promise<{ text: AsyncIterable<string> }>;
  /** Set for sources that take plain text (Claude Code), instead of VS Code chat messages. */
  completeText?: (prompt: string, token: vscode.CancellationToken) => Promise<string>;
  /** The most input the model accepts, when it says so. */
  maxInputTokens?: number;
}

/** Claude Code's CLI as a model source, when it is installed (the Claude Code extension or a user install). */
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

/** Lists every chat model VS Code offers, from any vendor (Copilot, Claude or another provider extension), plus Claude Code. */
export async function listLmModels(output: vscode.OutputChannel): Promise<LmChatModel[]> {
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

/** Sends one prompt to a model and returns its full text reply. Throws when the model or the request fails. */
export async function completeWithModel(model: LmChatModel, prompt: string, token: vscode.CancellationToken): Promise<string> {
  const generation = generationOfScope();
  try {
    await generation.begin();
  } catch (error) {
    if (error instanceof AccessRefusedError) noteRefused(error.refusal.reason);
    throw error;
  }
  let answer = "";
  try {
    answer = await ask(model, prompt, token);
    return answer;
  } finally {
    if (generation.end(answer.trim() !== "" && !token.isCancellationRequested)) noteGeneration(model.id);
  }
}

async function ask(model: LmChatModel, prompt: string, token: vscode.CancellationToken): Promise<string> {
  if (model.completeText !== undefined) return model.completeText(prompt, token);
  const ChatMessage = (vscode as unknown as { LanguageModelChatMessage?: { User: (text: string) => unknown } }).LanguageModelChatMessage;
  if (ChatMessage?.User === undefined) throw new Error("This VS Code has no language model chat API.");
  const response = await model.sendRequest([ChatMessage.User(prompt)], {}, token);
  let text = "";
  for await (const chunk of response.text) text += chunk;
  return text;
}

export interface ChooseModelOptions {
  /** From the user-level setting; "ask" shows the picker, "always" uses the remembered model, "never" sends nothing. */
  mode: LibrarySummaryMode;
  /** What is being sent, for the log: `AI library summaries for Acme / DEV`. */
  subject: string;
  /** What happens when no model is used, for the log: `using static summaries`. */
  fallback: string;
  /** The question at the top of the picker. */
  consentTitle: string;
  /** The setting that controls this, without the `argano.bml.` prefix. */
  settingName: string;
  /** What the model reads, in the picker; `this code` when left out. */
  reads?: string;
  /** The picker's "send nothing" entry. */
  declineLabel: string;
  declineDetail: string;
  /** globalState key that remembers the last model. */
  lastModelKey: string;
  state: vscode.Memento | undefined;
  output: vscode.OutputChannel;
}

export type NoModelReason = "never" | "no-models" | "declined" | AccessRefusal;
export type ModelChoice = { model: LmChatModel } | { model: null; reason: NoModelReason };

const none = (reason: NoModelReason): ModelChoice => ({ model: null, reason });

/** Picks the model that may read the code, or says why none was picked. The picker names how much will be sent. */
export async function chooseModel(options: ChooseModelOptions): Promise<ModelChoice> {
  const { mode, subject, fallback, output } = options;
  if (mode === "never") {
    log(output, `${subject} is off (argano.bml.${options.settingName} = never); ${fallback}.`);
    return none("never");
  }
  const refusal = accessRefusal({ needs: ["aiExtension"], url: siteOfScope() });
  if (refusal !== null) {
    log(output, `${subject}: ${refusal.text} So ${fallback}.`);
    return none(refusal);
  }
  const models = await listLmModels(output);
  if (models.length === 0) {
    log(output, `No AI model available for ${subject} (no VS Code language model and no Claude Code); ${fallback}.`);
    return none("no-models");
  }
  const lastId = options.state?.get<string>(options.lastModelKey);
  if (mode === "always") {
    const model = defaultSummaryModel(models, lastId);
    if (model === null) return none("no-models");
    log(output, `${subject} uses ${model.name} (${model.vendor}).`);
    return { model };
  }
  return pickModel(models, lastId, options);
}

async function pickModel(models: LmChatModel[], lastId: string | undefined, options: ChooseModelOptions): Promise<ModelChoice> {
  type Item = vscode.QuickPickItem & { model: LmChatModel | null };
  const items: Item[] = [
    ...orderSummaryModels(models, lastId).map((model) => ({
      label: `$(sparkle) ${model.name}`,
      description: [model.vendor, model.family].filter(Boolean).join(" · "),
      detail: model.id === lastId ? "Used last time" : undefined,
      model,
    })),
    { label: `$(circle-slash) ${options.declineLabel}`, description: "Send nothing", detail: options.declineDetail, model: null },
  ];
  const picked = await showQuickPick(items, {
    title: options.consentTitle,
    placeHolder: `Choose the AI model that may read ${options.reads ?? "this code"}, or send nothing. Set argano.bml.${options.settingName} to "always" or "never" to stop this question.`,
    ignoreFocusOut: true,
  });
  if (picked?.model == null) {
    log(options.output, `${options.subject} declined; ${options.fallback}.`);
    return none("declined");
  }
  await options.state?.update(options.lastModelKey, picked.model.id);
  log(options.output, `${options.subject} uses ${picked.model.name} (${picked.model.vendor}).`);
  return { model: picked.model };
}

/** Says why no model was used. Declining needs no message. */
export async function explainNoModel(reason: NoModelReason, settingName: string): Promise<void> {
  if (typeof reason === "object") tellRefusal(reason);
  else if (reason === "never") {
    const open = await vscode.window.showInformationMessage(`AI script features are turned off (argano.bml.${settingName} is "never").`, "Open Setting");
    if (open === "Open Setting") void vscode.commands.executeCommand("workbench.action.openSettings", `argano.bml.${settingName}`);
  } else if (reason === "no-models") {
    void vscode.window.showInformationMessage("No AI language model is available in VS Code.");
  }
}
