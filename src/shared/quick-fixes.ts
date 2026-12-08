// Maps diagnostics to editor commands that fix them. The commands are implemented by the extension client.

import type { Diagnostic } from "./diagnostics.ts";

export interface QuickFix {
  title: string;
  command: string;
  args: string[];
}

export const COMMANDS = {
  generateMetadata: "argano.bml.generateMetadata",
  addLibraryToMeta: "argano.bml.addLibraryToMeta",
  addAttributeToMeta: "argano.bml.addAttributeToMeta",
  addParameterToMeta: "argano.bml.addParameterToMeta",
} as const;

/** Without a meta file there is nothing to add a parameter to; generating one picks the undefined names up as parameters. */
function undefinedVariableFixes(path: string, data: Record<string, string>): QuickFix[] {
  if (data.layout === "outside") return [];
  if (data.metadata === "missing") return [{ title: "Generate metadata file", command: COMMANDS.generateMetadata, args: [path] }];
  return [{ title: `Add '${data.name}' as a parameter`, command: COMMANDS.addParameterToMeta, args: [path, data.name] }];
}

export function quickFixesFor(diagnostic: Diagnostic, path: string): QuickFix[] {
  const data = diagnostic.data ?? {};
  switch (diagnostic.code) {
    case "missing-metadata":
      return [{ title: "Generate metadata file", command: COMMANDS.generateMetadata, args: [path] }];
    case "undeclared-library":
      return [{ title: `Add '${data.library}' to libraryFunctions`, command: COMMANDS.addLibraryToMeta, args: [path, data.library] }];
    case "undefined-attribute":
      return [
        { title: `Add '${data.name}' to mainDocAttributes`, command: COMMANDS.addAttributeToMeta, args: [path, data.name, "mainDocAttributes"] },
        { title: `Add '${data.name}' to subDocAttributes`, command: COMMANDS.addAttributeToMeta, args: [path, data.name, "subDocAttributes"] },
      ];
    case "undefined-variable":
      return undefinedVariableFixes(path, data);
    default:
      return [];
  }
}
