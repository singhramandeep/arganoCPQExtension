// Text and command shown next to the BML language label.

export const MANAGE_ENVIRONMENTS_COMMAND = "argano.bml.manageEnvironments";
export const MOVE_TO_LIBRARY_COMMAND = "argano.bml.moveToLibrary";

export type LanguageStatusInput =
  | { placement: "script"; customer: string; environment: string; prod: boolean }
  | { placement: "loose" };

export interface LanguageStatus {
  text: string;
  command: string;
}

export function languageStatusFor(input: LanguageStatusInput): LanguageStatus {
  if (input.placement === "loose") return { text: "Move to CPQ library", command: MOVE_TO_LIBRARY_COMMAND };
  const prod = input.prod ? " (PROD)" : "";
  return { text: `${input.customer} / ${input.environment}${prod}`, command: MANAGE_ENVIRONMENTS_COMMAND };
}
