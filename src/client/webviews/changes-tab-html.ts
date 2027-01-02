// The Changes tab of the Users and Groups page: what a fetch found that the one before it did not have.

import { formatTimestamp } from "../../shared/script-status.ts";
import { isAccessOnly, OTHER_LOGIN_WARNING, totalsLine } from "../../shared/user-changes.ts";
import type { ChangedItem, UserChange, UserChanges } from "../../shared/user-changes.ts";
import type { UserDirectory } from "../../shared/user-directory.ts";
import { escapeHtml, note, table } from "./html.ts";
import { actButton, chosenChanges, exportButton, groupLink, soft, userLink } from "./users-pieces-html.ts";
import type { FetchedState } from "./users-pieces-html.ts";

/** How many rows are drawn at first and with each Show More. */
export const CHANGES_STEP = 200;

/** A link only to something that the last fetch has. */
function itemHtml(item: ChangedItem | null, known: ReadonlyMap<string, unknown>, linkOf: (item: ChangedItem) => string): string {
  if (item === null) return "";
  const id = item.id === item.name ? "" : ` ${soft(item.id)}`;
  if (item.isRemoved) return `${escapeHtml(item.name)}${id} ${soft("(removed)")}`;
  return `${known.has(item.key) ? linkOf(item) : escapeHtml(item.name)}${id}`;
}

function rowHtml({ userByKey, groupByKey }: UserDirectory, { what, user, group, before, after }: UserChange): string {
  const cells = [escapeHtml(what), itemHtml(user, userByKey, userLink), itemHtml(group, groupByKey, groupLink), escapeHtml(before ?? ""), escapeHtml(after ?? "")];
  return `<tr>${cells.map((cell) => `<td>${cell}</td>`).join("")}</tr>`;
}

function summaryHtml({ directory, changesShown }: FetchedState, summary: UserChanges): string {
  const { changes, from, to, isOtherLogin } = summary;
  const warning = isOtherLogin ? note(`<strong>Another CPQ login.</strong> ${escapeHtml(OTHER_LOGIN_WARNING)}`, "warning") : "";
  const rest = changes.length - changesShown;
  const between = isAccessOnly(summary) ? `The access was read on ${formatTimestamp(from)} and again on ${formatTimestamp(to)}.` : `Between the fetch of ${formatTimestamp(from)} and the one of ${formatTimestamp(to)}.`;
  const more = rest > 0 ? `<p class="more">${actButton("moreChanges", `Show ${Math.min(rest, CHANGES_STEP)} More`)} ${soft(`${changesShown} of ${changes.length.toLocaleString("en-US")} are shown.`)}</p>` : "";
  return `${warning}<p><strong>${escapeHtml(totalsLine(summary))}</strong></p><p class="soft">${between}</p>${table(["Change", "User", "Group", "Before", "After"], changes.slice(0, changesShown).map((change) => rowHtml(directory, change)))}${more}`;
}

export function changesParts(state: FetchedState): Record<string, string> {
  const { changes } = state;
  const chosen = chosenChanges(state);
  if (chosen === undefined) return { "changes-list": "<p>No changes are stored. They are found when you fetch the users and groups again, and are kept for 90 days, for the last 10 fetches with changes.</p>" };
  const options = changes.map(({ date, summary }) => `<option value="${escapeHtml(date)}"${date === chosen.date ? " selected" : ""}>${escapeHtml(`${formatTimestamp(date)}: ${totalsLine(summary)}`)}</option>`).join("");
  return { "changes-list": `<div class="pick"><label>Fetch <select data-changes="date">${options}</select></label>${exportButton("changes")}</div>${summaryHtml(state, chosen.summary)}` };
}
