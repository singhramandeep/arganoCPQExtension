// Markdown for a name that never gets a value in its script and that nothing else explains: not a parameter, a system name,
// a constant or a known attribute. Also for `line.<name>` when that is not a known attribute. It says what the editor's own warning says about that name, and what to do next.

import { isAllCodePath } from "../all-code.ts";
import { areNamesChecked } from "../open-workspace.ts";
import { ATTRIBUTE_LISTS } from "../attribute-lists.ts";
import type { ScriptContext } from "../script-context.ts";
import { checkScope, hasAttributeEnding } from "../rules/variables.ts";
import { commandLink, FETCH_ATTRIBUTES_COMMAND } from "./hover-commands.ts";
import type { ScriptEnvironmentArg } from "./hover-commands.ts";
import { codeBlock, escapeMarkdown, inlineCode } from "./markdown.ts";

const LOOSE_SCRIPT_LIMIT = "This file is outside a library folder, so it cannot read attributes.";
/** What to do with an unknown name in a Loose script, which cannot read attributes. */
export const LOOSE_SCRIPT_ADVICE = `${LOOSE_SCRIPT_LIMIT} Assign the name first, or move this file into a library folder.`;
const UTIL_ADVICE = "A Util library cannot read quote attributes: pass the value in as a parameter.";

function fetchLink(ctx: ScriptContext): string {
  const script: ScriptEnvironmentArg = { scriptPath: ctx.path };
  return commandLink("Fetch Commerce Attributes", FETCH_ATTRIBUTES_COMMAND, script);
}

function parametersLine(ctx: ScriptContext): string {
  return ctx.parameterNames === null ? "This script has no Meta file that can be read, so nothing declares it as a parameter." : "It is not a parameter.";
}

/** Whether the saved attributes can say that a name is wrong, and the text about them. */
function attributesState(ctx: ScriptContext): { fetched: boolean; text: string } {
  const process = `process ${inlineCode(ctx.index.processTitle(ctx.path, ctx.entry?.location.process ?? ""))}`;
  if (ctx.index.isUnselected(ctx.path)) return { fetched: false, text: `The ${process} is not selected for this environment, so its attributes are not used.` };
  if (ctx.index.knownAttributes(ctx.path) === undefined) return { fetched: false, text: `The attributes of ${process} were never fetched: ${fetchLink(ctx)}` };
  return { fetched: true, text: `It is not in the saved attributes of ${process}. Check the spelling, or fetch the attributes again: ${fetchLink(ctx)}` };
}

/** `about` is what can be said about an undeclared name apart from the saved attributes. */
function commerceMarkdown(ctx: ScriptContext, name: string, about: readonly string[]): string {
  const attributes = attributesState(ctx);
  const list = ATTRIBUTE_LISTS.find((l) => ctx.meta?.[l]?.includes(name));
  if (list !== undefined) return [codeBlock("bml", `(attribute) ${name}`), `*Declared in \`${list}\`*`, attributes.text].join("\n\n");
  const label = attributes.fetched ? "not found" : "not known";
  return [codeBlock("bml", `(${label}) ${name}`), ...about, attributes.text].join("\n\n");
}

/** For `line.<name>`; null when nothing says that the name is meant as an attribute. */
export function lineNameNotFoundMarkdown(ctx: ScriptContext, name: string): string | null {
  const isDeclared = ATTRIBUTE_LISTS.some((l) => ctx.meta?.[l]?.includes(name));
  if (!isDeclared && !hasAttributeEnding(name)) return null;
  if (ctx.kind === "commerce") return commerceMarkdown(ctx, name, []);
  // The editor reports nothing about these, so the name itself is not called wrong.
  const reason = ctx.kind === "util" ? UTIL_ADVICE : `${LOOSE_SCRIPT_LIMIT} Move it into a library folder.`;
  return [codeBlock("bml", `(attribute) ${name}`), reason].join("\n\n");
}

export function notFoundMarkdown(ctx: ScriptContext, name: string): string {
  const scope = ctx.kind === null && ctx.index.configAttributes(ctx.path) !== null ? checkScope(ctx) : null;
  if (scope !== null && ctx.index.namesOfCpqVersion(ctx.path).has(name)) return [codeBlock("bml", `(from CPQ) ${name}`), "The version on the server uses this name, and it is in no attribute list, so it is not reported."].join("\n\n");
  if (scope !== null) return [codeBlock("bml", `(not found) ${name}`), `It never gets a value in this script. ${escapeMarkdown(scope.message(name))}.`].join("\n\n");
  if (!areNamesChecked(ctx.path, ctx.kind)) {
    const where = isAllCodePath(ctx.path) ? "All Code" : "configuration scripts";
    return [codeBlock("bml", `(not known) ${name}`), `It never gets a value in this script. Names are not checked in ${where}.`].join("\n\n");
  }
  if (ctx.meta?.namesFromCpq?.includes(name)) return [codeBlock("bml", `(from CPQ) ${name}`), "The version on the server uses this name, and it is in no attribute list, so it is not reported."].join("\n\n");
  if (ctx.kind === "commerce") return commerceMarkdown(ctx, name, [`It never gets a value in this script. ${parametersLine(ctx)}`]);
  const reason = ctx.kind === "util" ? `${parametersLine(ctx)} ${UTIL_ADVICE}` : LOOSE_SCRIPT_ADVICE;
  return [codeBlock("bml", `(not found) ${name}`), `It never gets a value in this script. ${reason}`].join("\n\n");
}
