// Pure rules for when a Save or Deploy to a CPQ server may run without asking the user first.

import type { EnvironmentType } from "./environments.ts";
import type { FileValidationStatus } from "./validation-state.ts";

export type PublishAction = "save" | "deploy";
/** `allow` runs now, `confirm` asks first, `block` refuses. */
export type PublishGate = "allow" | "confirm" | "block";
/** `warn` asks whether to validate first; `proceed` goes straight on. */
export type PrecheckDecision = "proceed" | "warn";

/** Prod is blocked unless the user has allowed it; once allowed, every prod publish is confirmed. */
export function publishGate(envType: EnvironmentType, action: PublishAction, allowProd: boolean): PublishGate {
  if (envType === "prod") return allowProd ? "confirm" : "block";
  return action === "deploy" ? "confirm" : "allow";
}

/** A file whose text differs from its last server check, or whose last check failed, needs a decision first. */
export function precheckDecision(status: FileValidationStatus): PrecheckDecision {
  return status === "dirty" || status === "failed" ? "warn" : "proceed";
}

/** Prod publish opt-in must come from global user settings only, ignoring workspace overrides. */
export function isGlobalAllowProd(inspected: { globalValue?: boolean; workspaceValue?: boolean } | undefined): boolean {
  return inspected?.globalValue === true;
}
