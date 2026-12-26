import type { Diagnostic } from "../diagnostics.ts";
import { isOpenWorkspacePath } from "../open-workspace.ts";
import type { ScriptContext } from "../script-context.ts";

/** Explains why a file gets no library features: it is not in the pull-tool layout with a matching file name. */
export function libraryLayoutRule(ctx: ScriptContext): Diagnostic[] {
  if (ctx.kind !== null || isOpenWorkspacePath(ctx.path)) return [];
  const end = Math.min(1, ctx.source.length);
  const message =
    "Not a recognised library script, so it has no metadata or library links. Library scripts live in developerTools/bmlLibrary/<name>/<name>.bml " +
    "or commerceAndDocuments/processDefinition/<process>/<level>/libraries/<name>/<name>.bml, and the file name must match its folder.";
  return [{ code: "not-library-script", severity: "information", message, start: 0, end }];
}
