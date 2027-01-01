// The words for an environment whose mode is Read-only. `isReadOnly` in `environments.ts` decides whether it is.

export const READ_ONLY = "Read-only";

/** `label` is "Acme / DEV". */
export const notSentMessage = (label: string): string => `Not sent: ${label} is read-only in this extension. You can change the mode in Manage Customer Environments.`;

/** Why Save and Deploy are grey in the Script panel. */
export const READ_ONLY_REASON = "The environment is read-only in this extension.";

export const READ_ONLY_TASKS = "This environment is read-only in this extension, so tasks cannot be cancelled or deleted here.";
