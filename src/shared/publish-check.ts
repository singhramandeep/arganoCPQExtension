// The check before Save and Deploy: would sending this script replace something on CPQ that the user has not seen?
// This module alone decides that. Any doubt means a longer look or a question, never a silent "yes".

import type { LibraryText } from "./latest-library.ts";
import { isOnCpq } from "./update-decision.ts";

export interface BeforeSending {
  /** What CPQ has now; null when it does not have the script. */
  cpq: LibraryText | null;
  /** Exactly what will be sent. */
  upload: LibraryText;
  fetched: LibraryText | null;
  /** What was sent last without a clear answer of CPQ. */
  sent: LibraryText | null;
  /** The script status says that CPQ had this text at the last download. Counts only when no fetched version is stored. */
  isKnown: boolean;
  /** The script status says that CPQ had this script, in any version. */
  wasOnCpq: boolean;
}

export function mayReplace({ cpq, upload, fetched, sent, isKnown, wasOnCpq }: BeforeSending): boolean {
  // Never on CPQ: a new script. Gone: somebody deleted it.
  if (cpq === null) return fetched === null && !wasOnCpq;
  return (fetched === null && isKnown) || [upload, fetched, sent].some((version) => version !== null && isOnCpq(cpq, version));
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const textOf = (value: unknown): string => (typeof value === "string" ? value : "").replace(/\r\n?/g, "\n").trimEnd();
const typeOf = (value: unknown): string => textOf(isObject(value) ? value.displayValue : value).toLowerCase();
const parametersOf = (value: unknown): string => JSON.stringify((Array.isArray(value) ? value : []).map((item) => (isObject(item) ? [item.name, typeOf(item.dataType ?? item.type)] : item)));
const namesOf = (value: unknown): string => JSON.stringify((Array.isArray(value) ? value : []).map((item) => (isObject(item) ? (item.variableName ?? item.name) : item)).sort());

/** The code in CPQ's answer for one Util library, or null when the answer has none. */
export const codeOfUtil = (answer: unknown): string | null => (isObject(answer) && typeof answer.scriptText === "string" ? answer.scriptText : null);

/** What `isCertainlySameUtil` compares, and the name that was asked for. */
const COMPARED = new Set(["name", "variableName", "description", "returnType", "parameters", "libraryFunctions", "attributes"]);

/**
 * Whether CPQ's answer for one Util library is certainly this version. The answer is not a Meta file, and on a real site its
 * `libraryFunctions` differed for 7 of 20 unchanged libraries. So false means "read the full download", never "changed".
 */
export function isCertainlySameUtil(answer: unknown, { bml, meta }: LibraryText): boolean {
  const code = codeOfUtil(answer);
  if (code === null || meta === null || textOf(code) !== textOf(bml) || !isObject(answer)) return false;
  let saved: unknown;
  try {
    saved = JSON.parse(meta);
  } catch {
    return false;
  }
  return (
    isObject(saved) &&
    Object.keys(saved).every((field) => COMPARED.has(field)) &&
    textOf(answer.name) === textOf(saved.name) &&
    textOf(answer.description) === textOf(saved.description) &&
    typeOf(answer.returnType) === typeOf(saved.returnType) &&
    parametersOf(answer.parameters) === parametersOf(saved.parameters) &&
    namesOf(answer.libraryFunctions) === namesOf(saved.libraryFunctions) &&
    namesOf(answer.attributes) === namesOf(saved.attributes)
  );
}
