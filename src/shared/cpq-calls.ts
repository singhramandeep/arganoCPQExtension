// The only list of calls to CPQ, and what each one does to the site. The HTTP method says nothing about that:
// Validate, the export and the login are POST calls that change nothing.

import { isReadOnly } from "./environments.ts";
import type { EnvironmentMode } from "./environments.ts";

/**
 * sign-in: gets a login token. read: gets data. check: CPQ tests code without saving it.
 * write: changes, deploys, starts, stops or deletes something on the site.
 */
export type CpqCallCategory = "sign-in" | "read" | "check" | "write";

export const CPQ_CALLS = {
  fetchOAuthBearerToken: "sign-in",
  downloadAdminMeta: "read",
  fetchUtilLibrary: "read",
  searchScripts: "read",
  fetchCommerceProcesses: "read",
  fetchProcessDocuments: "read",
  fetchCommerceAttributes: "read",
  fetchCommerceAttributeMenuItems: "read",
  fetchSystemAttributes: "read",
  fetchDataTables: "read",
  fetchDataTableFields: "read",
  fetchDataTableRowCount: "read",
  // CPQ makes a task for the export, which others can see, but no data changes (user decision).
  exportDataTableCsv: "read",
  fetchProducts: "read",
  fetchConfigAttributes: "read",
  fetchLinkedConfigAttributes: "read",
  fetchArraySets: "read",
  fetchArraySetAttributes: "read",
  fetchConfigMenuItems: "read",
  fetchTasks: "read",
  fetchTask: "read",
  fetchMigrationTasks: "read",
  fetchMigrationTask: "read",
  fetchTaskFiles: "read",
  downloadTaskFile: "read",
  fetchCompanies: "read",
  fetchUsers: "read",
  fetchUserDetails: "read",
  fetchUserGroups: "read",
  fetchUserPermissions: "read",
  fetchGroups: "read",
  fetchGroupUsers: "read",
  fetchGroupSegments: "read",
  validate: "check",
  forceSave: "write",
  deploy: "write",
  forceDeploy: "write",
  startCommerceOperation: "write",
  cancelTask: "write",
  deleteTasks: "write",
  patchUser: "write",
  createUser: "write",
  patchGroupUsers: "write",
  putUserAccessPermissions: "write",
} as const satisfies Record<string, CpqCallCategory>;

export type CpqCall = keyof typeof CPQ_CALLS;
/** The calls that change something on a site. */
export type CpqWriteCall = { [Call in CpqCall]: (typeof CPQ_CALLS)[Call] extends "write" ? Call : never }[CpqCall];

export const isWriteCall = (call: CpqCall): call is CpqWriteCall => CPQ_CALLS[call] === "write";

export const isAllowedIn = (environment: { mode?: EnvironmentMode }, call: CpqCall): boolean => !isReadOnly(environment) || !isWriteCall(call);
