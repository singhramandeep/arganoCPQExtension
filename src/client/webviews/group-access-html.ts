// The access of groups on the Users and Groups page: the tree of one group, and how many groups have it, above the list.

import { counted } from "../../shared/counted.ts";
import type { AccessSegment } from "../../shared/cpq-users.ts";
import { accessCounts, segmentTitle } from "../../shared/group-access.ts";
import { formatTimestamp } from "../../shared/script-status.ts";
import { STATE_WORDS, totalsLine } from "../../shared/user-changes.ts";
import { NOT_KNOWN } from "../../shared/user-directory.ts";
import type { GroupRow } from "../../shared/user-directory.ts";
import { escapeHtml, note, part } from "./html.ts";
import { actButton, soft, tag } from "./users-pieces-html.ts";
import type { FetchedState } from "./users-pieces-html.ts";

const isGiven = ({ state }: AccessSegment): boolean => state === "on" || state === "partly";

function segmentLine(segment: AccessSegment): string {
  const { state, variableName } = segment;
  const words = state === null ? soft(NOT_KNOWN) : isGiven(segment) ? tag(STATE_WORDS[state]) : soft(STATE_WORDS[state]);
  return `${escapeHtml(segmentTitle(segment))} <code>${escapeHtml(variableName)}</code> ${words}`;
}

/** Only what is on or partly on is open at first; the page script keeps what the user opened or closed. */
function treeHtml(segments: readonly AccessSegment[], above: readonly string[]): string {
  const rows = segments.map((segment) => {
    if (segment.segments.length === 0) return `<li class="leaf">${segmentLine(segment)}</li>`;
    const path = [...above, segment.variableName];
    return `<li><details data-open="${escapeHtml(JSON.stringify(path))}"${isGiven(segment) ? " open" : ""}><summary>${segmentLine(segment)}</summary>${treeHtml(segment.segments, path)}</details></li>`;
  });
  return `<ul class="tree">${rows.join("")}</ul>`;
}

/** What the last read of this group found, when it was compared. */
function changedHtml({ changes }: FetchedState, readAt: string): string {
  const found = changes.find(({ date }) => date === readAt);
  return found === undefined ? "" : `<p>${escapeHtml(totalsLine(found.summary))} since it was read before. See the <strong>Changes</strong> tab.</p>`;
}

/** The access of the open group, in every state of reading it. */
export function accessPartHtml(state: FetchedState, { key, group }: GroupRow): string {
  const { access } = group;
  const { reading, failures, isRefused } = state.access;
  const isReading = reading.has(key);
  const failure = failures.get(key);
  if (group.company === null) return part("Access", `<p>CPQ did not send the company of this group, so its access cannot be read.</p>`);
  const status = isReading ? `<p role="status">Reading the access from CPQ...</p>` : failure !== undefined ? note(`<strong>Not read.</strong> ${escapeHtml(failure)}`, "error") : "";
  const why = isRefused ? "CPQ refused the login before, so it is not asked by itself." : "The access of this group was not read yet.";
  const missing = status === "" ? `<p>${why}</p>` : "";
  const tree = access === null ? missing : `<p class="soft">Read ${escapeHtml(formatTimestamp(access.readAt))}</p>${changedHtml(state, access.readAt)}${access.segments.length === 0 ? "<p>CPQ sent no access segments for this group.</p>" : treeHtml(access.segments, [key])}`;
  return part("Access", `${status}${tree}`, actButton("readAccess", access === null ? "Read Access" : "Refresh", { key }));
}

/** Below the filters, because the filter Access segment finds only groups whose access is loaded. */
export function loadAccessHtml({ directory, access }: FetchedState): string {
  const { all, loaded } = accessCounts(directory.data);
  const rest = all - loaded;
  const number = loaded.toLocaleString("en-US");
  const words = all === 0 ? "No group." : rest === 0 ? (all === 1 ? "Access is loaded for the group." : `Access is loaded for all ${number} groups.`) : `Access is not loaded for ${rest.toLocaleString("en-US")} of ${counted(all, "group")}, which the filter <strong>Access segment</strong> cannot find.`;
  const status = access.isLoadingAll ? " Loading the others. You can cancel it in the notification." : "";
  return `<div class="bar"><span role="status">${words}${status}</span>${actButton("loadAllAccess", "Load Access of All Groups")}</div>`;
}
