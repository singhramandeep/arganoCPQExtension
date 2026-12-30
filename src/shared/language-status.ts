// Text and command shown next to the BML language label.

import { withProdMark } from "./environment-tags.ts";

export const MANAGE_ENVIRONMENTS_COMMAND = "argano.bml.manageEnvironments";
export const MOVE_TO_LIBRARY_COMMAND = "argano.bml.moveToLibrary";

export type LanguageStatusInput =
  | { placement: "script"; customer: string; environment: string; prod: boolean; isLeftOut?: boolean }
  | { placement: "loose"; isLeftOut?: boolean };

/** Beside a script that is left out of the checks, in the Explorer and the language status. */
export const NOT_CHECKED = "not checked";

export interface LanguageStatus {
  text: string;
  command: string;
}

export function languageStatusFor(input: LanguageStatusInput): LanguageStatus {
  const checks = input.isLeftOut ? ` · ${NOT_CHECKED}` : "";
  if (input.placement === "loose") return { text: `Move to CPQ library${checks}`, command: MOVE_TO_LIBRARY_COMMAND };
  return { text: `${input.customer} / ${withProdMark(input.environment, input.prod)}${checks}`, command: MANAGE_ENVIRONMENTS_COMMAND };
}
