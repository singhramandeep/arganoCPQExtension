// The attributes of configuration: how CPQ sends them, the file they are saved in, and which of them a script can use.
// A script uses the attributes of its own product level and of every level above it, never those of a level below or of
// another product beside it.

import { diskName } from "./all-code.ts";
import { productsOf } from "./all-code-tree.ts";
import { productNames } from "./cpq-names.ts";
import type { ProductNames } from "./cpq-names.ts";
import { productLevelOf } from "./script-types.ts";
import type { ProductLevel } from "./script-types.ts";

export const CONFIG_ATTRIBUTES_JSON = "configuration-attributes.json";
export const CONFIG_ATTRIBUTE_USES_JSON = "configuration-attribute-uses.json";

export interface ConfigAttribute {
  /** The primary key in CPQ. Missing in files that a version before 0.1.128 saved, and when CPQ does not send it. */
  id?: number;
  variableName: string;
  label: string;
  description: string;
  type: string;
  /** For example "Single Select Menu"; empty when CPQ does not send it. */
  displayType: string;
  required: boolean;
  status: string;
  isArray: boolean;
  /** The variable name of its array set. */
  arraySet: string | null;
}

export interface ArraySet {
  variableName: string;
  label: string;
}

/** The attributes that belong to one product itself, without those of the levels above it. */
export interface ProductAttributes {
  /** Variable names of family, line and model; empty for All Products. */
  path: string[];
  label: string;
  attributes: ConfigAttribute[];
  arraySets: ArraySet[];
  /** False when CPQ did not answer every request, so a name that is missing here can still be right. */
  isComplete: boolean;
}

export interface ConfigAttributesFile {
  fetchedAt: string;
  environment: string;
  /** Every family of the site, with the choice of the user. */
  families: { variableName: string; label: string; isChosen: boolean }[];
  /** False when CPQ did not give the attributes of All Products. */
  isAllProductsKnown: boolean;
  products: ProductAttributes[];
  /** Saved by a version that keeps the IDs. It says nothing about whether CPQ sent them. */
  hasIds?: boolean;
}

