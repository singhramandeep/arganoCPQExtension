// Manage Environments webview actions and the commands they run.

export const ENVIRONMENT_ACTION_COMMANDS = {
  downloadEnvironment: "argano.bml.downloadEnvironment",
  fetchAttributes: "argano.bml.fetchCommerceAttributes",
  fetchAttributeDetails: "argano.bml.fetchAttributeDetails",
  fetchDataTables: "argano.bml.fetchDataTables",
  analyzeCode: "argano.bml.analyzeCode",
} as const;

export type EnvironmentAction = keyof typeof ENVIRONMENT_ACTION_COMMANDS;
