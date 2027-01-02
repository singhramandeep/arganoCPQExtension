// Access segments of groups: what is loaded, the filter, and what a second look finds. Everything is made up.
import { test } from "node:test";
import assert from "node:assert/strict";
import { groupKey, readGroup, readSegments } from "../../src/shared/cpq-users.ts";
import type { AccessSegment, CpqGroup, UsersAndGroups } from "../../src/shared/cpq-users.ts";
import { accessChanges, accessCounts, groupsToLoad, withGroupAccess } from "../../src/shared/group-access.ts";
import { isAccessOnly, readUserChanges } from "../../src/shared/user-changes.ts";
import { directoryOf } from "../../src/shared/user-directory.ts";
import { groupFilterOptions, NEW_GROUP_VIEW, parseGroupFilters, visibleGroups } from "../../src/shared/user-search.ts";

const segment = (variableName: string, status: number | undefined, below: object[] = []): object => ({ variableName, title: `T ${variableName}`, status, segments: { items: below } });
const segments = (...items: object[]): AccessSegment[] => readSegments(items)!;
const group = (variableName: string, company: string | null = "_host", access: CpqGroup["access"] = null): CpqGroup => ({ ...readGroup({ variableName, label: variableName }, null)!, company, access });
const dataOf = (...groups: CpqGroup[]): UsersAndGroups => ({ version: 1, fetchedAt: "2027-01-01T10:00:00.000Z", fetchedBy: "x", companies: [{ login: "_host", name: "Acme", isHost: true }], users: [], groups });
const key = (variableName: string, company: string | null = "_host"): string => groupKey({ company, variableName });
const read = (day: number, ...items: object[]): NonNullable<CpqGroup["access"]> => ({ readAt: `2027-01-0${day}T12:00:00.000Z`, segments: segments(...items) });

test("the access goes to that one group only", () => {
  const access = read(1, segment("_logs", 2));
  const data = withGroupAccess(dataOf(group("a"), group("b"), group("a", "globex")), key("a"), access);
  assert.deepEqual(data.groups.map((one) => one.access), [access, null, null]);
});

test("counts say how many are loaded, and a group without a company is not one that can be asked for", () => {
  const data = dataOf(group("a", "_host", read(1)), group("b"), group("c", null));
  assert.deepEqual(accessCounts(data), { all: 3, loaded: 1, withoutCompany: 1 });
});

test("loading starts with what was never read, then the oldest, so that it goes on after a cancel", () => {
  const data = dataOf(group("new", "_host", read(3)), group("old", "_host", read(1)), group("never"), group("nowhere", null));
  assert.deepEqual(groupsToLoad(data), [key("never"), key("old"), key("new")]);
});

test("the filter finds groups with the segment on or partly on, never those that are off, not known or not loaded", () => {
  const directory = directoryOf(dataOf(
    group("on", "_host", read(1, segment("tools", 1, [segment("logs", 2)]))),
    group("off", "_host", read(1, segment("tools", 0, [segment("logs", 0)]))),
    group("unknown", "_host", read(1, segment("tools", undefined, [segment("logs", undefined)]))),
    group("unread"),
  ));
  const options = groupFilterOptions(directory).segment;
  assert.deepEqual(options, [{ value: '["tools"]', label: "T tools (tools)" }, { value: '["tools","logs"]', label: "T tools > T logs (logs)" }]);
  for (const { value } of options) {
    const rows = visibleGroups(directory, { ...NEW_GROUP_VIEW, filters: parseGroupFilters({ segment: value }) }, { references: null, now: 0 });
    assert.deepEqual(rows.map(({ name }) => name), ["on"]);
  }
});

test("a second look gives a summary with its own two times, that can be stored", () => {
  const now = dataOf(group("a", "_host", read(3, segment("tools", 1, [segment("logs", 2)]))), group("b", "_host", read(3, segment("tools", 2))));
  const found = accessChanges(now, new Map([[key("a"), read(2, segment("tools", 0, [segment("logs", 0)]))], [key("b"), null]]))!;
  assert.equal(found.date, "2027-01-03T12:00:00.000Z");
  assert.deepEqual([found.summary.from, found.summary.to], ["2027-01-02T12:00:00.000Z", "2027-01-03T12:00:00.000Z"]);
  assert.deepEqual(found.summary.changes.map(({ kind, what, before, after }) => [kind, what, before, after]), [["accessChanged", "Access to T tools > T logs", "Off", "On"]]);
  assert.equal(isAccessOnly(found.summary), true);
  assert.notEqual(readUserChanges(JSON.parse(JSON.stringify(found.summary))), null);
});

test("a group of a company whose users were not fetched is compared too", () => {
  const now = dataOf(group("a", "globex", read(3, segment("tools", 2))));
  assert.equal(accessChanges(now, new Map([[key("a", "globex"), read(2, segment("tools", 0))]]))?.summary.changes.length, 1);
});

test("the same access, a first look and a group that is gone are no change", () => {
  const same = dataOf(group("a", "_host", read(3, segment("tools", 2))));
  assert.equal(accessChanges(same, new Map([[key("a"), read(2, segment("tools", 2))]])), null);
  assert.equal(accessChanges(same, new Map([[key("a"), null]])), null);
  assert.equal(accessChanges(dataOf(), new Map([[key("a"), read(2, segment("tools", 0))]])), null);
});
