// Classifies a loose .bml file as a Commerce library or Util library based on commerce attribute usage.

import { extractIdentifiersFromBml } from "./analyze-code.ts";
import type { ScriptKind } from "./pathing.ts";

export interface BmlClassification {
  kind: ScriptKind;
  matchedAttributes: string[];
}

const COMMERCE_ATTR_SUFFIX_RE = /_(t|l)$/i;

/**
 * If the BML source uses any commerce attribute from `knownCommerceAttributes` (from metadata/attributes.json),
 * classifies it as `"commerce"`; otherwise `"util"`. When `knownCommerceAttributes` is empty, falls back to `_t`/`_l` suffixes.
 */
export function classifyBmlSource(source: string, knownCommerceAttributes: ReadonlySet<string>): BmlClassification {
  const identifiers = extractIdentifiersFromBml(source);
  const matched = new Set<string>();

  if (knownCommerceAttributes.size > 0) {
    const lowerKnown = new Set([...knownCommerceAttributes].map((a) => a.toLowerCase()));
    for (const id of identifiers) {
      if (lowerKnown.has(id.toLowerCase())) matched.add(id);
    }
  } else {
    for (const id of identifiers) {
      if (COMMERCE_ATTR_SUFFIX_RE.test(id)) matched.add(id);
    }
  }

  const matchedAttributes = [...matched].sort();
  return {
    kind: matchedAttributes.length > 0 ? "commerce" : "util",
    matchedAttributes,
  };
}
