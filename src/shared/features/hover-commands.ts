// The commands that hover links may run, and how such a link is written. The client trusts exactly this list.

import type { AttributeListName } from "../attribute-lists.ts";
import { COMMANDS } from "../quick-fixes.ts";

/** Opens the page of one built-in function (registered by the client). */
export const OPEN_FUNCTION_DOC_COMMAND = "argano.bml.openFunctionDoc";
export const FETCH_DATA_TABLES_COMMAND = "argano.bml.fetchDataTables";
export const FETCH_ATTRIBUTES_COMMAND = "argano.bml.fetchCommerceAttributes";
export const FETCH_ATTRIBUTE_DETAILS_COMMAND = "argano.bml.fetchAttributeDetails";
export const OPEN_SAVED_ATTRIBUTE_COMMAND = "argano.bml.openSavedAttribute";
export const OPEN_ATTRIBUTES_PANEL_COMMAND = "argano.bml.openAttributesPanel";
export const OPEN_SCRIPT_LINE_COMMAND = "argano.bml.openScriptLine";

export const HOVER_COMMANDS: readonly string[] = [
  FETCH_DATA_TABLES_COMMAND,
  FETCH_ATTRIBUTES_COMMAND,
  FETCH_ATTRIBUTE_DETAILS_COMMAND,
  OPEN_SAVED_ATTRIBUTE_COMMAND,
  OPEN_ATTRIBUTES_PANEL_COMMAND,
  OPEN_SCRIPT_LINE_COMMAND,
  COMMANDS.addAttributeToMeta,
  OPEN_FUNCTION_DOC_COMMAND,
];

/** Argument of a fetch command: fetch for the environment that this script belongs to, without asking. */
export interface ScriptEnvironmentArg {
  /** For a loose file that uses the saved tables of an environment, the path of those tables. */
  scriptPath: string;
}

export interface SavedAttributeArg {
  /** The saved `attributes.json`. */
  path: string;
  /** The name in that file, which can differ from the BML name. */
  name: string;
  scope: AttributeListName;
}

/** Argument of Open Attributes Panel: the list of the attribute, searched for its name. */
export interface AttributeInPanelArg extends ScriptEnvironmentArg {
  processVarName: string;
  scope: AttributeListName;
  name: string;
}

export interface ScriptLineArg {
  /** The script with the hover: a file path, or the URI of a script that was never saved. */
  path: string;
  /** Counted from 1. */
  line: number;
}

/** A Markdown link that runs `command`. `text` must be our own text, never text from CPQ. */
export function commandLink(text: string, command: string, ...args: unknown[]): string {
  const query = encodeURIComponent(JSON.stringify(args)).replace(/[()]/g, (c) => `%${c.charCodeAt(0).toString(16)}`);
  return `[${text}](command:${command}?${query})`;
}
