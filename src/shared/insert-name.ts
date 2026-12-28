// The text that "Insert in Code" puts at the cursor for a name of a metadata list. Pure.

import { ATTRIBUTE_NAME, LIBRARY_NAME } from "./meta-panel-model.ts";
import type { EditableList } from "./meta-panel-model.ts";

/** Null for a name that is not one of the list, because the message comes from a page. */
export function insertTextOf(list: EditableList, name: string, parameters: readonly string[]): string | null {
  if (list === "libraryFunctions") return LIBRARY_NAME.test(name) ? `${name}(${parameters.join(", ")})` : null;
  if (!ATTRIBUTE_NAME.test(name)) return null;
  return list === "subDocAttributes" ? `line.${name}` : name;
}
