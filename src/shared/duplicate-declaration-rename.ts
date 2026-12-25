// The other quick fix for a Duplicate declaration: gives the second object, and every later use, its own name. The rule
// decides whether every later use is certain to mean the second object; here is only which names change. Pure.

import { isJudgedText } from "./duplicate-declaration-fix.ts";
import type { FixEdit } from "./duplicate-declaration-fix.ts";
import { newNameProblem } from "./features/navigation.ts";
import type { ScriptContext } from "./script-context.ts";
import { variableOccurrences } from "./symbols.ts";

/** The client asks the server for the edits, because the user types the new name. */
export const RENAME_SECOND_REQUEST = "argano/renameSecondDeclaration";
export const RENAME_SECOND_COMMAND = "argano.bml.renameSecondDeclaration";

/** What the light bulb passes to the command. */
export interface RenameSecondArg {
  uri: string;
  name: string;
  /** Offset of the second declaration. */
  start: number;
  /** Which text the rule judged. */
  judgedText: string;
  suggestion: string;
}

export interface RenameSecondParams extends Pick<RenameSecondArg, "uri" | "name" | "start" | "judgedText"> {
  newName: string;
}

/** Also true for an attribute that only the Meta file lists, because its environment's attributes can be not fetched. */
function isAttribute({ index, path, meta }: ScriptContext, name: string): boolean {
  const listed = [meta?.mainDocAttributes, meta?.subDocAttributes, meta?.systemAttributes, meta?.attributes];
  return listed.some((list) => list?.includes(name)) || index.commerceAttributes(path).some((e) => e.attribute.variableName === name);
}

/** The edits, or a message that says why the name cannot be used. */
export function renameSecondEdits(ctx: ScriptContext, { name, start, judgedText, newName }: Omit<RenameSecondParams, "uri">): FixEdit[] | string {
  if (!isJudgedText(ctx.source, judgedText)) return "The script has changed. Choose the quick fix again.";
  const problem = newName === name ? `Type another name than '${name}'.` : newNameProblem(ctx, newName);
  if (problem !== null) return problem;
  if (newName.startsWith("_")) return "Names that start with '_' belong to CPQ.";
  if (isAttribute(ctx, newName)) return `'${newName}' is the name of an attribute.`;
  return variableOccurrences(ctx.program, name)
    .filter((span) => span.start >= start)
    .map((span) => ({ ...span, newText: newName }));
}
