// The `bml` task type: which command each task action runs.

export const BML_TASKS = [
  { action: "validate", label: "Validate this file on CPQ", command: "argano.bml.validateOnServer" },
  { action: "prePublishCheck", label: "Pre-publish check", command: "argano.bml.prePublishCheck" },
] as const;

export function commandForTask(action: string): string | undefined {
  return BML_TASKS.find((t) => t.action === action)?.command;
}
