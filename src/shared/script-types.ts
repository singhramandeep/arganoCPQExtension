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

export const SCRIPT_TYPES: readonly ScriptType[] = [
  // Oracle's new name for a Hiding Rule.
  ...commerce("Access Rule", "Access Rule Action", "Access Rule Condition"),
  ...commerce("Constraint Rule", "Constraint Rule Action", "Constraint Rule Condition"),
  ...commerce("Validation Rule", "Validation Rule Action", "Validation Rule Condition", "Validations"),
  ...commerce("Filter Rule", "Filter Rule Condition"),
  ...commerce("Transition Rule", "Transition Rule Condition"),
  ...commerce("Forwarding Rule", "Forwarded Group(s)"),
  ...commerce("Default Value", "Default Value of Attribute", "Default Values For Multiple Attributes"),
  ...commerce("Modify", "Modify Attribute Value", "Modify Multiple Attributes Before Formulas", "Modify Multiple Attributes After Formulas"),
  ...commerce("Auto Update", "Auto update values for multiple attributes before running formulas", "Auto update values for multiple attributes after running formulas"),
  ...commerce("Action", "Destination of Action"),
  ...commerce("Email", "Sender of Email", "Recipient(s) of Email", "Bcc Recipient(s) of Email", "Subject of Email", "Body of Email", "Sender of Notification Email", "Recipient(s) of Notification Email"),
  ...commerce("Integration", "Integration"),
  ...configuration("Constraint Rule", "Configuration Rule Action", "Configuration Rule Condition", "Configuration Rule Action Comment"),
  ...configuration("Recommendation Rule", "Configuration Rule Action", "Configuration Rule Condition"),
  ...configuration("Pricing Rule", "Configuration Price Amount", "Configuration Price Include", "Configuration Rule Condition", "Configuration Rule Comment - Price Comment"),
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
