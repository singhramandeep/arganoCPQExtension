// The details of a script in All Code, the Open Workspace or a BML Search, for the panel on the right.

import type { ScriptOrigin } from "../../shared/all-code.ts";
import { setupStepTitle } from "../../shared/environment-setup.ts";
import type { ScriptCategory } from "../../shared/all-code-tree.ts";
import type { ScriptMeta } from "../../shared/meta.ts";
import type { CopyState } from "../../shared/open-workspace.ts";
import { isSyntaxOnly, UNKNOWN_TYPE_NOTE } from "../../shared/script-types.ts";
import { counted } from "../../shared/counted.ts";
import type { DiffCounts } from "../../shared/line-diff.ts";
import { changeText } from "../../shared/script-history.ts";
import { bullets, escapeHtml, facts, note, part } from "./html.ts";

export const DETAILS_ACTIONS = ["copy", "edit", "openCopy", "openLibrary", "copyRest", "showChanges", "reset", "review", "document", "describe", "changeType"] as const;
export type DetailsAction = (typeof DETAILS_ACTIONS)[number];

export interface ScriptDetails {
  name: string;
  category: ScriptCategory;
  origin: ScriptOrigin;
  /** `readOnly`: from CPQ. `copy`: in the Open Workspace; `state` is null when its CPQ version is not known. */
  status: { kind: "readOnly"; next: "edit" | "openCopy" | "openLibrary" } | { kind: "copy"; state: CopyState | null; isInCpq: boolean };
  /** The other scripts of the rule without a copy in the Open Workspace, when this one has a copy. */
  restOfRule: number;
  /** The type in its CPQ path, when the user chose another one. */
  cpqType: string | null;
}

const NEXT_LABEL: Record<"edit" | "openCopy" | "openLibrary", string> = {
  edit: "Edit in Open Workspace",
  openCopy: "Open in Open Workspace",
  openLibrary: "Open Downloaded Library",
};

const AGAIN = `Run ${setupStepTitle("getAllCode")} again`;
const NO_DATE = `${AGAIN} to see the dates`;
const LIST_TITLES = [
  ["mainDocAttributes", "Header attributes"],
  ["subDocAttributes", "Line attributes"],
  ["libraryFunctions", "Libraries"],
  ["systemAttributes", "System attributes"],
  ["attributes", "System attributes"],
  ["namesFromCpq", "Names from CPQ"],
] as const;

const button = (action: DetailsAction, label: string): string => `<button type="button" data-details="${action}">${label}</button>`;

function statusHtml(status: ScriptDetails["status"]): string {
  if (status.kind === "readOnly") return note("<p>&#128274; <strong>Read-only copy from CPQ.</strong> You can read and copy it, but not change it here.</p>");
  if (!status.isInCpq) return note("<p><strong>Not in CPQ.</strong> You wrote this script here. To use it, copy the BML and paste it into CPQ.</p>");
  if (status.state === null) return note("<p>The CPQ version of this copy is not known, so its changes cannot be shown.</p>", "warning");
  const edited = status.state.edited ? "You changed this copy. To use it, copy the BML and paste it into CPQ." : "This copy is the same as its CPQ version.";
  const inCpq = status.state.changedInCpq ? "<p><strong>Changed in CPQ since you copied it.</strong> Show Changes compares your copy with the new version.</p>" : "";
  return note(`<p>${edited}</p>${inCpq}`, status.state.changedInCpq ? "warning" : "");
}

function buttonsHtml({ status, restOfRule }: Pick<ScriptDetails, "status" | "restOfRule">): string {
  const own =
    status.kind === "readOnly"
      ? button(status.next, NEXT_LABEL[status.next])
      : `${status.state === null ? "" : button("showChanges", "Show Changes") + button("reset", "Reset to CPQ Version")}${button("describe", "Write Description with AI")}`;
  return `<p class="bar">${button("copy", "Copy BML")}${own}${restOfRule === 0 ? "" : button("copyRest", `Copy Rest of Rule (${restOfRule})`)}${button("review", "Review Code")}${button("document", "Developer Document")}</p>`;
}

function scriptTypeHtml({ kind, scriptType }: ScriptCategory): string {
  const name = escapeHtml(kind === "" ? "No type" : kind);
  return isSyntaxOnly(scriptType) ? `&#9888; ${name}<br><span class="soft">${UNKNOWN_TYPE_NOTE}</span>` : name;
}

function typeActionsHtml({ scriptType }: ScriptCategory, cpqType: string | null, status: ScriptDetails["status"]): string {
  const inCpq = cpqType === null ? "" : `<br><span class="soft">In CPQ: ${escapeHtml(cpqType)}</span>`;
  return `${inCpq}${status.kind === "copy" && scriptType !== null ? ` ${button("changeType", "Change Type")}` : ""}`;
}

