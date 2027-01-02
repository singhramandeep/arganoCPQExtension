// Manage Environments webview actions and the commands they run.

export const ENVIRONMENT_ACTION_COMMANDS = {
  downloadEnvironment: "argano.bml.downloadEnvironment",
  getAllCode: "argano.bml.getAllCode",
  fetchSystemAttributes: "argano.bml.fetchSystemAttributes",
  fetchAttributes: "argano.bml.fetchCommerceAttributes",
  fetchAttributeDetails: "argano.bml.fetchAttributeDetails",
  fetchConfigAttributes: "argano.bml.fetchConfigAttributes",
  fetchDataTables: "argano.bml.fetchDataTables",
  analyzeCode: "argano.bml.analyzeCode",
  getUsersAndGroups: "argano.bml.getUsersAndGroups",
} as const;

export type EnvironmentAction = keyof typeof ENVIRONMENT_ACTION_COMMANDS;
