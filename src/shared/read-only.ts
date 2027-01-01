// The words for an environment whose mode is Read-only. `isReadOnly` in `environments.ts` decides whether it is.

import { isReadOnly } from "./environments.ts";
import type { EnvironmentMode, EnvironmentType } from "./environments.ts";

export const READ_ONLY = "Read-only";
export const MODE_NAMES: readonly (readonly [mode: EnvironmentMode, name: string])[] = [["read-write", "Read and write"], ["read-only", READ_ONLY]];

type Kind = { type: EnvironmentType; mode?: EnvironmentMode };

/** Adds the word to a text about an environment. Text, not a colour: blue and red are the only fixed ones. */
export const withMode = (text: string, environment: { mode?: EnvironmentMode }): string => (isReadOnly(environment) ? `${text}, ${READ_ONLY}` : text);

/** Beside the name of an environment in a list: "PROD, Read-only". */
export const kindWords = (environment: Kind): string => withMode(environment.type === "prod" ? "PROD" : environment.type, environment);

/** A new production site starts Read-only, until the user chooses. An environment that exists never changes by itself. */
export const startMode = (type: EnvironmentType): EnvironmentMode => (type === "prod" ? "read-only" : "read-write");

/** Asked when Read-only becomes Read and write. */
export const allowChangesQuestion = (label: string, type: EnvironmentType): string => `Allow changes on ${type === "prod" ? "PRODUCTION, " : ""}${label}?`;
export const ALLOW_CHANGES_DETAIL = "Save, Deploy and other actions can then change the CPQ site.";

/** `label` is "Acme / DEV". */
export const notSentMessage = (label: string): string => `Not sent: ${label} is read-only in this extension. You can change the mode in Manage Customer Environments.`;

/** Why Save and Deploy are grey in the Script panel. */
export const READ_ONLY_REASON = "The environment is read-only in this extension.";

export const READ_ONLY_TASKS = "This environment is read-only in this extension, so tasks cannot be cancelled or deleted here.";

/** The environment was renamed or deleted in the settings while a question was open. */
export const notInSettingsMessage = (customer: string, environment: string): string => `Not sent: ${customer} / ${environment} is not in your settings any more.`;
