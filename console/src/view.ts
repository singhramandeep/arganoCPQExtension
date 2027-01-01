// What is on the screen. main.ts owns it; the pages only read it.

import type { ActionTitles } from "../../src/shared/activity-words.ts";
import type { PermissionId } from "../../src/shared/service-contract.ts";
import type { Dashboard, Period } from "./figures.ts";
import { html, type Html } from "./html.ts";
import { personName, personTitle, targetName, targetsOf, type ConsoleData, type DayRow, type EventRow, type LogRow, type Target } from "./model.ts";
import { option, type TableState } from "./parts.ts";

export const PAGES = {
  dashboard: "Dashboard", inbox: "Inbox", people: "People", environments: "Environments", activity: "Activity", groups: "Groups and limits", messages: "Messages", switches: "Switches and versions", log: "Change log",
} as const;
export type PageId = keyof typeof PAGES;

export interface Filter {
  from: string;
  to: string;
  personId: string;
  host: string;
  result: string;
  type: string;
}

/** The form at the right side. */
export type Panel =
  | { kind: "rule"; target: Target; host: string | null }
  | { kind: "site"; host: string | null }
  | { kind: "group"; id: string | null }
  | { kind: "limit"; target: Target }
  | { kind: "person" | "merge"; id: string }
  | { kind: "message" }
  | { kind: "switch"; permission: PermissionId };

export type TableId = "people" | "totals";

export interface View {
  page: PageId;
  data: ConsoleData;
  titles: ActionTitles;
  now: number;
  period: Period;
  /** Empty: all customers. */
  customer: string;
  /** The chosen period and the one before it; only on the Dashboard. */
  figures: { now: Dashboard; before: Dashboard } | null;
  days: readonly DayRow[];
  events: readonly EventRow[];
  hasMore: boolean;
  filter: Filter;
  search: string;
  personId: string | null;
  panel: Panel | null;
  log: readonly LogRow[];
  tables: Readonly<Record<TableId, TableState>>;
  /** The table whose choice of columns is open. */
  openMenu: string | null;
  isDark: boolean;
}

export const targetKey = ({ who, id }: Target): string => `${who}:${id ?? ""}`;
export function targetOfKey(key: string): Target {
  const [who, id] = key.split(":");
  return who === "person" || who === "group" ? { who, id: id ?? "" } : { who: "everyone", id: null };
}

/** A choice of targets; the value is "who:id". */
export const targetOptions = (data: ConsoleData, chosen: string): Html[] => targetsOf(data).map((target) => option(targetKey(target), targetName(data, target), chosen));

export const personLink = (data: ConsoleData, id: string): Html => {
  const person = data.people.find((one) => one.id === id);
  return person === undefined ? html`${personName(person)}` : html`<button type="button" class="text" data-do="openPerson" data-id="${id}">${personTitle(person)}</button>`;
};
