// The compile check of a Script review: asks the CPQ server whether the rewrite validates, and when it does not,
// sends the server's errors back to the model for a fix, up to argano.bml.ai.maxValidateRetries times.
// Read-only: it only calls validate (never save or deploy), never on production, and never prompts for a password.

import { environmentLabel } from "../shared/environment-tags.ts";
import * as vscode from "vscode";
import { parseCodeReply } from "../shared/script-review.ts";
import { buildFixPrompt } from "../shared/script-review-prompt.ts";
import type { CompileOutcome } from "../shared/script-review-store.ts";
import type { ValidationResult } from "../shared/validate.ts";
import { PROCESS_NOT_SELECTED_MESSAGE } from "../shared/selected-processes.ts";
import { cpqRelativePath } from "../shared/validate.ts";
import { validateScriptText } from "./commands/validate.ts";
import type { EnvironmentService } from "./environment-service.ts";
import { log } from "./files.ts";
import { completeWithModel } from "./lm-models.ts";
import type { LmChatModel } from "./lm-models.ts";

/** Where and how to ask the server: the script's path in the environment, the environment and its saved password. */
export interface CompileTarget {
  relBml: string;
  environment: { url: string; username: string };
  password: string;
  /** `Customer / Environment`, for messages. */
  label: string;
}

export type TargetLookup = { target: CompileTarget } | { reason: string };

/** Finds the server to check against, or why there is none. Non-prod with a saved password only. */
export async function compileTargetFor(service: EnvironmentService, filePath: string): Promise<TargetLookup> {
  const relBml = cpqRelativePath(filePath);
  if (relBml === null) return { reason: "the script is not inside a CPQ environment folder" };
  if (service.isUnselected(filePath)) return { reason: PROCESS_NOT_SELECTED_MESSAGE };
  const detected = service.detect(filePath);
  if (detected === null) return { reason: "the script is not inside a known environment folder" };
  if (detected.environment.type === "prod") return { reason: "production environments are never checked automatically" };
  const password = await service.getPassword(detected.customer.name, detected.environment.name);
  if (password === undefined || password === "") return { reason: "no saved password for this environment (run BML: Validate on Server once)" };
  return { target: { relBml, environment: detected.environment, password, label: environmentLabel(detected.customer.name, detected.environment) } };
}

export interface CompileInput {
  lookup: TargetLookup;
  /** The rewrite to check. */
  code: string;
  metaText: string | null;
  maxRetries: number;
  inlineCommentEveryLines: number;
  model: LmChatModel;
  token: vscode.CancellationToken;
  output: vscode.OutputChannel;
}

export interface CompileResult {
  /** The rewrite after any fixes the model made. */
  code: string;
  compile: CompileOutcome;
}

function errorTexts(result: ValidationResult): string[] {
  const texts = result.errors.map((e) => (e.line === null ? e.message : `Line ${e.line}: ${e.message}`));
  return texts.length > 0 ? texts : ["The server rejected the script without a line number. See the Oracle CPQ BML Workbench output."];
}

async function checkOnce(input: CompileInput, target: CompileTarget, code: string): Promise<CompileOutcome> {
  const controller = new AbortController();
  const subscription = input.token.onCancellationRequested(() => controller.abort());
  try {
    const result = await validateScriptText({ relBml: target.relBml, bmlText: code, metaText: input.metaText, environment: target.environment, password: target.password, signal: controller.signal });
    log(input.output, `Script review compile check on ${target.label}: ${result.valid ? "passed" : "failed"}`);
    return result.valid ? { status: "passed", environment: target.label, errors: [] } : { status: "failed", environment: target.label, errors: errorTexts(result) };
  } catch (error) {
    log(input.output, `Script review compile check on ${target.label} could not run`, error);
    return { status: "not-checked", errors: [], reason: `the CPQ server could not be reached (${error instanceof Error ? error.message : String(error)})` };
  } finally {
    subscription.dispose();
  }
}

/** Asks the model to fix the errors. Null when it fails or answers in the wrong shape, so the failure is reported as it is. */
async function askForFix(input: CompileInput, code: string, errors: readonly string[]): Promise<string | null> {
  try {
    const reply = await completeWithModel(input.model, buildFixPrompt({ rewriteCode: code, errors, inlineCommentEveryLines: input.inlineCommentEveryLines }), input.token);
    const parsed = parseCodeReply(reply);
    if (!parsed.ok) log(input.output, `Script review fix reply could not be used: ${parsed.error}`);
    return parsed.ok ? parsed.code : null;
  } catch (error) {
    log(input.output, "Script review fix request failed", error);
    return null;
  }
}

/** Checks the rewrite on the server and, on failure, lets the model fix it, up to `maxRetries` times. */
export async function compileRewrite(input: CompileInput): Promise<CompileResult> {
  if ("reason" in input.lookup) return { code: input.code, compile: { status: "not-checked", errors: [], reason: input.lookup.reason } };
  let code = input.code;
  for (let attempt = 0; ; attempt++) {
    const compile = await checkOnce(input, input.lookup.target, code);
    if (compile.status !== "failed" || attempt >= input.maxRetries || input.token.isCancellationRequested) return { code, compile };
    const fixed = await askForFix(input, code, compile.errors);
    if (fixed === null) return { code, compile };
    code = fixed;
  }
}
