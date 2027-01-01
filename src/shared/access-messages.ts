// Which messages of the administrator are open, and how a notification says them. A message is plain text.

import type { AccessMessage } from "./service-contract.ts";

/** A notification has room for a few lines; the whole text is on My Access. */
const MAX_NOTIFICATION = 300;

/** Messages that did not end yet, also the ones that were seen. */
export const currentMessages = (messages: readonly AccessMessage[], now: number): AccessMessage[] =>
  messages.filter(({ endsAt }) => endsAt === null || Date.parse(endsAt) > now);

/** What the person did not see yet, on this computer or on another one. */
export const openMessages = (messages: readonly AccessMessage[], seenHere: ReadonlySet<string>, now: number): AccessMessage[] =>
  currentMessages(messages, now).filter(({ id, seen }) => !seen && !seenHere.has(id));

/** VS Code makes links of `[text](address)` in a notification, also of commands. A message is never more than text. */
export function notificationText({ title, text }: Pick<AccessMessage, "title" | "text">): string {
  const whole = `${title}: ${text.replace(/\s+/g, " ").trim()}`;
  const shown = whole.length > MAX_NOTIFICATION ? `${whole.slice(0, MAX_NOTIFICATION - 1).trimEnd()}…` : whole;
  return shown.replaceAll("](", "] (");
}
