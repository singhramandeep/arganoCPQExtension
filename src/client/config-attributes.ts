// The saved attributes of configuration on disk, for the Explorer, the Configuration Attributes page and Analyze Code.

import { existsSync, statSync } from "node:fs";
import { join } from "node:path";
import { assignedNames, usedVariableNames } from "../shared/analysis.ts";
import { CONFIG_ATTRIBUTE_USES_JSON, CONFIG_ATTRIBUTES_JSON, countConfigUses, parseConfigAttributesFile, parseConfigAttributeUses, productNamesIn, productPathOf } from "../shared/config-attributes.ts";
import type { ConfigAttributesFile, ConfigAttributeUses } from "../shared/config-attributes.ts";
import type { ProductNames } from "../shared/cpq-names.ts";
import { workspaceScriptOf } from "../shared/open-workspace.ts";
import { parse } from "../shared/parser.ts";
import type { CountedScript } from "../shared/server-scripts.ts";
import { writeTextFile } from "./files.ts";
import { textAt } from "./workspace-target.ts";

const cachedNames = new WeakMap<ConfigAttributesFile, ProductNames>();
const cached = new Map<string, { stamp: string; file: ConfigAttributesFile | null }>();

/** Null when the attributes are not fetched. The file can be large, so it is read again only after a change. */
export function readConfigAttributes(root: string): ConfigAttributesFile | null {
  const path = join(root, "metadata", CONFIG_ATTRIBUTES_JSON);
  const stat = statSync(path, { throwIfNoEntry: false });
  if (stat === undefined) return null;
  const stamp = `${stat.mtimeMs}:${stat.size}`;
  const known = cached.get(path);
  if (known?.stamp === stamp) return known.file;
  const file = parseConfigAttributesFile(textAt(path) ?? "");
  cached.set(path, { stamp, file });
  return file;
}

/** With `readConfigAttributes` null: a file that is there is damaged, not missing. */
export function isConfigFileThere(root: string): boolean {
  return existsSync(join(root, "metadata", CONFIG_ATTRIBUTES_JSON));
}

/** The CPQ names of the products; empty until the configuration attributes are fetched. */
export function productNamesOf(root: string): ProductNames {
  const file = readConfigAttributes(root);
  if (file === null) return new Map();
  const names = cachedNames.get(file) ?? productNamesIn(file);
  cachedNames.set(file, names);
  return names;
}

export const readConfigUses = (root: string): ConfigAttributeUses => parseConfigAttributeUses(textAt(join(root, "metadata", CONFIG_ATTRIBUTE_USES_JSON)) ?? "");

/** Also in the text of a query. A name that the script gives a value to itself is its own variable. */
function namesReadBy(code: string): Set<string> {
  const { program } = parse(code);
  const assigned = assignedNames(program);
  return new Set([...usedVariableNames(program)].filter((name) => !assigned.has(name)));
}

/** Counts the uses in the configuration scripts of All Code; a copy counts in place of its original. Returns how many scripts were read. */
export async function countConfigAttributeUses(root: string, scripts: readonly CountedScript[]): Promise<number> {
  const file = readConfigAttributes(root);
  if (file === null) return 0;
  const read = scripts.flatMap(({ path }) => {
    const script = workspaceScriptOf(path);
    const product = script === null ? null : productPathOf(script.segments);
    const code = product === null ? null : textAt(path);
    return product === null || code === null ? [] : [{ path: product, names: namesReadBy(code) }];
  });
  // Also without scripts, so that old counts do not stay.
  await writeTextFile(join(root, "metadata", CONFIG_ATTRIBUTE_USES_JSON), `${JSON.stringify(countConfigUses(file, read), null, 1)}\n`);
  return read.length;
}