export interface Product {
  variableName: string;
  label: string;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const textOf = (value: unknown): string => (typeof value === "string" ? value : "");
const displayValueOf = (value: unknown): string => (isRecord(value) ? textOf(value.displayValue) : textOf(value));

/** A family has `variableName`; a line and a model have names of their own for the same. */
export function parseProduct(raw: unknown): Product | null {
  if (!isRecord(raw)) return null;
  const variableName = textOf(raw.variableName) || textOf(raw._bm_pline_variable_name) || textOf(raw._bm_model_variable_name);
  const label = textOf(raw.label) || textOf(raw._bm_pline_name) || textOf(raw._bm_model_name);
  return variableName === "" ? null : { variableName, label: label || variableName };
}

export function parseArraySet(raw: unknown): ArraySet | null {
  if (!isRecord(raw) || textOf(raw.variableName) === "") return null;
  return { variableName: textOf(raw.variableName), label: textOf(raw.name) || textOf(raw.variableName) };
}

export function parseConfigAttribute(raw: unknown, arraySet: string | null = null): ConfigAttribute | null {
  if (!isRecord(raw) || textOf(raw.variableName) === "") return null;
  return {
    ...(typeof raw.id === "number" && Number.isInteger(raw.id) ? { id: raw.id } : {}),
    variableName: textOf(raw.variableName),
    label: textOf(raw.name) || textOf(raw.label),
    description: textOf(raw.description),
    type: displayValueOf(raw.type),
    displayType: displayValueOf(raw.displayType),
    required: raw.required === true,
    status: displayValueOf(raw.status),
    isArray: raw.array === true || arraySet !== null,
    arraySet,
  };
}

/** The link to the attributes of All Products in the list of families. Oracle does not document one, but a site can send it. */
export function allProductsLink(raw: unknown): string | null {
  const links = isRecord(raw) && Array.isArray(raw.links) ? raw.links : [];
  const link = links.find((l) => isRecord(l) && /\/attributes\/?$/.test(textOf(l.href)));
  return isRecord(link) ? textOf(link.href) : null;
}

/** An attribute can be in the list of its product and in its array set; the one with the array set says more. */
export function mergeAttributes(own: readonly ConfigAttribute[], inSets: readonly ConfigAttribute[]): ConfigAttribute[] {
  const byName = new Map([...own, ...inSets].map((a) => [a.variableName, a]));
  return [...byName.values()].sort((a, b) => a.variableName.localeCompare(b.variableName));
}

const keyOf = (path: readonly string[]): string => path.map((name) => diskName(name).toLowerCase()).join("/");

/** Leaves out what a level above has too, because a site can send the attributes of the levels above again. */
export function withoutInherited(products: readonly ProductAttributes[]): ProductAttributes[] {
  const names = new Map(products.map((p) => [keyOf(p.path), new Set(p.attributes.map((a) => a.variableName))]));
  return products.map((product) => {
    const above = product.path.map((_, i) => names.get(keyOf(product.path.slice(0, i))));
    return { ...product, attributes: product.attributes.filter((a) => !above.some((set) => set?.has(a.variableName) === true)) };
  });
}

/** Fewer families, or fewer attributes, can be the same because someone copied them. */
const MIN_FAMILIES = 3;
const MIN_SHARED = 20;

/** Without the ID, so that a list with IDs is judged as one without them. */
const detailsOf = ({ id: _, ...details }: ConfigAttribute): string => JSON.stringify(details);

/** An ID that is not the same in every family is not the ID of the attribute of All Products. */
function withSharedId(attribute: ConfigAttribute, families: readonly ReadonlyMap<string, number | undefined>[]): ConfigAttribute {
  const { id, ...rest } = attribute;
  return id === undefined || families.some((ids) => ids.get(attribute.variableName) !== id) ? rest : attribute;
}

/**
 * CPQ can repeat the attributes of All Products in every family, without saying where they belong. What all families
 * that were read have, with the same details, is of All Products. One family must have nothing else: that shows that
 * CPQ repeats a list from above. In doubt nothing changes, and an unknown name stays a hint.
 */
export function withAllProducts<T extends Pick<ConfigAttributesFile, "products" | "isAllProductsKnown">>(file: T): T {
  const families = file.products.filter((p) => p.path.length === 1);
  if (file.products.some((p) => p.path.length === 0) || families.length < MIN_FAMILIES || !families.every((p) => p.isComplete)) return file;
  const [first, ...others] = families;
  const details = others.map((p) => new Set(p.attributes.map(detailsOf)));
  const ids = others.map((p) => new Map(p.attributes.map((a) => [a.variableName, a.id])));
  const attributes = first.attributes.filter((a) => details.every((known) => known.has(detailsOf(a)))).map((a) => withSharedId(a, ids));
  if (attributes.length < MIN_SHARED || !families.some((p) => p.attributes.length === attributes.length)) return file;
  const setNames = new Set(attributes.map((a) => a.arraySet));
  const all: ProductAttributes = { path: [], label: "All Products", attributes, arraySets: first.arraySets.filter((s) => setNames.has(s.variableName)), isComplete: true };
  const products = withoutInherited([all, ...file.products]).map((product) =>
    product.path.length === 0 ? product : { ...product, arraySets: product.arraySets.filter((s) => !setNames.has(s.variableName) || product.attributes.some((a) => a.arraySet === s.variableName)) },
  );
  return { ...file, products, isAllProductsKnown: true };
}

/** How many attributes a script of this product gets from the product itself, and from the levels above it. */
export function attributeCounts(file: ConfigAttributesFile, path: readonly string[]): { own: number; above: number } {
  const countAt = (length: number): number => file.products.filter((p) => p.path.length === length && keyOf(p.path) === keyOf(path.slice(0, length))).reduce((sum, p) => sum + p.attributes.length, 0);
  return { own: countAt(path.length), above: path.reduce((sum, _, length) => sum + countAt(length), 0) };
}

export function parseConfigAttributesFile(text: string): ConfigAttributesFile | null {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isRecord(raw) || !Array.isArray(raw.products) || !Array.isArray(raw.families)) return null;
  const isProduct = (p: unknown): boolean => isRecord(p) && Array.isArray(p.path) && Array.isArray(p.attributes) && Array.isArray(p.arraySets);
  return raw.products.every(isProduct) ? withAllProducts(raw as unknown as ConfigAttributesFile) : null;
}

/** How often each attribute is used, per product: `family/line` -> name -> number of scripts. */
export type ConfigAttributeUses = Readonly<Record<string, Readonly<Record<string, number>>>>;

export function parseConfigAttributeUses(text: string): ConfigAttributeUses {
  try {
    const raw: unknown = JSON.parse(text);
    return isRecord(raw) && Object.values(raw).every(isRecord) ? (raw as ConfigAttributeUses) : {};
  } catch {
    return {};
  }
}

/** The product a configuration script belongs to: `[]` for All Products, null when it is no configuration script. */
export function productPathOf(segments: readonly string[]): string[] | null {
  const products = productsOf(segments);
  return products.length === 0 ? null : products.slice(1);
}

export interface UsableAttribute {
  attribute: ConfigAttribute;
  /** The product it belongs to. */
  product: ProductAttributes;
  level: ProductLevel;
  /** In how many scripts of the whole site; undefined without Analyze Code. */
  uses?: number;
}

export interface UsableAttributes {
  /** For a rule of all products: the attributes of the families are only suggestions. */
  isAllProducts: boolean;
  attributes: UsableAttribute[];
  /**
   * What a name that is not in the list means. "wrong": every level is known. "maybeAllProducts": only the attributes of
   * All Products are not known. "unknown": say nothing.
   */
  missing: "wrong" | "maybeAllProducts" | "unknown";
}

const levelAt = (path: readonly string[]): ProductLevel => productLevelOf(path.length) ?? "Model";

