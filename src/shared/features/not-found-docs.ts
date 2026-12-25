// Markdown for a name that never gets a value in its script and that nothing else explains: not a parameter, a system name,
// a constant or a known attribute. It says what the editor's own warning says about that name, and what to do next.

import { ATTRIBUTE_LISTS } from "../attribute-lists.ts";
import type { ScriptContext } from "../script-context.ts";
import { commandLink, FETCH_ATTRIBUTES_COMMAND } from "./hover-commands.ts";
import type { ScriptEnvironmentArg } from "./hover-commands.ts";
import { codeBlock, inlineCode } from "./markdown.ts";

/** What to do with an unknown name in a Loose script, which cannot read attributes. */
export const LOOSE_SCRIPT_ADVICE = "This file is outside a library folder, so it cannot read attributes. Assign the name first, or move this file into a library folder.";

function fetchLink(ctx: ScriptContext): string {
  const script: ScriptEnvironmentArg = { scriptPath: ctx.path };
  return commandLink("Fetch Commerce Attributes", FETCH_ATTRIBUTES_COMMAND, script);
}

function parametersLine(ctx: ScriptContext): string {
  return ctx.parameterNames === null ? "This script has no Meta file that can be read, so nothing declares it as a parameter." : "It is not a parameter.";
}

/** Whether the saved attributes can say that a name is wrong, and the text about them. */
function attributesState(ctx: ScriptContext): { fetched: boolean; text: string } {
  const process = `process ${inlineCode(ctx.entry?.location.process ?? "")}`;
  if (ctx.index.isUnselected(ctx.path)) return { fetched: false, text: `The ${process} is not selected for this environment, so its attributes are not used.` };
  if (ctx.index.knownAttributes(ctx.path) === undefined) return { fetched: false, text: `The attributes of ${process} were never fetched: ${fetchLink(ctx)}` };
  return { fetched: true, text: `It is not in the saved attributes of ${process}. Check the spelling, or fetch the attributes again: ${fetchLink(ctx)}` };
}

function commerceMarkdown(ctx: ScriptContext, name: string): string {
  const attributes = attributesState(ctx);
  const list = ATTRIBUTE_LISTS.find((l) => ctx.meta?.[l]?.includes(name));
  if (list !== undefined) return [codeBlock("bml", `(attribute) ${name}`), `*Declared in \`${list}\`*`, attributes.text].join("\n\n");
  const label = attributes.fetched ? "not found" : "not known";
  return [codeBlock("bml", `(${label}) ${name}`), `It never gets a value in this script. ${parametersLine(ctx)}`, attributes.text].join("\n\n");
}

export function notFoundMarkdown(ctx: ScriptContext, name: string): string {
  if (ctx.kind === "commerce") return commerceMarkdown(ctx, name);
  const reason = ctx.kind === "util" ? `${parametersLine(ctx)} A Util library cannot read quote attributes: pass the value in as a parameter.` : LOOSE_SCRIPT_ADVICE;
  return [codeBlock("bml", `(not found) ${name}`), `It never gets a value in this script. ${reason}`].join("\n\n");
}
