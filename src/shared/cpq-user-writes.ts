// How CPQ is asked to change a user, and what it answers then. Nothing here calls CPQ.
//
// EVERY ASSUMPTION ABOUT CHANGING USERS IS IN THIS FILE, so that a correction touches no other one. From Oracle's
// documentation (v19, read on 2027-01-02), NOT tried on a real site (ticket 12). scripts/site-facts/write-steps.ts tries them.
//
//  1. Status 0 is inactive. Oracle says so only for its bulk update of users, not for this call. If PATCH cannot set the
//     status, stop and ask: the other way is a SCIM call, which is not built.
//  2. A group is changed with `{"operations": [...]}`, `add` and `remove`, as in Oracle's example. Its schema says a list
//     with `ADD` and `REMOVE`, and the login itself as the path.
//  3. The company in the address of that call is the one of the group, also for a user of a partner organization.
//  4. A login in the path of `remove` is written as it is, also when it has a `/`.
//  5. PATCH sets a password that was chosen, and `emailPassword` sends it. Oracle says for PUT that both are ignored for a
//     user who exists, and says nothing about PATCH. The other way is `POST .../actions/resetPassword`.
//  6. A new user has no administrator right that is not sent, and a group without its company is found by its variable name.
//  7. The access permissions that are sent are the whole list: what is not sent is removed. So only those with access are sent.
//  8. 404 means that a login is free.
//  9. One user has `phone` and `oauthClientId`, and takes `expand`. An empty client ID does not say that there is none.
// 10. A refusal has its reason in `detail` or `title`.
// 11. The call for a group names a user only by login. When two companies have that login, Oracle does not say which of the
//     two CPQ takes, so the groups of both are not changed (`sharedLogins`) until a real site shows how to tell them apart.

import { groupUsersUrl, HOST_COMPANY, userUrl, usersUrl } from "./cpq-users.ts";
import type { AccessPermission, AddressedGroup, CpqUser, UserDetails, UserId } from "./cpq-users.ts";
import type { CpqWriteCall } from "./cpq-calls.ts";
import type { RestSite } from "./environments.ts";
import type { NewUser, UserField, UserValues } from "./user-edit.ts";

/** One request that changes a user. It is sent once. */
export interface UserWrite {
  call: Extract<CpqWriteCall, "patchUser" | "createUser" | "patchGroupUsers" | "putUserAccessPermissions">;
  method: "PATCH" | "POST" | "PUT";
  url: string;
  body: unknown;
  /** The password in the body. It is taken out of everything that CPQ answers. */
  password?: string;
}

/** A password that the user chose. */
export interface ChosenPassword {
  value: string;
  /** CPQ sends it to the email of the user. */
  isEmailed: boolean;
}

const ACTIVE_STATUS = 1;
const INACTIVE_STATUS = 0;
export const NO_SUCH_USER_STATUS = 404;

const FIELD_NAMES: Readonly<Record<UserField, string>> = {
  firstName: "firstName", lastName: "lastName", email: "email", jobTitle: "jobTitle", phone: "phone", type: "type", language: "language", currency: "currency",
  timeZone: "timeZone", numberFormat: "numberFormat", dateFormat: "dateFormat", units: "units", sso: "enabledForSso", externalSsoId: "externalSsoId",
  isUserAdmin: "isUserAdminPermEnabled", isAccessAdmin: "isAccessAdminPermEnabled", isApplicationAdmin: "isApplicationAdminPermEnabled", isProxy: "isProxyPermEnabled",
};

const textIn = (details: UserDetails, name: string): string | null => (typeof details[name] === "string" ? details[name] : null);
export const phoneOf = (details: UserDetails): string | null => (details.phone === null ? "" : textIn(details, "phone"));
/** Only for finding the own login. Never store or show it. */
export const oauthClientIdOf = (details: UserDetails): string | null => textIn(details, "oauthClientId");

export const userToChangeUrl = (site: RestSite, user: UserId, expand: readonly string[]): string => `${userUrl(site, user)}${expand.length === 0 ? "" : `?expand=${expand.join(",")}`}`;

function valueOf(values: UserValues, field: UserField): unknown {
  const value = values[field];
  if (field === "sso") return { value: value === true ? "SSO_ENABLED" : "NOT_ENABLED" };
  return typeof value === "object" && value !== null ? { value: value.value } : (value ?? "");
}

const bodyOf = (values: UserValues, fields: readonly UserField[]): Record<string, unknown> => Object.fromEntries(fields.map((field) => [FIELD_NAMES[field], valueOf(values, field)]));
const passwordBody = ({ value, isEmailed }: ChosenPassword): object => ({ password: value, emailPassword: isEmailed });
const permissionsBody = (permissions: readonly AccessPermission[]): object => ({
  items: permissions.filter(({ hasAccess }) => hasAccess === true).map(({ type, variableName, name, hasAccess }) => ({ type, variableName, ...(name === null ? {} : { name }), hasAccess })),
});

