// Pure parser for Oracle CPQ commerce attribute metadata (/rest/v19/commerceProcesses/.../attributes).

export interface ParsedAttribute {
  label: string;
  description: string;
  userDefault: string | null;
  variableName: string;
  type: string | null;
  usageType: string | null;
  dateModified: string | null;
}

export interface ProcessAttributesFile {
  processVarName: string;
  transactionVarName: string;
  transactionLineVarName: string;
  transaction: ParsedAttribute[];
  transactionLine: ParsedAttribute[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function displayValueOf(value: unknown): string | null {
  if (typeof value === "string") return value;
  if (isRecord(value) && typeof value.displayValue === "string") return value.displayValue;
  return null;
}

function optionalString(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

/** Extracts the 7 curated fields from a raw CPQ attribute object. */
export function parseAttributeItem(raw: unknown): ParsedAttribute | null {
  if (!isRecord(raw) || typeof raw.variableName !== "string" || raw.variableName.trim() === "") return null;
  return {
    label: typeof raw.label === "string" ? raw.label : "",
    description: typeof raw.description === "string" ? raw.description : "",
    userDefault: optionalString(raw.userDefault),
    variableName: raw.variableName,
    type: displayValueOf(raw.type),
    usageType: displayValueOf(raw.usageType),
    dateModified: optionalString(raw.dateModified),
  };
}

export function buildProcessAttributes(
  processVarName: string,
  transactionVarName: string,
  transactionLineVarName: string,
  rawTransaction: readonly unknown[],
  rawTransactionLine: readonly unknown[],
): ProcessAttributesFile {
  return {
    processVarName,
    transactionVarName,
    transactionLineVarName,
    transaction: rawTransaction.map(parseAttributeItem).filter((a): a is ParsedAttribute => a !== null),
    transactionLine: rawTransactionLine.map(parseAttributeItem).filter((a): a is ParsedAttribute => a !== null),
  };
}