function originRows({ origin, status }: Pick<ScriptDetails, "origin" | "status">): [string, string][] {
  const isNew = status.kind === "copy" && !status.isInCpq;
  const missing = (text: string): string => `<span class="soft">${isNew ? "Not in CPQ" : text}</span>`;
  const date = (value: string): string => (value === "" ? missing(NO_DATE) : escapeHtml(value));
  return [["CPQ path", origin.location === "" ? missing(`${AGAIN} to see the path`) : escapeHtml(origin.location)], ["Date added", date(origin.added)], ["Date modified", date(origin.modified)]];
}

/** For the CPQ tab: where the script is in CPQ, and the only way to bring it there. */
export const cpqPlaceHtml = (details: Pick<ScriptDetails, "origin" | "status">): string => `${facts(originRows(details))}<p class="bar">${button("copy", "Copy BML")}</p>`;

export interface WorkspaceVersions {
  /** The version of CPQ; null for a script that CPQ does not have. */
  cpq: { modified: string; lines: number } | null;
  /** Only for a copy: the user's file, with what it adds and removes. */
  own: { lines: number; change: DiffCounts | null; changedInCpq: boolean } | null;
}

/** The Versions tab of a script that has no stored history. */
export function workspaceVersionsHtml({ cpq, own }: WorkspaceVersions): string {
  const row = (title: string, about: string, actions = ""): string => `<li><span class="when"><strong>${title}</strong></span><span>${about}</span>${actions}</li>`;
  const lines = (count: number): string => `<span class="soft">${counted(count, "line")}</span>`;
  const mine = own === null ? "" : row("Now", `Your copy<br>${lines(own.lines)}${own.change === null ? "" : `<span class="soft"> · ${changeText(own.change)}</span>`}`);
  const actions = own === null ? "" : `<span class="bar">${button("showChanges", "Show Changes")}${button("reset", "Reset to CPQ Version")}</span>`;
  const theirs = cpq === null ? "" : row(cpq.modified === "" ? "Date not known" : escapeHtml(cpq.modified), `Version of CPQ<br>${lines(cpq.lines)}`, actions);
  const newer = own?.changedInCpq === true ? note("<p><strong>Changed in CPQ since you copied it.</strong> This is the new version.</p>", "warning") : "";
  const about = own === null ? "This is the version of the last Get All Code. No earlier versions are stored for scripts of All Code." : cpq === null ? "CPQ does not have this script, or its version is not known." : "No other versions are stored for a copy. The numbers show what you added and removed.";
  return part("Versions", `${newer}<p class="soft">${about}</p><ul class="rows versions">${mine}${theirs}</ul>`);
}

/** The part above the metadata; the form of a copy shows it too. */
export function detailsHtml({ category, origin, status, cpqType, restOfRule }: ScriptDetails): string {
  const placeLabel = category.category === "Commerce" ? "Process" : "Product";
  const rows: [string, string][] = [["Category", category.category]];
  if (category.place !== "") rows.push([placeLabel, escapeHtml(category.place)]);
  if (category.level !== null) rows.push(["Level", category.level]);
  rows.push(["Script type", `${scriptTypeHtml(category)}${typeActionsHtml(category, cpqType, status)}`], ...originRows({ origin, status }));
  return `${statusHtml(status)}${buttonsHtml({ status, restOfRule })}${facts(rows)}`;
}

/** What the lists of a commerce script need before they can be right. */
export function attributesHint(category: ScriptCategory, process: string | null, attributesKnown: boolean): string {
  if (category.category !== "Commerce" || attributesKnown) return "";
  if (process === null) return note(`<p>The variable name of this commerce process is not known. ${AGAIN} in <b>BML: Manage Customer Environments</b>.</p>`, "warning");
  return note("<p>The attributes of this commerce process are not fetched, so these lists can be incomplete. Run <b>Fetch Commerce Attributes</b> in <b>BML: Manage Customer Environments</b>.</p>", "warning");
}

function metadataHtml(meta: ScriptMeta): string {
  return LIST_TITLES.flatMap(([list, title]) => {
    const names = meta[list];
    if (names === undefined) return [];
    return [part(title, names.length === 0 ? '<p class="soft">None</p>' : bullets(names))];
  }).join("\n");
}

export interface DetailsTabInput {
  details: ScriptDetails;
  /** Only for Commerce and Util. */
  metadata: { meta: ScriptMeta; hint: string } | null;
  /** The lists of a configuration script, as HTML. */
  configLists?: string;
  description: string;
}

/** The Details tab of a script without a metadata form. */
export function detailsTabHtml({ details, metadata, configLists = "", description }: DetailsTabInput): string {
  const about = description === "" ? "" : part("Description", `<p>${escapeHtml(description)}</p>`);
  const lists = metadata === null ? "" : `${metadata.hint}${metadataHtml(metadata.meta)}`;
  const { status } = details;
  const canEdit = status.kind === "readOnly" && `${lists}${configLists}` !== "";
  const edit = canEdit ? part("Add names", `<p class="soft">This script is read-only. Names are added in your own copy or in the downloaded library.</p>${button(status.next, NEXT_LABEL[status.next])}`) : "";
  return `${detailsHtml(details)}${about}${lists}${configLists}${edit}`;
}