export const SHARED_LOGIN = "Another company has a user with this login too. CPQ gets only the login, so the groups could change for the wrong user. Change them in CPQ.";
/** The logins, in small letters, that users of several companies have. Only the companies that were fetched can be seen. */
export function sharedLogins(users: readonly Pick<CpqUser, "company" | "login">[]): ReadonlySet<string> {
  const companyOf = new Map<string, string>();
  const shared = new Set<string>();
  for (const { company, login } of users) {
    const name = login.toLowerCase();
    if ((companyOf.get(name) ?? company) !== company) shared.add(name);
    companyOf.set(name, company);
  }
  return shared;
}
/** Why the groups of this user cannot be changed, or null. The user need not be in `users`. */
export const sharedLoginProblem = (user: UserId, users: readonly CpqUser[]): string | null => (sharedLogins([...users, user]).has(user.login.toLowerCase()) ? SHARED_LOGIN : null);

const patch = (site: RestSite, user: UserId, body: object, password?: string): UserWrite => ({ call: "patchUser", method: "PATCH", url: userUrl(site, user), body, password });

export const fieldsWrite = (site: RestSite, user: UserId, values: UserValues, fields: readonly UserField[]): UserWrite => patch(site, user, bodyOf(values, fields));
export const statusWrite = (site: RestSite, user: UserId, isActive: boolean): UserWrite => patch(site, user, { status: { value: isActive ? ACTIVE_STATUS : INACTIVE_STATUS } });
export const passwordWrite = (site: RestSite, user: UserId, password: ChosenPassword): UserWrite => patch(site, user, passwordBody(password), password.value);

export function groupWrite(site: RestSite, { login }: UserId, group: AddressedGroup, isAdded: boolean): UserWrite {
  const operation = isAdded ? { op: "add", path: "/", value: { login } } : { op: "remove", path: `/${login}` };
  return { call: "patchGroupUsers", method: "PATCH", url: groupUsersAddress(site, group), body: { operations: [operation] } };
}

export const permissionsWrite = (site: RestSite, user: UserId, permissions: readonly AccessPermission[]): UserWrite =>
  ({ call: "putUserAccessPermissions", method: "PUT", url: `${userUrl(site, user)}/accessPermissions`, body: permissionsBody(permissions) });

/** The address of a list, without what only reading it needs. */
const withoutQuery = (url: string): string => url.split("?")[0];
const groupUsersAddress = (site: RestSite, group: AddressedGroup): string => withoutQuery(groupUsersUrl(site, group, 0, 1));

/** The user with groups and access permissions in one call. What is empty or not known is not sent, and a right only when it is on. */
export function createWrite(site: RestSite, user: NewUser, password: ChosenPassword): UserWrite {
  const { login, company, groups, accessPermissions } = user;
  const isSent = (field: UserField): boolean => {
    const value = user[field];
    return typeof value === "boolean" ? value || field === "sso" : typeof value === "string" ? value !== "" : value !== null && value.value !== null;
  };
  const fields = (Object.keys(FIELD_NAMES) as UserField[]).filter(isSent);
  return {
    call: "createUser", method: "POST", url: withoutQuery(usersUrl(site, company || HOST_COMPANY, [], 0, 1)), password: password.value,
    body: {
      login, ...passwordBody(password), status: { value: ACTIVE_STATUS }, ...bodyOf(user, fields),
      ...(groups === null || groups.length === 0 ? {} : { groups: { items: groups.map(({ variableName }) => ({ variableName })) } }),
      ...(accessPermissions?.some(({ hasAccess }) => hasAccess === true) ? { accessPermissions: permissionsBody(accessPermissions) } : {}),
    },
  };
}

const MAX_EXPLANATION = 300;
/** Shorter than this, a password is often a part of other words, so that removing it there would show what it is. */
const MIN_ANYWHERE = 6;

const escapedForPattern = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The password as it can stand in a text, in a piece of JSON, in HTML or in an address. */
function withoutPassword(text: string, password: string | undefined): string {
  if (password === undefined || password === "") return text;
  const html = password.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const forms = [password, JSON.stringify(password).slice(1, -1), html, html.replace(/"/g, "&quot;").replace(/'/g, "&#39;"), encodeURIComponent(password)];
  const pattern = [...new Set(forms)].sort((a, b) => b.length - a.length).map(escapedForPattern).join("|");
  const [start, end] = password.length < MIN_ANYWHERE ? ["(?<![\\p{L}\\p{N}])", "(?![\\p{L}\\p{N}])"] : ["", ""];
  return text.replace(new RegExp(`${start}(?:${pattern})${end}`, "giu"), "(password)");
}

function reasonIn(answer: string): string {
  try {
    const { detail, title } = (JSON.parse(answer) ?? {}) as { detail?: unknown; title?: unknown };
    return [detail, title].find((text): text is string => typeof text === "string" && text.trim() !== "") ?? "";
  } catch {
    // Not JSON: plain words are shown as they are, and a web page says nothing.
    return answer.trimStart().startsWith("<") ? "" : answer;
  }
}

/** CPQ's own words for a refusal, for the user only: they can hold a name. Empty when it gave none. */
export const explanationOf = (answer: string, password?: string): string => withoutPassword(reasonIn(answer), password).trim().slice(0, MAX_EXPLANATION);
