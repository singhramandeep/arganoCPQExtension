// The master list of Script types: what CPQ calls the scripts of rules, actions and configuration, and the Rule group of each. Pure.
// The same for every environment. Add a type here, with its section in the topics 37 or 38, never in the Explorer or in a check.

export type ScriptTypeArea = "Commerce" | "Configuration";

export interface ScriptType {
  area: ScriptTypeArea;
  group: string;
  /** As CPQ writes it; a type with two parts in the location has " - " between them. */
  type: string;
}

const types = (area: ScriptTypeArea, group: string, ...names: string[]): ScriptType[] => names.map((type) => ({ area, group, type }));
const commerce = (group: string, ...names: string[]): ScriptType[] => types("Commerce", group, ...names);
const configuration = (group: string, ...names: string[]): ScriptType[] => types("Configuration", group, ...names);

/** The types of a group are in the order the Explorer shows them: the condition first (user decision, 2026-12-28). */
export const SCRIPT_TYPES: readonly ScriptType[] = [
  // Oracle's new name for a Hiding Rule.
  ...commerce("Access Rule", "Access Rule Condition", "Access Rule Action"),
  ...commerce("Constraint Rule", "Constraint Rule Condition", "Constraint Rule Action"),
  ...commerce("Validation Rule", "Validation Rule Condition", "Validation Rule Action", "Validations"),
  ...commerce("Filter Rule", "Filter Rule Condition"),
  ...commerce("Transition Rule", "Transition Rule Condition"),
  ...commerce("Forwarding Rule", "Forwarded Group(s)"),
  ...commerce("Default Value", "Default Value of Attribute", "Default Values For Multiple Attributes"),
  ...commerce("Modify", "Modify Attribute Value", "Modify Multiple Attributes Before Formulas", "Modify Multiple Attributes After Formulas"),
  ...commerce("Auto Update", "Auto update values for multiple attributes before running formulas", "Auto update values for multiple attributes after running formulas"),
  ...commerce("Action", "Destination of Action"),
  ...commerce("Email", "Sender of Email", "Recipient(s) of Email", "Bcc Recipient(s) of Email", "Subject of Email", "Body of Email", "Sender of Notification Email", "Recipient(s) of Notification Email"),
  ...commerce("Integration", "Integration"),
  ...configuration("Constraint Rule", "Configuration Rule Condition", "Configuration Rule Action", "Configuration Rule Action Comment"),
  ...configuration("Recommendation Rule", "Configuration Rule Condition", "Configuration Rule Action"),
  ...configuration("Pricing Rule", "Configuration Rule Condition", "Configuration Price Include", "Configuration Price Amount", "Configuration Rule Comment - Price Comment"),
  ...configuration("Hiding Attribute Rule", "Configuration Rule Condition"),
  ...configuration("Configuration Flow Rule", "Configuration Rule Condition"),
  ...configuration("Recommended Items Rule", "Configuration Recommended Item"),
];

/** The folder of configuration rules whose name does not start with a known Rule group. */
export const OTHER_RULES = "Other Rules";

const PRODUCT_LEVELS = ["All Products", "Product Family", "Product Line", "Model"] as const;
export type ProductLevel = (typeof PRODUCT_LEVELS)[number];

/** `depth` is the number of products below the root of all products. */
export const productLevelOf = (depth: number): ProductLevel | null => PRODUCT_LEVELS[depth] ?? null;

const isSame = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase();

export interface FoundScriptType {
  /** Empty for an unknown Commerce type, which has no group. */
  group: string;
  type: string;
  isKnown: boolean;
}

export function commerceTypeOf(type: string): FoundScriptType {
  const known = SCRIPT_TYPES.find((t) => t.area === "Commerce" && isSame(t.type, type));
  return known === undefined ? { group: "", type, isKnown: false } : { group: known.group, type: known.type, isKnown: true };
}

