// How a commerce process or a product is named for the user: the CPQ name with the variable name behind it. This module
// alone writes that text and decides which name wins. Pure.

import { isProductRoot } from "./all-code-tree.ts";

/** The label a new environment gets in the settings. It says nothing about the process. */
const PLACEHOLDER_LABEL = "default";

/** `Oracle Quote to Order (oraclecpqo)`, or only the variable name when the other name is not known or the same. */
export function withVariableName(cpqName: string | undefined, variableName: string): string {
  const name = cpqName?.trim() ?? "";
  return name === "" || name === variableName ? variableName : `${name} (${variableName})`;
}

/** CPQ's own name wins over the label in the settings, which is free text of the user. */
export function processTitle(variableName: string, fromCpq: readonly (readonly [cpqName: string, variableName: string])[], label?: string): string {
  const known = fromCpq.find(([, of]) => of.toLowerCase() === variableName.toLowerCase())?.[0];
  const own = label === undefined || label.trim().toLowerCase() === PLACEHOLDER_LABEL ? undefined : label;
  return withVariableName(known ?? own, variableName);
}

/** The CPQ name of a product, by the variable names of the family, line and model without the root. */
export type ProductNames = ReadonlyMap<string, string>;

const keyOf = (path: readonly string[]): string => path.join("/").toLowerCase();

export function productNames(
  products: readonly { path: readonly string[]; label: string }[],
  families: readonly { variableName: string; label: string }[],
): ProductNames {
  // The families that were not chosen have a name too, but no lines and models.
  return new Map([...families.map((f) => [keyOf([f.variableName]), f.label] as const), ...products.map((p) => [keyOf(p.path), p.label] as const)]);
}

/** The last product of a path as All Code has it: with the root of all products first. */
export function productTitle(path: readonly string[], names: ProductNames): string {
  const last = path[path.length - 1] ?? "";
  const below = path.length > 0 && isProductRoot(path[0]) ? path.slice(1) : path;
  return below.length === 0 ? "All Products" : withVariableName(names.get(keyOf(below)), last);
}

/** Every product of a path, from the family down. */
export function productPathTitle(path: readonly string[], names: ProductNames): string {
  const below = path.length > 0 && isProductRoot(path[0]) ? path.slice(1) : path;
  return below.length === 0 ? "All Products" : below.map((_, i) => productTitle(below.slice(0, i + 1), names)).join(" > ");
}
