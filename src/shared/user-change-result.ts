// How a change of a CPQ user ended, and its words. A change can have several requests, one after the other.

/** "uncertain": no answer came, so CPQ may have done it. */
export type ChangeOutcome = "done" | "partly" | "failed" | "uncertain";

export interface ChangeReport {
  /** The parts that CPQ accepted, in words, such as "Job title" or "added to the group Sales". */
  done: string[];
  /** The part that did not succeed; the ones after it were not sent. */
  failed: { what: string; isUncertain: boolean; why: string } | null;
  notSent: string[];
  /** What CPQ accepted and does not have now. */
  notTaken: string[];
  /** The user as CPQ has it now: read, not there, or not readable. */
  now: "read" | "missing" | "unreadable";
}

export function outcomeOf({ done, failed, notSent, notTaken }: ChangeReport): ChangeOutcome {
  if (failed?.isUncertain === true) return "uncertain";
  if (failed === null && notSent.length === 0) return notTaken.length === 0 ? "done" : "partly";
  return done.length === 0 ? "failed" : "partly";
}

function nowWords({ failed, now }: ChangeReport): string[] {
  if (now === "unreadable") return ["The user could not be read again, so the data shown can be old."];
  if (failed?.isUncertain !== true) return [];
  return [now === "missing" ? "CPQ does not have this user now." : "The user was read again, so what is shown is what CPQ has now."];
}

/** CPQ often sends its reason without a full stop. */
const asSentence = (text: string): string => (/[.!?]$/.test(text) ? text : `${text}.`);

/** For the page. It names groups and fields, never the user. */
export function changeText(report: ChangeReport): string {
  const { done, failed, notSent, notTaken } = report;
  const list = (title: string, parts: readonly string[]): string[] => (parts.length === 0 ? [] : [`${title}: ${parts.join(", ")}.`]);
  const problem = failed === null ? [] : failed.isUncertain
    ? [`No answer came for: ${failed.what}. CPQ may have done it all the same. It was not sent again.`]
    : [`Not changed: ${failed.what}. ${asSentence(failed.why)}`];
  return [...list("Changed", done), ...problem, ...list("Not sent", notSent), ...list("CPQ accepted the change, but does not have it now", notTaken), ...nowWords(report)].join(" ");
}
