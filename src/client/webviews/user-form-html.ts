// The fields of a CPQ user, for the page that edits one and for a page about a new one. A field has `data-field` and an access
// permission `data-permission`; `readForm` in user-form.ts reads what the page sends of them. Every value of CPQ is escaped.

import { groupKey, permissionKey } from "../../shared/cpq-users.ts";
import type { AccessPermission, CodedValue, CpqGroup, GroupRef } from "../../shared/cpq-users.ts";
import { permissionTypeWords } from "../../shared/user-changes.ts";
import { codedWords, NOT_KNOWN } from "../../shared/user-directory.ts";
import { ADMIN_RIGHTS, CODED_FIELDS, fieldTitle, groupNote, hasKnownPermissions, isMember } from "../../shared/user-edit.ts";
import type { CodedField, UserField, UserValues } from "../../shared/user-edit.ts";
import { choiceKey, CHOICES_NOTE, groupMatches } from "../../shared/user-form.ts";
import type { UserChoices } from "../../shared/user-form.ts";
import { escapeHtml, note } from "./html.ts";
import { actButton, soft, tag } from "./users-pieces-html.ts";

const GROUPS_SHOWN = 20;
const PERSON_FIELDS = ["firstName", "lastName", "email", "jobTitle", "phone"] as const;

type TextField = (typeof PERSON_FIELDS)[number] | "externalSsoId";

interface Choice {
  key: string;
  label: string;
}

const fieldsHtml = (inputs: readonly string[]): string => `<div class="fields">${inputs.join("")}</div>`;
const labelled = (field: UserField, control: string): string => `<div class="field"><label for="field-${field}">${escapeHtml(fieldTitle(field))}</label>${control}</div>`;
/** A text that CPQ did not send says so, because an empty field would look like an empty value. */
const textInput = (field: TextField, values: UserValues, known: UserValues): string =>
  labelled(field, `<input type="text" id="field-${field}" data-field="${field}" value="${escapeHtml(values[field] ?? "")}"${known[field] === null ? ` placeholder="${NOT_KNOWN}"` : ""}>`);

function choiceInput(field: UserField, choices: readonly Choice[], chosen: string, more = ""): string {
  const options = choices.map(({ key, label }) => `<option value="${escapeHtml(key)}"${key === chosen ? " selected" : ""}>${escapeHtml(label)}</option>`);
  return labelled(field, `<select id="field-${field}" data-field="${field}"${more}>${options.join("")}</select>`);
}

/** The value is always in the list, also when no fetched user has it any more: otherwise the list would show another one. */
function codedInput(field: CodedField, choices: readonly CodedValue[], value: CodedValue | null, isKnown: boolean): string {
  const chosen = value === null ? "" : choiceKey(value);
  const all = value === null || choices.some((choice) => choiceKey(choice) === chosen) ? choices : [value, ...choices];
  const offered = all.map((choice) => ({ key: choiceKey(choice), label: codedWords(choice) }));
  return choiceInput(field, isKnown && value !== null ? offered : [{ key: "", label: NOT_KNOWN }, ...offered], chosen);
}

const YES_NO: readonly Choice[] = [{ key: "", label: NOT_KNOWN }, { key: "yes", label: "Yes" }, { key: "no", label: "No" }];
/** A tick, or a list when CPQ did not say whether it is on: an empty tick would say that it is off. */
function rightInput(field: UserField, value: boolean | null, isKnown: boolean, isOff = false): string {
  const more = isOff ? " disabled" : "";
  if (!isKnown) return choiceInput(field, YES_NO, value === null ? "" : value ? "yes" : "no", more);
  return `<label class="choice"><input type="checkbox" data-field="${field}"${value === true ? " checked" : ""}${more}> ${escapeHtml(fieldTitle(field))}</label>`;
}

// `known` has the values of CPQ: what is not known there says so, and a list keeps that choice after another one.
export const personFieldsHtml = (values: UserValues, known: UserValues): string => fieldsHtml(PERSON_FIELDS.map((field) => textInput(field, values, known)));

export const choiceFieldsHtml = (values: UserValues, choices: UserChoices, known: UserValues): string =>
  `${fieldsHtml(CODED_FIELDS.map((field) => codedInput(field, choices[field], values[field], known[field] !== null)))}<p class="soft">${escapeHtml(CHOICES_NOTE)}</p>`;

export const signInFieldsHtml = (values: UserValues, known: UserValues): string => fieldsHtml([rightInput("sso", values.sso, known.sso !== null), textInput("externalSsoId", values, known)]);

/** `keepsUserAdmin` says why the user admin right cannot be taken away, or is null. */
export function rightFieldsHtml(values: UserValues, known: UserValues, keepsUserAdmin: string | null): string {
  const isKept = keepsUserAdmin !== null && known.isUserAdmin !== false;
  const inputs = ADMIN_RIGHTS.map((right) => rightInput(right, values[right], known[right] !== null, isKept && right === "isUserAdmin"));
  const warning = note("<strong>Administrator rights give much power.</strong> Somebody who has them can change other users or the site.", "warning");
  return `${warning}${fieldsHtml(inputs)}${isKept ? `<p class="soft">${escapeHtml(keepsUserAdmin)}</p>` : ""}`;
}