function usesOf(uses: ConfigAttributeUses, path: readonly string[]): (name: string) => number[] {
  // The same product first, then its line and its family, then every product.
  const areas = path.map((_, i) => keyOf(path.slice(0, path.length - i)));
  const counts = [...areas, ""].map((area) => {
    const total = new Map<string, number>();
    for (const [product, names] of Object.entries(uses)) {
      if (area !== "" && product !== area && !product.startsWith(`${area}/`)) continue;
      for (const [name, count] of Object.entries(names)) total.set(name, (total.get(name) ?? 0) + count);
    }
    return total;
  });
  return (name) => counts.map((total) => total.get(name) ?? 0);
}

/** The attributes a script of this product can use, the most used first. */
export function usableAttributes(file: ConfigAttributesFile, path: readonly string[], uses: ConfigAttributeUses): UsableAttributes {
  const key = keyOf(path);
  const isAllProducts = path.length === 0;
  // A rule for all products gets the attributes of every family as suggestions, but none of them is certain.
  const products = isAllProducts ? file.products.filter((p) => p.path.length <= 1) : file.products.filter((p) => key === keyOf(p.path) || p.path.length === 0 || key.startsWith(`${keyOf(p.path)}/`));
  const hasUses = Object.keys(uses).length > 0;
  const countsOf = usesOf(uses, path);
  const ranked = products.flatMap((product) => {
    // Another family can have a different attribute with the same name, so only scripts below this product count.
    const usedBelow = usesOf(uses, product.path);
    return product.attributes.map((attribute) => {
      const counts = countsOf(attribute.variableName);
      return { counts, entry: { attribute, product, level: levelAt(product.path), ...(hasUses && { uses: usedBelow(attribute.variableName)[0] }) } };
    });
  });
  ranked.sort((a, b) => {
    const at = a.counts.findIndex((count, i) => count !== b.counts[i]);
    return at === -1 ? a.entry.attribute.variableName.localeCompare(b.entry.attribute.variableName) : b.counts[at] - a.counts[at];
  });
  const own = products.filter((p) => p.path.length > 0);
  const isKnown = !isAllProducts && own.length === path.length && own.every((p) => p.isComplete);
  return { attributes: ranked.map((r) => r.entry), isAllProducts, missing: !isKnown ? "unknown" : file.isAllProductsKnown ? "wrong" : "maybeAllProducts" };
}

/** The types of CPQ as BML has them. Others, such as HTML and Date, are not certain. */
const BML_TYPES: Readonly<Record<string, string>> = { Text: "String", Integer: "Integer", Float: "Float", Currency: "Float", Boolean: "Boolean" };
/** They can hold several values at once, and Oracle does not say how a script gets them. */
const SEVERAL_VALUES = /multi|^checkbox/i;

export function bmlTypeOf({ type, displayType, isArray }: ConfigAttribute): string | null {
  const known = SEVERAL_VALUES.test(displayType) ? undefined : BML_TYPES[type];
  return known === undefined ? null : `${known}${isArray ? "[]" : ""}`;
}

/** By name. In a rule of all products, an attribute of one family can also be a variable of the script, so it has no type. */
export function bmlTypesOf({ attributes, isAllProducts }: UsableAttributes): Map<string, string> {
  return new Map(
    attributes.flatMap(({ attribute, product }) => {
      const type = isAllProducts && product.path.length > 0 ? null : bmlTypeOf(attribute);
      return type === null ? [] : [[attribute.variableName, type] as const];
    }),
  );
}

export const isMenu = ({ displayType }: ConfigAttribute): boolean => /menu|pick list/i.test(displayType);

/** For the Explorer: by the type of CPQ, both A-Z, as Commerce Attributes has them. */
export function configTypeGroups(attributes: readonly ConfigAttribute[]): { type: string; attributes: ConfigAttribute[] }[] {
  const types = [...new Set(attributes.map((a) => a.type))].sort((a, b) => Number(a === "") - Number(b === "") || a.localeCompare(b));
  return types.map((type) => ({ type: type || "Other", attributes: attributes.filter((a) => a.type === type).sort((a, b) => a.variableName.localeCompare(b.variableName)) }));
}

/** Counts each script once per name. `scripts` hold the names that a script reads without assigning them. */
export function countConfigUses(file: ConfigAttributesFile, scripts: readonly { path: readonly string[]; names: ReadonlySet<string> }[]): ConfigAttributeUses {
  const found: Record<string, Record<string, number>> = {};
  const knownOf = new Map<string, ReadonlySet<string>>();
  for (const { path, names } of scripts) {
    const known = knownOf.get(keyOf(path)) ?? new Set(usableAttributes(file, path, {}).attributes.map((a) => a.attribute.variableName));
    knownOf.set(keyOf(path), known);
    const counts = (found[keyOf(path)] ??= {});
    for (const name of names) if (known.has(name)) counts[name] = (counts[name] ?? 0) + 1;
  }
  return found;
}

/** The CPQ names of the products in the file, also of the families that were not chosen. */
export const productNamesIn = ({ products, families }: ConfigAttributesFile): ProductNames => productNames(products, families);
