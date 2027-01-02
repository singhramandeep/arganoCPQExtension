// Decides alone whether a CPQ user may be changed, and with which words it is refused: the mode of the environment,
// production, and the login that the extension signs in with. What the administrator allows is decided in access.ts.

import { HOST_COMPANY } from "./cpq-users.ts";
import type { UserId } from "./cpq-users.ts";
import { environmentPlatform, isReadOnly } from "./environments.ts";
import type { Environment } from "./environments.ts";
import type { ReasonCode } from "./service-contract.ts";

/** Below `argano.bml`. Read it only from the user settings. */
export const ALLOW_PRODUCTION_USERS_SETTING = "users.allowProduction";

/** `removeUserAdmin` is an edit that takes away the user admin right. */
export type UserAction = "edit" | "removeUserAdmin" | "create" | "resetPassword" | "inactivate" | "activate";

/** Whether the extension signs in as this user. */
export type OwnLogin = "yes" | "no" | "unknown";

export interface UserGateQuestion {
  action: UserAction;
  environment: Pick<Environment, "mode"> & { type: string };
  /** `ALLOW_PRODUCTION_USERS_SETTING` in the user settings. */
  allowsProduction: boolean;
  own: OwnLogin;
}

export interface UserChangeRefusal {
  reason: Extract<ReasonCode, "environmentReadOnly" | "notAllowedByExtension">;
  text: string;
}

/** What would lock the extension out when it is done to its own login. */
const LOCKS_OUT: Partial<Record<UserAction, string>> = {
  removeUserAdmin: "lose its user admin right",
  resetPassword: "get a new password",
  inactivate: "be inactivated",
};

const READ_ONLY_USERS = "This environment is read-only in this extension, so its users cannot be changed here.";
const PRODUCTION_USERS = `Changing users on production is turned off. Turn on argano.bml.${ALLOW_PRODUCTION_USERS_SETTING} in your user settings to allow it.`;

/** Null when it is allowed. Ask it again after the question, with the settings of that moment. */
export function userChangeRefusal({ action, environment, allowsProduction, own }: UserGateQuestion): UserChangeRefusal | null {
  if (isReadOnly(environment)) return { reason: "environmentReadOnly", text: READ_ONLY_USERS };
  // A type that is not known counts as production, as everywhere.
  if (environment.type !== "non-prod" && !allowsProduction) return { reason: "notAllowedByExtension", text: PRODUCTION_USERS };
  const text = lockOutText(action, own);
  return text === null ? null : { reason: "notAllowedByExtension", text };
}

/** Why this action is never possible for the own login; null when it does not lock the extension out. */
export function lockOutText(action: UserAction, own: OwnLogin): string | null {
  const what = LOCKS_OUT[action];
  return own !== "yes" || what === undefined ? null : `The extension signs in to CPQ as this user, so this user cannot ${what} here: the extension would lock itself out.`;
}

/** For the question before the change; null when there is nothing to warn about. */
export function ownLoginWarning(action: UserAction, own: OwnLogin): string | null {
  if (own !== "unknown" || LOCKS_OUT[action] === undefined) return null;
  return "The extension cannot tell whether it signs in to CPQ as this user. If it does, it locks itself out with this change.";
}

/** `partner/login` or `partner\login`, as some people write it. */
function signInOf(username: string): { company: string | null; login: string } {
  const parts = username.trim().toLowerCase().split(/[\\/]/);
  return { login: parts.at(-1) ?? "", company: parts.length > 1 ? parts[0] : null };
}

/** `oauthClientId` comes from the details of this one user; null when they were not read or do not have it. */
export function ownLoginOf(env: Pick<Environment, "platform" | "username" | "oauthClientId">, user: UserId, oauthClientId: string | null): OwnLogin {
  if (environmentPlatform(env) === "fusion") {
    const [client, own] = [oauthClientId?.trim() ?? "", env.oauthClientId?.trim() ?? ""];
    return client === "" || own === "" ? "unknown" : client === own ? "yes" : "no";
  }
  const { company, login } = signInOf(env.username);
  if (login === "") return "unknown";
  if (login !== user.login.trim().toLowerCase()) return "no";
  return user.company === HOST_COMPANY || user.company.toLowerCase() === company ? "yes" : "unknown";
}
