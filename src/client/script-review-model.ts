// The model side of a Script review: the bundled knowledge that goes with the code, and the request with one repair retry.

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type * as vscode from "vscode";
import { parseFindingsReply, parseReviewReply, parseRewriteReply } from "../shared/script-review.ts";
import type { ReviewRewrite, ScriptReview } from "../shared/script-review.ts";
import { CRITERIA_TOPIC, buildRepairPrompt, selectReviewTopics } from "../shared/script-review-prompt.ts";
import type { TopicText } from "../shared/script-review-prompt.ts";
import { log } from "./files.ts";
import { completeWithModel } from "./lm-models.ts";
import type { LmChatModel } from "./lm-models.ts";

export interface ReviewKnowledge {
  /** The Review criteria topic. */
  criteria: string;
  topics: TopicText[];
}

/** Reads the Review criteria and the bundled topics that fit this code, from the extension's `resources/topics` folder. */
export function loadReviewKnowledge(resourcesPath: string, code: string): ReviewKnowledge {
  const dir = join(resourcesPath, "topics");
  const read = (name: string): string => readFileSync(join(dir, name), "utf8");
  const names = selectReviewTopics(code, readdirSync(dir));
  return { criteria: read(CRITERIA_TOPIC), topics: names.map((name) => ({ name, text: read(name) })) };
}

export type ReviewRequest = { ok: true; review: ScriptReview } | { ok: false; error: string; raw: string };
export type RewriteRequest = { ok: true; rewrite: ReviewRewrite } | { ok: false; error: string; raw: string };

/** Sends a prompt; when the reply does not parse, asks once more with the reason. */
export async function requestWithRepair<T>(
  model: LmChatModel,
  prompt: string,
  parse: (reply: string) => { ok: true; value: T } | { ok: false; error: string },
  label: string,
  token: vscode.CancellationToken,
  output: vscode.OutputChannel,
): Promise<{ ok: true; value: T } | { ok: false; error: string; raw: string }> {
  // A cancelled request can also end in an error (Claude Code stops its process), which is not a failure to report.
  const ask = async (text: string): Promise<string> => {
    try {
      return await completeWithModel(model, text, token);
    } catch (error) {
      if (token.isCancellationRequested) return "";
      throw error;
    }
  };
  const first = await ask(prompt);
  if (token.isCancellationRequested) return { ok: false, error: "Cancelled.", raw: first };
  const parsed = parse(first);
  if (parsed.ok) return parsed;
  log(output, `${label} reply could not be used (${parsed.error}); asking once more.`);
  const second = await ask(`${prompt}\n\n## Your previous reply\n${first}\n\n${buildRepairPrompt(parsed.error)}`);
  if (token.isCancellationRequested) return { ok: false, error: "Cancelled.", raw: second };
  const again = parse(second);
  if (!again.ok) log(output, `${label} reply could not be used after a second try: ${again.error}`);
  return again.ok ? again : { ok: false, error: again.error, raw: second };
}

/** Asks for the combined review. */
export async function requestReview(model: LmChatModel, prompt: string, token: vscode.CancellationToken, output: vscode.OutputChannel): Promise<ReviewRequest> {
  const r = await requestWithRepair(model, prompt, (s) => { const p = parseReviewReply(s); return p.ok ? { ok: true, value: p.review } : p; }, "Script review", token, output);
  return r.ok ? { ok: true, review: r.value } : r;
}

/** Part 1: asks for findings only (summary, positives, negatives). */
export async function requestFindings(model: LmChatModel, prompt: string, token: vscode.CancellationToken, output: vscode.OutputChannel): Promise<ReviewRequest> {
  const r = await requestWithRepair(model, prompt, (s) => { const p = parseFindingsReply(s); return p.ok ? { ok: true, value: p.review } : p; }, "Script review findings", token, output);
  return r.ok ? { ok: true, review: r.value } : r;
}

/** Part 2: asks for the rewrite only, given the Part 1 findings. */
export async function requestRewrite(model: LmChatModel, prompt: string, token: vscode.CancellationToken, output: vscode.OutputChannel): Promise<RewriteRequest> {
  const r = await requestWithRepair(model, prompt, (s) => { const p = parseRewriteReply(s); return p.ok ? { ok: true, value: p.rewrite } : p; }, "Script review rewrite", token, output);
  return r.ok ? { ok: true, rewrite: r.value } : r;
}
