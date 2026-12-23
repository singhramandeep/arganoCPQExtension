// The commerce processes a CPQ site has, and turning the ones the user picks into the environment's process rows.

import { DEFAULT_COMMERCE_PROCESS } from "./environments.ts";
import type { CommerceProcessConfig } from "./environments.ts";

export interface CommerceProcessOption {
  variableName: string;
  name: string;
}

export interface ProcessDocuments {
  main?: string;
  sub?: string;
}

const COMMERCE_CATEGORY = "COMMERCE";
const VARIABLE_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

/** Valid entries, first one wins for a repeated name, A-Z. */
export function parseCommerceProcessOptions(items: readonly unknown[]): CommerceProcessOption[] {
  const byName = new Map<string, CommerceProcessOption>();
  for (const item of items) {
    if (!isRecord(item)) continue;
    const variableName = text(item.variableName);
    if (VARIABLE_NAME.test(variableName) && !byName.has(variableName)) byName.set(variableName, { variableName, name: text(item.name) });
  }
  return [...byName.values()].sort((a, b) => a.variableName.localeCompare(b.variableName));
}

/** The COMMERCE entries of `GET /migrationResources`. Null when the response is not a list of categories. */
export function commerceProcessesFromMigrationResources(body: unknown): CommerceProcessOption[] | null {
  if (!isRecord(body) || !Array.isArray(body.items)) return null;
  const commerce = body.items.filter((item) => isRecord(item) && text(item.category).toUpperCase() === COMMERCE_CATEGORY);
  return parseCommerceProcessOptions(commerce.flatMap((item) => (Array.isArray(item.children) ? item.children : [])));
}

/** The main and sub document names in `GET /commerceProcesses/{process}/documents`. Lookup code 0 is the main document, 1 a sub-document. */
export function parseProcessDocuments(body: unknown): ProcessDocuments {
  const documents: ProcessDocuments = {};
  if (!isRecord(body) || !Array.isArray(body.items)) return documents;
  for (const item of body.items) {
    if (!isRecord(item) || !isRecord(item.type)) continue;
    const name = text(item.variableName);
    if (!VARIABLE_NAME.test(name)) continue;
    const code = String(item.type.lookupCode ?? "");
    const label = text(item.type.displayValue).toLowerCase();
    if (code === "0" || label === "main document") documents.main ??= name;
    else if (code === "1" || label === "sub document") documents.sub ??= name;
  }
  return documents;
}

/** Exactly one row is the default: the first one marked, else the first row. */
function withOneDefault(rows: readonly CommerceProcessConfig[]): CommerceProcessConfig[] {
  const chosen = Math.max(0, rows.findIndex((row) => row.isDefault));
  return rows.map((row, index) => ({ ...row, isDefault: index === chosen }));
}

/** One row per selected process. Rows that exist keep what the user typed; new ones take CPQ's name and documents. */
export function applyProcessSelection(
  rows: readonly CommerceProcessConfig[],
  selected: readonly string[],
  options: readonly CommerceProcessOption[],
  documents: ReadonlyMap<string, ProcessDocuments>,
): CommerceProcessConfig[] {
  const kept = rows.filter((row) => selected.includes(row.processVarName));
  const added = [...new Set(selected)]
    .filter((name) => !kept.some((row) => row.processVarName === name))
    .map((processVarName): CommerceProcessConfig => ({
      processVarName,
      transactionVarName: documents.get(processVarName)?.main ?? DEFAULT_COMMERCE_PROCESS.transactionVarName,
      transactionLineVarName: documents.get(processVarName)?.sub ?? DEFAULT_COMMERCE_PROCESS.transactionLineVarName,
      label: options.find((option) => option.variableName === processVarName)?.name || processVarName,
    }));
  return withOneDefault([...kept, ...added]);
}

/** Checks the rows posted by the page (untrusted input) before they are saved. */
export function validateProcessRows(raw: unknown): { processes: CommerceProcessConfig[] } | { error: string } {
  if (!Array.isArray(raw) || raw.length === 0) return { error: "Select at least one commerce process." };
  const processes: CommerceProcessConfig[] = [];
  for (const item of raw) {
    const row = isRecord(item) ? item : {};
    const processVarName = text(row.processVarName);
    const transactionVarName = text(row.transactionVarName);
    const transactionLineVarName = text(row.transactionLineVarName);
    if (!VARIABLE_NAME.test(processVarName)) return { error: `'${processVarName}' is not a valid commerce process variable name.` };
    if (!VARIABLE_NAME.test(transactionVarName)) return { error: `Enter a valid main document variable name for ${processVarName}.` };
    if (!VARIABLE_NAME.test(transactionLineVarName)) return { error: `Enter a valid sub-document variable name for ${processVarName}.` };
    if (processes.some((p) => p.processVarName.toLowerCase() === processVarName.toLowerCase())) return { error: `${processVarName} is listed twice.` };
    const label = text(row.label);
    processes.push({ processVarName, transactionVarName, transactionLineVarName, ...(label === "" ? {} : { label }), isDefault: row.isDefault === true });
  }
  return { processes: withOneDefault(processes) };
}
