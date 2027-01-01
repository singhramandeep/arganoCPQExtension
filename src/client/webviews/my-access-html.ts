// My Access: what this person may do, the messages of the administrator, and what the access service knows about them.

import { eventWords, editorName, type ActionTitles } from "../../shared/activity-words.ts";
import { HELP } from "../../shared/guides.ts";
import type { PermissionRow, PlaceRow } from "../../shared/my-access.ts";
import type { AccessMessage, MyActivityResponse } from "../../shared/service-contract.ts";
import { bullets, escapeHtml, facts, lead, note, page, part, table } from "./html.ts";

const MAX_EVENTS = 100;

export interface MyAccessHtmlInput {
  person: { name: string; email: string };
  machineName: string;
  contact: string;
  isDifferentKey: boolean;
  places: readonly PlaceRow[];
  permissions: readonly PermissionRow[];
  limits: readonly (readonly [period: string, text: string])[];
  messages: readonly AccessMessage[];
  /** "loading", "failed" when the service gave no answer. */
  activity: MyActivityResponse | "loading" | "failed";
  titles: ActionTitles;
  nonce: string;
  cspSource: string;
}

const SCRIPT = `
const vscode = acquireVsCodeApi();
const form = document.getElementById('person');
const shown = document.getElementById('shown');
const change = document.getElementById('change');
const edit = (on) => {
  form.hidden = !on;
  shown.hidden = on;
  change.hidden = on;
  vscode.postMessage({ type: on ? 'edit' : 'cancel' });
};
change.addEventListener('click', () => { edit(true); document.getElementById('name').focus(); });
document.getElementById('cancel').addEventListener('click', () => edit(false));
form.addEventListener('submit', (e) => {
  e.preventDefault();
  vscode.postMessage({ type: 'savePerson', name: document.getElementById('name').value, email: document.getElementById('email').value });
});
document.getElementById('refresh').addEventListener('click', (e) => {
  e.target.disabled = true;
  e.target.textContent = 'Refreshing…';
  vscode.postMessage({ type: 'refresh' });
});
`;

const cells = (...html: string[]): string => `<tr>${html.map((cell) => `<td>${cell}</td>`).join("")}</tr>`;
const time = (iso: string): string => escapeHtml(new Date(iso).toLocaleString());
const number = (count: number): string => count.toLocaleString("en-US");

function messagesPart(messages: readonly AccessMessage[]): string {
  if (messages.length === 0) return "";
  const one = ({ kind, title, text, link, endsAt }: AccessMessage): string => {
    const open = link === null ? "" : ` <a href="${escapeHtml(link)}">${escapeHtml(link)}</a>`;
    const end = endsAt === null ? "" : ` <span class="soft">Until ${time(endsAt)}</span>`;
    return note(`<strong>${escapeHtml(title)}</strong><p>${escapeHtml(text).replaceAll("\n", "<br>")}${open}${end}</p>`, kind === "important" ? "warning" : "");
  };
  return part("Messages from your administrator", messages.map(one).join(""));
}

function personPart({ person, machineName }: MyAccessHtmlInput): string {
  const fields = facts([["Name", escapeHtml(person.name) || "Not entered"], ["Work email", escapeHtml(person.email) || "Not entered"], ["This computer", escapeHtml(machineName)]]);
  const form = `<form id="person" hidden><div class="fields">
<label class="field">Name<input id="name" maxlength="200" required value="${escapeHtml(person.name)}"></label>
<label class="field">Work email<input id="email" type="email" maxlength="254" required value="${escapeHtml(person.email)}"></label>
</div><div class="bar"><button type="submit" class="primary">Save name and email</button><button type="button" id="cancel">Cancel</button></div></form>`;
  return part("You", `<div id="shown">${fields}</div>${form}`, `<button type="button" id="change">Change</button>`);
}

function activityPart(activity: MyAccessHtmlInput["activity"], titles: ActionTitles): string {
  if (activity === "loading") return part("Your activity", `<p class="soft">Loading…</p>`);
  if (activity === "failed") return part("Your activity", note("<strong>Your activity could not be loaded.</strong> The access service gave no answer. Check your network connection, then select Refresh."));
  if (activity.blocked) return part("Your activity", note("<strong>Your activity is not shown yet.</strong> This computer name was used before with another installation. Ask your administrator to confirm this one."));
  const days = activity.days.map((day) => cells(escapeHtml(day.day), ...[day.activeMinutes, day.actions, day.failed + day.refused, day.typedLines, day.aiLines, day.largeInsertLines, day.deletedLines, day.created, day.edited, day.deleted, day.generations].map(number)));
  const events = activity.events.slice(0, MAX_EVENTS).flatMap((event) => {
    const words = eventWords(event, titles);
    return words === null ? [] : [cells(time(event.at), ...[words.what, words.result, words.script, words.where].map(escapeHtml))];
  });
  const computers = activity.computers.map((computer) => cells(escapeHtml(computer.machineName), escapeHtml(editorName(computer.editor)), escapeHtml(computer.extensionVersion), time(computer.firstSeenAt), time(computer.lastSeenAt)));
  const daily = days.length === 0
    ? `<p class="soft">Nothing is recorded yet.</p>`
    : `<p>Days are in India time (IST). Lines are estimates: a large insert is text that was pasted or came from an assistant that did not say so.</p>${table(["Day", "Active minutes", "Actions", "Failed or refused", "Typed lines", "AI lines", "Large inserts", "Deleted lines", "Created", "Edited", "Deleted", "Generations"], days)}`;
  const details = events.length === 0 ? "" : `<details><summary>The last ${events.length === 1 ? "entry" : `${events.length} entries`}</summary>${table(["Time", "What", "Result", "Script", "Environment"], events)}</details>`;
  return `${part("Your computers", table(["Computer", "Editor", "Version", "First used", "Last used"], computers))}${part("Your activity of the last 30 days", `${daily}${details}`)}`;
}

export function myAccessHtml(input: MyAccessHtmlInput): string {
  const { contact, isDifferentKey, places, permissions, limits, messages, activity, titles, nonce, cspSource } = input;
  const environments = places.length === 0
    ? `<p class="soft">No environment is set up on this computer.</p>`
    : table(["Environment", "Access", "Why"], places.map(({ label, level, reasons }) => cells(escapeHtml(label), escapeHtml(level), reasons.length === 0 ? "" : bullets(reasons))));
  const features = table(["Feature", "Allowed", "Why not"], permissions.map(({ name, refusal }) => cells(escapeHtml(name), refusal === null ? "Yes" : "<strong>No</strong>", escapeHtml(refusal?.text ?? ""))));
  const body = `${lead(`<p>What you can do with this extension, and what it records about your work. ${escapeHtml(contact)}</p>`, `<button type="button" class="primary" id="refresh">Refresh</button>`)}
${isDifferentKey ? note("<strong>Your administrator has to confirm this installation.</strong> The name of this computer was used before with another one. Your access stays as it is until then.", "warning") : ""}
${messagesPart(messages)}
${part("Your access to environments", environments)}
${part("Features", features)}
${limits.length === 0 ? "" : part("AI use", `<p>A generation is one answer of an AI button, or one request to an assistant that changes BML files.</p>${facts(limits.map(([period, text]) => [period, escapeHtml(text)] as const))}`)}
${personPart(input)}
${activityPart(activity, titles)}`;
  return page({ help: HELP.myAccess, band: { title: "My Access", note: "Your access, your messages and your recorded activity" }, body, script: SCRIPT, nonce, cspSource });
}
