// The type of each built-in function: its folder in the Explorer, stored as `category` in the catalog.

import type { FunctionFolder } from "../../src/shared/function-library.ts";
import type { CatalogEntry } from "./parse.ts";

/** Help page category -> folder. */
const BY_CATEGORY: Readonly<Record<string, FunctionFolder>> = {
  String: "String",
  Math: "Math",
  Dates: "Date",
  Arrays: "Array",
  Dictionaries: "Dictionary",
  JSON: "JSON",
  XML: "XML",
  "URL Access": "URL",
  "Direct DB Access": "Database",
  Conditional: "Conditions and Loops",
  "Others (BOM Mapping)": "BOM",
  "Others (User Sessions)": "Session and Global Storage",
  "Other (Global Dictionary)": "Session and Global Storage",
  "Others (System Configuration)": "System Data",
  "Others (Constants)": "Constants",
  Others: "Other",
};

/** Functions the help pages list elsewhere, or that the API's one large "Others" group hides. */
const BY_NAME: Readonly<Record<string, FunctionFolder>> = {
  makeurlparam: "URL",
  stringbuilder: "String Builder",
  sbappend: "String Builder",
  sbtostring: "String Builder",
  configureabo: "BOM",
};

export function folderOf(entry: Pick<CatalogEntry, "name" | "category">): FunctionFolder {
  const folder = BY_NAME[entry.name] ?? BY_CATEGORY[entry.category];
  if (folder === undefined) throw new Error(`No folder for ${entry.name} (${entry.category})`);
  return folder;
}
