// The model side of a Script review: the bundled knowledge that goes with the code, and the request with one repair retry.

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type * as vscode from "vscode";
import { parseReviewReply } from "../shared/script-review.ts";
import type { ScriptReview } from "../shared/script-review.ts";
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

/** Asks for the review. A reply in the wrong shape gets one more try with the problem named; then the raw reply is returned. */
export async function requestReview(model: LmChatModel, prompt: string, token: vscode.CancellationToken, output: vscode.OutputChannel): Promise<ReviewRequest> {
  const first = await completeWithModel(model, prompt, token);
  const parsed = parseReviewReply(first);
  if (parsed.ok) return parsed;
  log(output, `Script review reply could not be used (${parsed.error}); asking once more.`);
  const second = await completeWithModel(model, `${prompt}\n\n## Your previous reply\n${first}\n\n${buildRepairPrompt(parsed.error)}`, token);
  const again = parseReviewReply(second);
  if (!again.ok) log(output, `Script review reply could not be used after a second try: ${again.error}`);
  return again.ok ? again : { ok: false, error: again.error, raw: second };
}
