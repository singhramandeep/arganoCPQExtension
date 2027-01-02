// The access segments of the groups: which groups have them, which are read next, what the filter can choose, and what a
// second look at the same groups found. Nothing here calls CPQ. Pure.

import type { DatedChange } from "./change-history.ts";
import { groupKey } from "./cpq-users.ts";
import type { AccessSegment, CpqGroup, UsersAndGroups } from "./cpq-users.ts";
import { changesBetween, hasChanges } from "./user-changes.ts";
import type { UserChanges } from "./user-changes.ts";

export type GroupAccess = NonNullable<CpqGroup["access"]>;

export const withGroupAccess = (data: UsersAndGroups, key: string, access: GroupAccess): UsersAndGroups => ({
  ...data,
  groups: data.groups.map((group) => (groupKey(group) === key ? { ...group, access } : group)),
});

export interface AccessCounts {
  all: number;
  loaded: number;
  /** CPQ did not send their company, so they have no address and cannot be asked for. */
  withoutCompany: number;
}

export function accessCounts({ groups }: Pick<UsersAndGroups, "groups">): AccessCounts {
  const byKey = [...new Map(groups.map((group) => [groupKey(group), group])).values()];
  return { all: byKey.length, loaded: byKey.filter(({ access }) => access !== null).length, withoutCompany: byKey.filter(({ company }) => company === null).length };
}

/** Every group that CPQ can be asked for, by key: first those that were never read, then the oldest, so that a load that was stopped goes on. */
export function groupsToLoad({ groups }: Pick<UsersAndGroups, "groups">): string[] {
  const readAt = ({ access }: CpqGroup): number => (access === null ? -Infinity : Date.parse(access.readAt));
  const order = (a: number, b: number): number => (a === b ? 0 : a - b);
  return [...new Set(groups.filter(({ company }) => company !== null).sort((a, b) => order(readAt(a), readAt(b))).map(groupKey))];
}

/** A segment with everything above it: two parents can have one with the same variable name. */
export interface SegmentPlace {
  /** The variable names from the top, as JSON. */
  key: string;
  /** `Developer Tools > Logs (logs)` */
  label: string;
  state: AccessSegment["state"];
}

export const segmentTitle = ({ title, variableName }: AccessSegment): string => title || variableName;

/** Each segment before those below it. */
export function segmentPlaces(segments: readonly AccessSegment[], above: readonly AccessSegment[] = []): SegmentPlace[] {
  return segments.flatMap((segment) => {
    const path = [...above, segment];
    const place = { key: JSON.stringify(path.map(({ variableName }) => variableName)), label: `${path.map(segmentTitle).join(" > ")} (${segment.variableName})`, state: segment.state };
    return [place, ...segmentPlaces(segment.segments, path)];
  });
}

/**
 * What changed in groups that were read again. `before` has their access of before, by `groupKey`; null for a first look.
 * The companies are those of the groups, because a group can be read whose users were not fetched.
 */
export function accessChanges(now: UsersAndGroups, before: ReadonlyMap<string, GroupAccess | null>): DatedChange<UserChanges> | null {
  const pairs = now.groups.flatMap((group) => {
    const old = before.get(groupKey(group)) ?? null;
    return old === null || group.access === null ? [] : [{ group, old, access: group.access }];
  });
  if (pairs.length === 0) return null;
  const companies = [...new Set(pairs.flatMap(({ group }) => group.company ?? []))].map((login) => ({ login, name: null, isHost: false }));
  const only = (groups: CpqGroup[]): UsersAndGroups => ({ ...now, companies, users: [], groups });
  const summary = changesBetween(only(pairs.map(({ group, old }) => ({ ...group, access: old }))), only(pairs.map(({ group }) => group)));
  if (summary === null || !hasChanges(summary)) return null;
  const from = pairs.map(({ old }) => old.readAt).sort()[0];
  const to = pairs.map(({ access }) => access.readAt).sort().at(-1) ?? now.fetchedAt;
  return { date: to, summary: { ...summary, from, to } };
}
