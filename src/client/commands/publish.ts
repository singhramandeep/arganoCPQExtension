// "BML: Save to CPQ Server" and "BML: Deploy to CPQ Server" - posts to forceSave / forceDeploy after the guardrails:
// prod is blocked unless allowed, deploys and allowed prod publishes are confirmed, and dirty or failed files are flagged first.

import * as vscode from "vscode";
import { cpqRelativePath } from "../../shared/validate.ts";
import { isGlobalAllowProd, precheckDecision, publishGate } from "../../shared/publish-guard.ts";
import type { PublishAction } from "../../shared/publish-guard.ts";
import type { AdminMetaAction } from "../cpq-api.ts";
import { DEPLOY_COPY, SAVE_COPY, resolveServerTarget, runServerAction, validateBmlCommand } from "./validate.ts";
import type { ActionCopy, ServerActionDeps, ServerTarget } from "./validate.ts";

export const ALLOW_PROD_SETTING = "publish.allowProd";

const PUBLISH: Record<PublishAction, { adminAction: AdminMetaAction; copy: ActionCopy; verb: string; }> = {
  save: { adminAction: "forceSave", copy: SAVE_COPY, verb: "Save" },
  deploy: { adminAction: "forceDeploy", copy: DEPLOY_COPY, verb: "Deploy" },
};

function allowProdPublish(): boolean {
  return isGlobalAllowProd(vscode.workspace.getConfiguration("argano.bml").inspect<boolean>(ALLOW_PROD_SETTING));
}

async function offerProdBlocked(verb: string): Promise<void> {
  const choice = await vscode.window.showErrorMessage(
    `${verb} to PROD is turned off. Turn on argano.bml.${ALLOW_PROD_SETTING} to allow it.`,
    "Open Settings",
  );
  if (choice === "Open Settings") {
    await vscode.commands.executeCommand("workbench.action.openSettings", `argano.bml.${ALLOW_PROD_SETTING}`);
  }
}

async function confirmPublish(target: ServerTarget, label: string, verb: string): Promise<boolean> {
  const relBml = cpqRelativePath(target.uri.fsPath) ?? target.uri.fsPath;
  const choice = await vscode.window.showWarningMessage(`${verb} ${relBml} to ${label}?`, { modal: true }, verb);
  return choice === verb;
}

/** Returns false when the user chose to validate first (or cancelled), so the publish should not go ahead. */
async function passDirtyCheck(target: ServerTarget, label: string, deps: ServerActionDeps): Promise<boolean> {
  const status = await deps.tracker.statusForPath(target.uri.fsPath);
  if (precheckDecision(status) === "proceed") return true;
  const relBml = cpqRelativePath(target.uri.fsPath) ?? target.uri.fsPath;
  const choice = await vscode.window.showWarningMessage(
    `${relBml} has changes that were not validated on ${label}.`,
    { modal: true },
    "Validate First",
    "Continue Anyway",
  );
  if (choice === "Validate First") {
    await validateBmlCommand(deps, target.uri);
    return false;
  }
  return choice === "Continue Anyway";
}

export async function publishBmlCommand(publishAction: PublishAction, deps: ServerActionDeps, targetArg?: vscode.Uri): Promise<void> {
  const target = await resolveServerTarget(deps.service, targetArg);
  if (target === null) return;
  const { adminAction, copy, verb } = PUBLISH[publishAction];
  const label = `${target.selected.customer} / ${target.selected.environment.name}`;

  const gate = publishGate(target.selected.environment.type, publishAction, allowProdPublish());
  if (gate === "block") {
    await offerProdBlocked(verb);
    return;
  }
  if (gate === "confirm" && !(await confirmPublish(target, label, verb))) return;
  if (!(await passDirtyCheck(target, label, deps))) return;

  await runServerAction(adminAction, copy, target, deps);
}
