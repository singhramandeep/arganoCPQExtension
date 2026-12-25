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
  commentPrintStatement: "argano.bml.commentPrintStatement",
  convertToStringBuilder: "argano.bml.convertToStringBuilder",
  convertJsonArrayLoop: "argano.bml.convertJsonArrayLoop",
  convertSelectionToStringBuilder: "argano.bml.convertSelectionToStringBuilder",
  convertAllStringConcats: "argano.bml.convertAllStringConcats",
  markVariableVerified: "argano.bml.markVariableVerified",
  leaveOutOfChecks: "argano.bml.leaveOutOfChecks",
  getLatest: "argano.bml.getLatestFromServer",
  includeInChecks: "argano.bml.includeInChecks",
} as const;

/** Without a meta file there is nothing to add a parameter to; generating one picks the undefined names up as parameters. */
function undefinedVariableFixes(path: string, data: Record<string, string>): QuickFix[] {
  if (data.layout === "outside") return [];
  if (data.metadata === "missing") return [{ title: "Generate metadata file", command: COMMANDS.generateMetadata, args: [path] }];
  return [{ title: `Add '${data.name}' as a parameter`, command: COMMANDS.addParameterToMeta, args: [path, data.name] }];
}

/** One fix when the code shows what the items are, else a choice. */
function jsonArrayLoopFixes(path: string, data: Record<string, string>): QuickFix[] {
  if (data.start === undefined) return [];
  const fix = (type: string, note: string): QuickFix => ({ title: `Loop by index with jsonarrayget()${note}`, command: COMMANDS.convertJsonArrayLoop, args: [path, data.start, type] });
  return data.itemType !== undefined ? [fix(data.itemType, "")] : [fix("json", " (items are JSON objects)"), fix("string", " (items are text)")];
}

export function quickFixesFor(diagnostic: Diagnostic, path: string): QuickFix[] {
  const data = diagnostic.data ?? {};
  switch (diagnostic.code) {
    case "missing-metadata":
      return [{ title: "Generate metadata file", command: COMMANDS.generateMetadata, args: [path] }];
    case "undeclared-library":
      return [{ title: `Add '${data.library}' to libraryFunctions`, command: COMMANDS.addLibraryToMeta, args: [path, data.library] }];
    case "undefined-attribute":
      if (data.lineOnly === "true") return [];
      if (data.attrList === "mainDocAttributes" || data.attrList === "subDocAttributes" || data.attrList === "systemAttributes") {
        return [{ title: `Add '${data.name}' to ${data.attrList}`, command: COMMANDS.addAttributeToMeta, args: [path, data.name, data.attrList] }];
      }
      return [
        { title: `Add '${data.name}' to mainDocAttributes`, command: COMMANDS.addAttributeToMeta, args: [path, data.name, "mainDocAttributes"] },
        { title: `Add '${data.name}' to subDocAttributes`, command: COMMANDS.addAttributeToMeta, args: [path, data.name, "subDocAttributes"] },
      ];
    case "misplaced-attribute":
      return [{
        title: data.name === data.rightName ? `Move '${data.name}' to ${data.rightList}` : `List it as '${data.rightName}' in ${data.rightList}`,
        command: COMMANDS.addAttributeToMeta,
        args: [path, data.rightName, data.rightList, data.name, data.list],
      }];
    case "undefined-variable":
      return undefinedVariableFixes(path, data);
    case "print-statement":
      return data.start !== undefined && data.end !== undefined
        ? [{ title: "Comment out print statement", command: COMMANDS.commentPrintStatement, args: [path, data.start, data.end] }]
        : [];
    case "string-concat-in-loop":
    case "string-concat-append":
      return data.start !== undefined && data.end !== undefined
        ? [{ title: `Convert '${data.target ?? "string"}' concatenation to stringbuilder()`, command: COMMANDS.convertToStringBuilder, args: [path, data.start, data.end] }]
        : [];
    case "json-array-loop":
      return jsonArrayLoopFixes(path, data);
    case "verify-variable":
      return data.start !== undefined ? [{ title: "Mark variable as verified", command: COMMANDS.markVariableVerified, args: [path, data.start] }] : [];
    default:
      return [];
  }
}
