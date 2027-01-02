// How a change of a CPQ user ended, for the page that asked for it. The text can quote CPQ and so name a person: show it on the
// page, never in a notification that stays.

import type { ChangeOutcome } from "../../shared/user-change-result.ts";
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

export const noticeHtml = (notice: UserNotice | null): string => (notice === null ? "" : note(`<strong>${escapeHtml(notice.title)}</strong> ${escapeHtml(notice.text)}`, notice.kind));
