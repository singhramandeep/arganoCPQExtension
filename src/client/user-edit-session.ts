// What a page that edits a CPQ user holds: the user as CPQ has it, what was typed, and what came back from CPQ. Nothing that
// was typed is lost by an answer. It never calls CPQ, and it is about a person: never log it.

import { groupKey } from "../shared/cpq-users.ts";
import type { AccessPermission, CpqGroup, CpqUser, GroupRef } from "../shared/cpq-users.ts";
import { driftChoices, editOf, isEmptyEdit, isMember, reapplied } from "../shared/user-edit.ts";
import type { DriftChoice, UserForChange, UserValues } from "../shared/user-edit.ts";
import { permissionChoices, readForm, refOf, siteChoices } from "../shared/user-form.ts";
import type { TypedForm, UserChoices } from "../shared/user-form.ts";
import type { UserChangeResult } from "./change-user.ts";
import { noticeOf } from "./webviews/user-notice-html.ts";
import type { UserNotice } from "./webviews/user-notice-html.ts";

export interface EditSession {
  /** The user as CPQ had it when it was read last. */
  before: UserForChange;
  draft: UserValues;
  choices: UserChoices;
  permissions: readonly AccessPermission[];
  notice: UserNotice | null;
  /** What a colleague changed too; the user still decides about it. */
  drift: readonly DriftChoice[];
  /** What was typed, when it is not certain that CPQ did it and the fields show what CPQ has. */
  unsent: UserValues | null;
  /** Another one means that the fields must be drawn again. What is typed on an older version does not count. */
  version: number;
}

type Users = readonly CpqUser[];

const NOTHING_TO_TELL = { notice: null, drift: [], unsent: null };
const offeredTo = ({ values }: UserForChange, users: Users): Pick<EditSession, "choices" | "permissions"> => ({ choices: siteChoices(users, values), permissions: permissionChoices(users, values) });

export const newSession = (before: UserForChange, users: Users): EditSession => ({ before, draft: before.values, ...offeredTo(before, users), ...NOTHING_TO_TELL, version: 1 });

/** The fields are drawn again with these values. */
const redrawn = (session: EditSession, more: Partial<EditSession>, users: Users): EditSession =>
  ({ ...session, ...offeredTo(more.before ?? session.before, users), ...more, version: session.version + 1 });

export const withTyped = (session: EditSession, version: unknown, typed: TypedForm): EditSession =>
  (version === session.version ? { ...session, draft: readForm(session.draft, typed, { ...session, known: session.before.values }) } : session);

/** The user was changed from elsewhere in the extension: what is typed stays on top of it. */
export const rebased = (session: EditSession, now: UserForChange, users: Users): EditSession =>
  redrawn(session, { before: now, draft: reapplied(session.before.values, session.draft, now.values) }, users);

/** `wanted` is what was sent, or should have been. */
export function afterChange(session: EditSession, wanted: UserValues, result: UserChangeResult, users: Users): EditSession {
  const told = { ...NOTHING_TO_TELL, notice: noticeOf(result) };
  // Not allowed: the user has a message, and everything here stays as it is.
  if (result.state === "stopped") return session;
  if (result.state === "notSent" || result.now === null) return { ...session, ...told };
  const { now } = result;
  const old = session.before.values;
  const typed = reapplied(old, wanted, now.values);
  if (result.state === "drift") return redrawn(session, { ...told, before: now, draft: typed, drift: driftChoices(old, wanted, now.values) }, users);
  if (result.outcome === "done") return redrawn(session, { ...told, before: now, draft: now.values }, users);
  if (result.outcome !== "uncertain") return redrawn(session, { ...told, before: now, draft: typed }, users);
  return redrawn(session, { ...told, before: now, draft: now.values, unsent: isEmptyEdit(editOf(now.values, typed)) ? null : typed }, users);
}

/** Takes what CPQ has for one thing that a colleague changed. */
export function withCpqValue(session: EditSession, index: unknown, users: Users): EditSession {
  const choice = session.drift.find((_, at) => at === index);
  return choice === undefined ? session : redrawn(session, { draft: choice.useCpq(session.draft), drift: session.drift.filter((other) => other !== choice) }, users);
}

/** Puts back what was typed before the answer that was not certain; what was typed since then stays too. */
export const withUnsent = (session: EditSession, users: Users): EditSession =>
  (session.unsent === null ? session : redrawn(session, { ...NOTHING_TO_TELL, draft: reapplied(session.before.values, session.draft, session.unsent) }, users));

/** The values with this group of `known`. */
export function plusGroup<T extends Pick<UserValues, "groups">>(values: T, key: unknown, known: readonly GroupRef[]): T {
  const added = known.find((group) => groupKey(group) === key);
  return values.groups === null || added === undefined || isMember(values.groups, added) ? values : { ...values, groups: [...values.groups, added] };
}
export const minusGroup = <T extends Pick<UserValues, "groups">>(values: T, key: unknown): T => ({ ...values, groups: values.groups?.filter((group) => groupKey(group) !== key) ?? null });

/** The groups that can be chosen: those that the user had when it was read, so that one can be put back, and those of the site. */
export const knownGroups = (before: UserValues, groups: readonly CpqGroup[]): GroupRef[] => [...(before.groups ?? []), ...groups.map(refOf)];

export const withGroup = (session: EditSession, key: unknown, groups: readonly CpqGroup[]): EditSession => ({ ...session, draft: plusGroup(session.draft, key, knownGroups(session.before.values, groups)) });
export const withoutGroup = (session: EditSession, key: unknown): EditSession => ({ ...session, draft: minusGroup(session.draft, key) });
