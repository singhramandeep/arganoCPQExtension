// The prompt and the reply for "Improve with AI" and "Generate with AI" of a call to action. The model gets what the user
// typed and how many scripts there are of each type: never code, and never the name of a script. Pure.

import { conditionsOf } from "./change-request.ts";
import { counted } from "./counted.ts";
import type { SearchDraft } from "./saved-searches.ts";
import { NO_FILTERS } from "./search-table.ts";

export type CallMode = "improve" | "generate";

const MAX_REPLY = 5000;

/** `types`: the category of each selected result, such as `Commerce > Library function`. */
export function callToActionPrompt(mode: CallMode, draft: SearchDraft, types: readonly string[]): string {
  const counts = new Map<string, number>();
  for (const type of types) counts.set(type, (counts.get(type) ?? 0) + 1);
  const found = types.length === 0 ? "" : `Scripts to change: ${types.length}. By type:\n${[...counts].map(([type, count]) => `- ${type}: ${count}`).join("\n")}`;
  const pairs = draft.pairs.map(({ from, to }) => (to === "" ? `- remove "${from}"` : `- "${from}" becomes "${to}"`)).join("\n");
  return [
    mode === "improve"
      ? "Improve this call to action for a developer who has to change Oracle CPQ BML scripts. Keep its meaning and every name, path and number in it. Make it clear and complete."
      : "Write a call to action for a developer who has to change Oracle CPQ BML scripts. Say what to change, what to look out for, and how to check the result.",
    "The document lists every script and line below your text, so do not list them. Use only the facts here. When something is not known, do not make it up. Write short, plain sentences, with a numbered list when there are steps. At most 200 words. Reply with the text only: no heading and no introduction.",
    draft.name === "" ? "" : `Title: ${draft.name}`,
    draft.description.trim() === "" ? "" : `Description: ${draft.description.trim()}`,
    draft.callToAction.trim() === "" ? "" : `${mode === "improve" ? "The call to action" : "Notes of the author"}:\n${draft.callToAction.trim()}`,
    `The search that found the scripts:\n${conditionsOf(draft.query, NO_FILTERS).map((line) => `- ${line}`).join("\n")}`,
    pairs === "" ? "" : `Texts to replace:\n${pairs}`,
    found,
  ].filter((part) => part !== "").join("\n\n");
}

/** The text of the reply, or null when there is nothing to use. */
export function readCallToAction(reply: string): string | null {
  const text = reply.trim().replace(/^```\w*\n([\s\S]*?)\n?```$/, "$1").replace(/^#+\s*call to action\s*\n+/i, "").trim();
  return text === "" ? null : text.slice(0, MAX_REPLY);
}
