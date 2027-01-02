// The rows **User Groups** and **Users** of each environment in the CPQ Explorer, and everything below them. They come from the
// stored data and from the search for references that ran already: drawing them never asks CPQ and never starts a search.
// The rows hold people: give a command only the keys it needs, and never log a row.

import { createHash } from "node:crypto";
import * as vscode from "vscode";
import type { UsersAndGroups } from "../shared/cpq-users.ts";
import { setupStepTitle, USERS_STEP } from "../shared/environment-setup.ts";
import { environmentKey } from "../shared/environments.ts";
import { directoryOf } from "../shared/user-directory.ts";
import type { UserDirectory, UserRow } from "../shared/user-directory.ts";
import { useOf } from "../shared/user-search.ts";
import { groupRowText, INACTIVE_USER_LOOK, shownRows, userRowText, userTypes } from "../shared/users-explorer.ts";
import type { GroupUse, UserType } from "../shared/users-explorer.ts";
import type { BmlTreeNode } from "./bml-tree-view.ts";
import type { OpenedByLink, UserPagesRow, UserPagesTarget } from "./commands/users-and-groups.ts";
import type { EnvironmentService } from "./environment-service.ts";
import type { UserReferenceSearches } from "./user-reference-searches.ts";
import type { UsersPlace, UsersStore } from "./users-store.ts";

/** A name for VS Code to colour a label by. It is the same for every inactive user, so it says nothing about one. */
const INACTIVE_SCHEME = "argano-cpq-user-inactive";

/** How a row looks and what a click opens. `contextValue` decides its menu in package.json. */
export interface PersonLook {
  icon: string;
  contextValue?: string;
  isInactive?: boolean;
  isFolder?: boolean;
  /** What the page opens with; without it a click only opens the row. */
  target?: UserPagesTarget;
}

export interface UserRowsDeps {
  service: Pick<EnvironmentService, "findEnvironment">;
  users: Pick<UsersStore, "dataOf" | "hasData" | "keepsProduction">;
  references: Pick<UserReferenceSearches, "stateOf">;
}

type ListKind = OpenedByLink["kind"];

const LISTS = {
  group: { kind: "userGroupsTop", title: "User Groups", tab: "groups", icon: "organization", contextValue: "userGroupsGroup" },
  user: { kind: "usersTop", title: "Users", tab: "users", icon: "account", contextValue: "usersGroup" },
} as const;

type RowPlace = Pick<BmlTreeNode, "customerName" | "environmentName">;
const placeOf = ({ customerName = "", environmentName = "" }: RowPlace): UsersPlace => ({ customer: customerName, environment: environmentName });
/** The same row after the rows were made again. VS Code can quote an ID in an error, so it does not show a login. */
const idOf = ({ customer, environment }: UsersPlace, ...parts: string[]): string => createHash("sha256").update(JSON.stringify([customer, environment, ...parts])).digest("base64url");
const contextOf = ({ isActive }: UserRow): string => (isActive === null ? "cpqUserStatusNotKnown" : isActive ? "cpqUserActive" : "cpqUserInactive");

export class UserRows {
  private readonly deps: UserRowsDeps;
  /** Prepared once for each fetch, because the Explorer draws often. */
  private readonly directories = new WeakMap<UsersAndGroups, { directory: UserDirectory; types: UserType[] }>();
  /** Beyond the first rows of a list, but asked for by a link; by environment. */
  private readonly asked = new Map<string, Set<string>>();

  constructor(deps: UserRowsDeps) {
    this.deps = deps;
  }

  /** The two rows at the bottom of an environment. */
  topRows({ customerName, environmentName }: BmlTreeNode): BmlTreeNode[] {
    return [this.topRow("group", { customerName, environmentName }), this.topRow("user", { customerName, environmentName })];
  }

  /** Null for a row that is not about users or groups. */
  childrenOf(node: BmlTreeNode): BmlTreeNode[] | null {
    if (node.kind !== "usersTop" && node.kind !== "userGroupsTop" && node.kind !== "userType") return null;
    const known = this.knownOf(placeOf(node));
    if (known === null) return [];
    if (node.kind === "userGroupsTop") return this.groupRows(node, known.directory);
    if (node.kind === "usersTop") return known.types.map((type) => this.typeRow(node, type));
    return this.userRows(node, known.directory, known.types.find(({ type }) => type === node.userType)?.users ?? []);
  }

  /** Adds a row beyond the first ones to its list. True when the rows must be drawn again for it. */
  ask({ kind, key, ...place }: OpenedByLink): boolean {
    const known = this.knownOf(place);
    const list = kind === "group" ? known?.directory.groups : known?.types.find(({ users }) => users.some((user) => user.key === key))?.users;
    const asked = this.askedIn(place);
    if (list === undefined || !list.some((row) => row.key === key) || shownRows<{ key: string }>(list, asked).shown.some((row) => row.key === key)) return false;
    asked.add(key);
    this.asked.set(environmentKey(place.customer, place.environment), asked);
    return true;
  }

  private askedIn({ customer, environment }: UsersPlace): Set<string> {
    return this.asked.get(environmentKey(customer, environment)) ?? new Set();
  }

  private knownOf(place: UsersPlace): { directory: UserDirectory; types: UserType[] } | null {
    const data = this.deps.users.dataOf(place);
    if (data === null) return null;
    const known = this.directories.get(data);
    if (known !== undefined) return known;
    const directory = directoryOf(data);
    const made = { directory, types: userTypes(directory) };
    this.directories.set(data, made);
    return made;
  }