/** CPQ names a configuration rule "Pricing Rule (its own name)": the text before the bracket is the Rule group. */
export function configurationTypeOf(type: string, ruleName: string): FoundScriptType {
  const prefix = /^([^(]+)\(/.exec(ruleName)?.[1] ?? "";
  const ofGroup = SCRIPT_TYPES.filter((t) => t.area === "Configuration" && isSame(t.group, prefix));
  const group = ofGroup[0]?.group ?? OTHER_RULES;
  const known = ofGroup.find((t) => isSame(t.type, type));
  return { group, type: known?.type ?? type, isKnown: known !== undefined };
}

/** What `freeNames` in `all-code.ts` adds when two files would have the same name. */
const COPY_MARK = String.raw` \((?:duplicate(?: \d+)?|\d+)\)`;

const DUPLICATE_MARK = / \(duplicate(?: (\d+))?\)$/;

/**
 * A name without the mark of a script whose location CPQ sent before, and which script of that location it is, from 1.
 * `Name (2)` stays: that is another location with the same name on disk.
 */
export function copyOf(name: string): { name: string; number: number } {
  const mark = DUPLICATE_MARK.exec(name);
  return mark === null ? { name, number: 1 } : { name: name.slice(0, mark.index), number: Number(mark[1] ?? 1) + 1 };
}

/** The place of a type in its group; one that is not in the list comes last. */
export function typeOrder(area: string, group: string, type: string): number {
  const at = SCRIPT_TYPES.findIndex((t) => t.area === area && t.group === group && t.type === type);
  return at === -1 ? SCRIPT_TYPES.length : at;
}

/**
 * The rule's own name: "Set Voltage" for "Recommendation Rule (Set Voltage)", because the folder already says the group. A name
 * that does not start with `group` stays as it is. Only for what the user sees: files and CPQ paths keep the whole name.
 */
export function ruleNameOf(name: string, group: string): string {
  const [, prefix, rest] = /^([^(]+)\((.*)$/s.exec(name) ?? [];
  if (prefix === undefined || !isSame(prefix, group)) return name;
  const closed = new RegExp(`^(.*?)\\)(${COPY_MARK})?$`, "s").exec(rest);
  // The name on disk is cut at 80 characters, and then the last bracket can be gone.
  const count = (char: string): number => (closed?.[1] ?? "").split(char).length;
  const isCut = closed === null || count("(") > count(")") || (closed[2] === undefined && new RegExp(`${COPY_MARK}$`).test(`${closed[1]})`));
  const own = isCut ? rest : `${closed[1]}${closed[2] ?? ""}`;
  return own.trim() === "" ? name : own;
}

export type ExpectedReturn = "boolean" | "constraints";

/** What a script of this type must return; null where that is not confirmed (see the topics 37 and 38) or the type is unknown. */
export function expectedReturnOf({ type, isKnown }: FoundScriptType): ExpectedReturn | null {
  if (!isKnown) return null;
  if (type.endsWith(" Condition")) return "boolean";
  return type === "Constraint Rule Action" || type === "Validation Rule Action" ? "constraints" : null;
}

const STARTS: Readonly<Record<ExpectedReturn, string>> = {
  boolean: "return false;\n",
  constraints: 'result = dict("dict<string>");\nreturn result;\n',
};

/** The first lines of a new script; empty where the return value is not confirmed. */
export function startOf(type: FoundScriptType): string {
  const expected = expectedReturnOf(type);
  return expected === null ? "" : STARTS[expected];
}

/** In the Open Workspace: the types the user chose, by script. A script without an entry has the type of its CPQ path. */
export const UNKNOWN_TYPE_NOTE = "The extension does not know this Script type yet, so it checks only the syntax.";

export const isSyntaxOnly = (type: FoundScriptType | null): boolean => type?.isKnown === false;

export const CHOSEN_TYPES_FILE = "script-types.json";
export type ChosenTypes = ReadonlyMap<string, FoundScriptType>;

export const typeKey = (segments: readonly string[]): string => segments.join("/").toLowerCase();
export const typeLabel = ({ group, type }: Pick<FoundScriptType, "group" | "type">): string => (group === "" ? type : `${group} > ${type}`);
export const isSameType = (a: FoundScriptType, b: FoundScriptType): boolean => isSame(a.group, b.group) && isSame(a.type, b.type);

/** Empty for a file that cannot be read: every script then has the type of its path. */
export function parseChosenTypes(text: string): Map<string, FoundScriptType> {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    raw = null;
  }
  const chosen = new Map<string, FoundScriptType>();
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return chosen;
  for (const [key, value] of Object.entries(raw)) {
    const { group, type } = (value ?? {}) as Record<string, unknown>;
    if (typeof group !== "string" || typeof type !== "string" || type === "") continue;
    chosen.set(key.toLowerCase(), { group, type, isKnown: SCRIPT_TYPES.some((t) => isSame(t.group, group) && isSame(t.type, type)) });
  }
  return chosen;
}

export function serializeChosenTypes(chosen: ChosenTypes): string {
  return `${JSON.stringify(Object.fromEntries([...chosen].sort(([a], [b]) => a.localeCompare(b)).map(([key, { group, type }]) => [key, { group, type }])), null, 2)}\n`;
}
