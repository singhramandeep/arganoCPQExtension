// How a recorded activity is written for people, on My Access and in the console.

import type { ActivityEvent, EditorId, ReasonCode } from "./service-contract.ts";

/** The titles of the commands, by what comes after "argano.bml.". */
export type ActionTitles = Readonly<Record<string, string>>;

const REASONS: Readonly<Record<ReasonCode, string>> = {
  environmentReadOnly: "the environment is Read-only",
  minimumVersion: "the version is too old",
  switchedOff: "switched off by the administrator",
  noAccess: "no access to the environment",
  readOnly: "read-only access to the environment",
  permission: "not allowed for this person",
  generationLimit: "AI limit reached",
  offlineProduction: "no contact for 24 hours",
  notAllowedByExtension: "never allowed there",
  conflict: "changed on CPQ too",
  validationFailed: "validation found errors",
  signInFailed: "CPQ sign-in failed",
  cpqRefused: "CPQ refused it",
  timeout: "no answer in time",
  noConnection: "no connection",
  notFound: "not found",
  other: "another problem",
};

export const reasonWords = (reason: ReasonCode): string => REASONS[reason];

const EDITOR_NAMES: Readonly<Record<EditorId, string>> = { vscode: "VS Code", cursor: "Cursor", antigravity: "Antigravity", other: "Other editor" };
export const editorName = (editor: EditorId): string => EDITOR_NAMES[editor];

const RESULTS = { done: "Done", failed: "Failed", cancelled: "Cancelled", refused: "Refused" } as const;

const spaced = (word: string): string => word.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replaceAll("_", " ").toLowerCase().replace(/\bbml\b/, "BML");
const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/** "saveToServer" is "Save to CPQ" when the titles know it, and "bmlSearch.createDocument" is "BML search: create document". */
export function actionName(action: string, titles: ActionTitles): string {
  const id = action.replace(/^argano\.bml\./, "");
  return titles[id] ?? capital(id.replace(/^argano_/, "").split(".").map(spaced).join(": "));
}

export interface EventWords {
  what: string;
  result: string;
  script: string;
  where: string;
}

const counted = (count: number, word: string): string => `${count.toLocaleString("en-US")} ${word}${count === 1 ? "" : "s"}`;

function linesText(event: Extract<ActivityEvent, { type: "lines" }>): string {
  const kinds = [["typed", event.typedAdded, event.typedDeleted], ["AI", event.aiAdded, event.aiDeleted], ["large insert", event.largeInsertAdded, event.largeInsertDeleted], ["downloaded", event.downloadedAdded, event.downloadedDeleted]] as const;
  return kinds.filter(([, added, deleted]) => added + deleted > 0).map(([name, added, deleted]) => `${name} +${added.toLocaleString("en-US")} −${deleted.toLocaleString("en-US")}`).join(", ");
}

/** Null for the active minutes, which are only shown as a sum. */
export function eventWords(event: ActivityEvent, titles: ActionTitles): EventWords | null {
  if (event.type === "active") return null;
  if (event.type === "ai") {
    const model = event.model === null ? "" : `, ${event.model}`;
    return { what: `AI: ${actionName(event.tool, titles)}${model}`, result: counted(event.generations, "generation"), script: "", where: "" };
  }
  const where = [event.customer, event.environment].filter((part) => part !== null).join(" / ") || (event.host ?? "");
  const script = [event.scriptName, event.scriptType].filter((part) => part !== null).join(", ");
  if (event.type === "lines") {
    const what = event.created ? "Script created" : event.deleted ? "Script deleted" : "Script changed";
    return { what, result: linesText(event), script, where };
  }
  return { what: actionName(event.action, titles), result: `${RESULTS[event.result]}${event.reason === null ? "" : `: ${reasonWords(event.reason)}`}`, script, where };
}
