// How a change of a CPQ user ended, for the page that asked for it. The text can quote CPQ and so name a person: show it on the
// page, never in a notification that stays.

import type { ChangeOutcome } from "../../shared/user-change-result.ts";
import type { Drift } from "../../shared/user-edit.ts";
import type { UserChangeResult } from "../change-user.ts";
import { escapeHtml, note } from "./html.ts";

export interface UserNotice {
  kind: "ok" | "warning" | "error";
  title: string;
  text: string;
}

const OUTCOMES: Readonly<Record<ChangeOutcome, Pick<UserNotice, "kind" | "title">>> = {
  done: { kind: "ok", title: "Changed on CPQ." },
  partly: { kind: "warning", title: "Not everything was changed." },
  failed: { kind: "error", title: "Nothing was changed." },
  uncertain: { kind: "warning", title: "It is not certain that CPQ did it." },
};

export const nothingSent = (text: string): UserNotice => ({ kind: "warning", title: "Nothing was sent.", text });

/** Null when the user has a message already. */
export function noticeOf(result: UserChangeResult): UserNotice | null {
  if (result.state === "stopped") return null;
  if (result.state === "notSent") return nothingSent(result.text);
  if (result.state === "sent") return { ...OUTCOMES[result.outcome], text: result.text };
  return { kind: "error", title: "Nothing was sent.", text: "This user was changed on CPQ after it was read here. Look at the values and decide again." };
}

/** The status on CPQ is not what the user saw here, so nothing was sent. */
export const statusDriftNotice = ({ now }: Pick<Drift, "now">): UserNotice => nothingSent(`On CPQ the status of this user is now: ${now}. Select Fetch Again to see what else changed.`);

/** As `noticeOf`, for a user who was inactivated or activated. The user can be gone from the list then, so the name is there. */
export function statusNoticeOf(result: UserChangeResult, name: string, isActivated: boolean): UserNotice | null {
  if (result.state === "drift") return statusDriftNotice(result.drift[0]);
  if (result.state === "sent" && result.outcome === "done" && result.now !== null) return { kind: "ok", title: `${name} is ${isActivated ? "active" : "inactive"} now.`, text: "" };
  return noticeOf(result);
}

/** True when CPQ has the new user, as far as is known: then it must not be created again. */
export const isUserCreated = (result: UserChangeResult): boolean => result.state === "sent" && result.outcome !== "failed" && (result.outcome !== "uncertain" || result.now !== null);

/** As `noticeOf`, for a user that was created. */
export function newUserNoticeOf(result: UserChangeResult): UserNotice | null {
  if (result.state !== "sent") return noticeOf(result);
  const { outcome, text, now } = result;
  if (outcome === "failed") return { kind: "error", title: "The user was not created.", text };
  if (outcome === "uncertain") return now === null ? { ...OUTCOMES.uncertain, text } : { kind: "warning", title: "No answer came, but CPQ has this user now.", text: "It was not sent again. Look at its details to see whether everything is there." };
  if (outcome === "partly") return { kind: "warning", title: "The user was created, but not everything is as you chose.", text };
  return now === null ? { kind: "warning", title: "Created on CPQ.", text: "The user could not be read again. Get the users and groups again to see it." } : { kind: "ok", title: "Created on CPQ.", text: "" };
}

export const noticeHtml = (notice: UserNotice | null): string => (notice === null ? "" : note(`<strong>${escapeHtml(notice.title)}</strong> ${escapeHtml(notice.text)}`, notice.kind));