/** `whenNotKnown` says what follows for this page. */
export function permissionFieldsHtml(permissions: readonly AccessPermission[], values: UserValues, whenNotKnown: string): string {
  if (!hasKnownPermissions(values.accessPermissions)) return `<p>${soft(whenNotKnown)}</p>`;
  if (permissions.length === 0) return `<p>${soft("CPQ sent no access permissions that can be changed here.")}</p>`;
  const given = new Set(values.accessPermissions?.filter(({ hasAccess }) => hasAccess === true).map(permissionKey));
  const tick = (permission: AccessPermission): string => {
    const key = permissionKey(permission);
    return `<label class="choice"><input type="checkbox" data-permission="${escapeHtml(key)}"${given.has(key) ? " checked" : ""}> ${escapeHtml(permission.name || permission.variableName)}</label>`;
  };
  return [...new Set(permissions.map(({ type }) => type ?? ""))].map((type, index) => {
    const title = permissionTypeWords(type);
    return `<p id="permissions-${index}">${escapeHtml(title.charAt(0).toUpperCase() + title.slice(1))}</p><div class="choices" role="group" aria-labelledby="permissions-${index}">${permissions.filter((one) => one.type === type).map(tick).join("")}</div>`;
  }).join("");
}

// ---- groups ----

const nameOf = ({ name, variableName }: GroupRef): string => name || variableName;
const groupButton = (act: "addGroup" | "removeGroup", label: string, group: GroupRef, more = ""): string =>
  actButton(act, label, { key: groupKey(group) }, `aria-label="${escapeHtml(`${label} ${nameOf(group)}`)}"${more}`);

/** What the lists of groups need to know besides the groups of the user. */
export interface GroupsShown {
  /** Of the last fetch. */
  groups: readonly CpqGroup[];
  /** From `companyLabels`. */
  companyOf: (company: string | null) => string;
  /** Why no group of this user can be changed, or null. */
  whyNot: string | null;
}

interface GroupLine {
  label?: string;
  about: string;
  company: string;
  button: string;
}

function groupRow(group: GroupRef, { label = "", about, company, button }: GroupLine): string {
  const words = [escapeHtml(nameOf(group)), soft(group.variableName), ...(company === "" ? [] : [soft(company)]), ...(label === "" ? [] : [tag(label)]), ...(about === "" ? [] : [soft(about)])];
  return `<li><span>${words.join(" ")}</span>${button}</li>`;
}

/** The groups that the user will be in, and those that are taken away, with a way back. */
export function groupListHtml({ groups: draft }: UserValues, before: UserValues, { groups, companyOf, whyNot }: GroupsShown): string {
  if (draft === null) return `<p>${soft(`${NOT_KNOWN}. CPQ did not send the groups of this user, so they cannot be changed. Get the users and groups again first.`)}</p>`;
  const old = before.groups ?? [];
  const row = (group: GroupRef, label: string, button: string): string => groupRow(group, { label, about: groupNote(group, groups)?.text ?? "", company: companyOf(group.company), button });
  // What is only on this page can always be taken back.
  const remove = (group: GroupRef): string => groupButton("removeGroup", "Remove", group, whyNot !== null && isMember(old, group) ? " disabled" : "");
  const rows = [
    ...draft.map((group) => row(group, isMember(old, group) ? "" : "Will be added", remove(group))),
    ...old.filter((group) => !isMember(draft, group)).map((group) => row(group, "Will be removed", groupButton("addGroup", "Keep", group))),
  ];
  return `${whyNot === null ? "" : `<p>${soft(whyNot)}</p>`}${rows.length === 0 ? "<p>No group.</p>" : `<ul class="rows">${rows.join("")}</ul>`}`;
}

/** It is in the frame of the page, so that typing in it is never disturbed. */
export const groupSearchHtml = (text: string): string =>
  `<div class="field"><label for="group-text">Add Group: search by name or variable name</label><input type="text" id="group-text" value="${escapeHtml(text)}"></div>`;

/** What the search for a group found. One that cannot be chosen says why. */
export function groupMatchesHtml(values: UserValues, { groups, companyOf, whyNot }: GroupsShown, text: string): string {
  if (values.groups === null || text.trim() === "") return "";
  const found = groupMatches(groups, values.groups, text);
  if (found.length === 0) return `<p role="status">No other group matches.</p>`;
  const rows = found.slice(0, GROUPS_SHOWN).map(({ ref, note: about }) => {
    const button = groupButton("addGroup", "Add Group", ref, whyNot !== null || about?.isRefused === true ? " disabled" : "");
    return groupRow(ref, { about: about?.text ?? "", company: companyOf(ref.company), button });
  });
  const more = found.length > GROUPS_SHOWN ? `<p class="soft">The first ${GROUPS_SHOWN} of ${found.length.toLocaleString("en-US")}. Type more to see others.</p>` : "";
  return `<ul class="rows">${rows.join("")}</ul>${more}`;
}