  private topRow(list: ListKind, names: RowPlace): BmlTreeNode {
    const { kind, title, tab, icon, contextValue } = LISTS[list];
    const place = placeOf(names);
    const directory = this.knownOf(place)?.directory;
    const row = { ...names, kind, rowId: idOf(place, kind) };
    const target = { tab };
    if (directory === undefined) {
      // Only what is there can be deleted, also when it is damaged.
      const person = { icon, target, ...(this.deps.users.hasData(place) && { contextValue }) };
      return { ...row, label: title, description: this.missingWords(place), tooltip: `Open Manage Customer Environments and run ${setupStepTitle(USERS_STEP)}.`, person };
    }
    const count = (list === "group" ? directory.groups : directory.users).length;
    return { ...row, label: `${title} (${count.toLocaleString("en-US")})`, tooltip: `Click to search the ${tab}`, person: { icon, target, contextValue, isFolder: count > 0 } };
  }

  private missingWords(place: UsersPlace): string {
    const { service, users } = this.deps;
    const step = setupStepTitle(USERS_STEP);
    if (users.hasData(place)) return `Damaged file. ${step}`;
    const isInMemory = service.findEnvironment(place.customer, place.environment)?.environment.type !== "non-prod" && !users.keepsProduction(place);
    return isInMemory ? "Not fetched since VS Code started" : `Not fetched. ${step}`;
  }

  private typeRow({ customerName, environmentName }: RowPlace, { type, label }: UserType): BmlTreeNode {
    return { kind: "userType", label, userType: type, rowId: idOf(placeOf({ customerName, environmentName }), "type", type), customerName, environmentName, person: { icon: "folder", isFolder: true } };
  }

  private userRows(parent: BmlTreeNode, directory: UserDirectory, users: readonly UserRow[]): BmlTreeNode[] {
    const { customerName, environmentName, userType = "" } = parent;
    const place = placeOf(parent);
    const { shown, more } = shownRows(users, this.askedIn(place));
    const rows = shown.map((row): BmlTreeNode => ({
      kind: "cpqUser",
      ...userRowText(row, directory),
      rowId: idOf(place, "user", row.key),
      userKey: row.key,
      customerName,
      environmentName,
      person: { icon: "account", contextValue: contextOf(row), isInactive: row.isActive === false, target: { user: row.key } },
    }));
    return [...rows, ...this.moreRow(parent, more, { tab: "users", filters: { type: userType } })];
  }

  private groupRows(parent: BmlTreeNode, directory: UserDirectory): BmlTreeNode[] {
    const { customerName, environmentName } = parent;
    const place = placeOf(parent);
    const useOfGroup = this.groupUses(place);
    const { shown, more } = shownRows(directory.groups, this.askedIn(place));
    const rows = shown.map((row): BmlTreeNode => ({
      kind: "userGroup",
      ...groupRowText(row, directory, useOfGroup(row.key)),
      rowId: idOf(place, "group", row.key),
      groupKey: row.key,
      customerName,
      environmentName,
      person: { icon: "organization", contextValue: "cpqUserGroup", target: { group: row.key } },
    }));
    return [...rows, ...this.moreRow(parent, more, { tab: "groups", filters: {} })];
  }

  private moreRow({ customerName, environmentName, rowId = "" }: BmlTreeNode, more: number, target: UserPagesTarget): BmlTreeNode[] {
    if (more === 0) return [];
    return [{ kind: "moreUsers", label: "Search all...", description: `${more.toLocaleString("en-US")} more`, tooltip: "Open the Users and Groups page with this list", rowId: `${rowId}-more`, customerName, environmentName, person: { icon: "search", target } }];
  }

  private groupUses(place: UsersPlace): (key: string) => GroupUse {
    const state = this.deps.references.stateOf(place);
    if (state?.status !== "found") return () => state?.status ?? "notSearched";
    return (key) => useOf(state.found.groups, key) ?? "notSearched";
  }
}

/** The item of a row about users or groups. Every text is a string, which VS Code never reads as Markdown. */
export function personItem({ label, description, tooltip, rowId, customerName, environmentName }: BmlTreeNode, { icon, contextValue, isInactive, isFolder, target }: PersonLook): vscode.TreeItem {
  const item = new vscode.TreeItem(label, isFolder === true ? vscode.TreeItemCollapsibleState.Collapsed : vscode.TreeItemCollapsibleState.None);
  const color = isInactive === true ? new vscode.ThemeColor(INACTIVE_USER_LOOK.color) : undefined;
  Object.assign(item, { id: rowId, description, tooltip, contextValue, iconPath: new vscode.ThemeIcon(icon, color) });
  if (isInactive === true) item.resourceUri = vscode.Uri.parse(`${INACTIVE_SCHEME}:user`);
  const row: UserPagesRow = { customerName, environmentName, target };
  if (target !== undefined) item.command = { title: "Show Users and Groups", command: "argano.bml.showUsersAndGroups", arguments: [row] };
  return item;
}

/** Makes the label of an inactive user grey; its icon has the colour already. */
export const inactiveUserColor: vscode.FileDecorationProvider = {
  provideFileDecoration: ({ scheme }) => (scheme === INACTIVE_SCHEME ? { color: new vscode.ThemeColor(INACTIVE_USER_LOOK.color) } : undefined),
};
