// "BML: Save to CPQ Server" and "BML: Deploy to CPQ Server" - posts to forceSave / deploy after the guardrails:
// prod is blocked unless allowed, deploys and allowed prod publishes are confirmed, and dirty or failed files are flagged first.

import { environmentLabel } from "../../shared/environment-tags.ts";
import * as vscode from "vscode";
import { cpqRelativePath } from "../../shared/validate.ts";
import { isGlobalAllowProd, precheckDecision, publishGate } from "../../shared/publish-guard.ts";
import type { PublishAction } from "../../shared/publish-guard.ts";
import { noteCancelled, noteRefused } from "../action-scope.ts";
import type { AiDescriptions } from "../ai-description.ts";
import type { AdminMetaAction } from "../cpq-api.ts";
import { showErrorMessage, showWarningMessage } from "../dialogs.ts";
import { log, metaPathOf } from "../files.ts";
import { metadataSynced } from "../metadata-sync.ts";
import { checkBeforeSending, readBack } from "../publish-check.ts";
import { publishNeeds } from "../../shared/access.ts";
import { askAccessNow } from "../access-gate.ts";
import { stopForChange } from "../change-check.ts";
import type { SelectedEnvironment } from "../choose-environment.ts";
import type { ScriptVersions } from "../script-versions.ts";
import { DEPLOY_COPY, SAVE_COPY, resolveServerTarget, runServerAction, validateBmlCommand, whilePublishing } from "./validate.ts";
import type { ActionCopy, ScriptUpload, ServerActionDeps, ServerTarget } from "./validate.ts";

export const ALLOW_PROD_SETTING = "publish.allowProd";

const PUBLISH: Record<PublishAction, { adminAction: AdminMetaAction; copy: ActionCopy; verb: string; }> = {
  save: { adminAction: "forceSave", copy: SAVE_COPY, verb: "Save" },
  // `deploy`, not `forceDeploy`: the server runs the BML unit tests (BMLT) and refuses to deploy when one fails.
  deploy: { adminAction: "deploy", copy: DEPLOY_COPY, verb: "Deploy" },
};

function allowProdPublish(): boolean {
  return isGlobalAllowProd(vscode.workspace.getConfiguration("argano.bml").inspect<boolean>(ALLOW_PROD_SETTING));
}

async function offerProdBlocked(verb: string): Promise<void> {
  const choice = await showErrorMessage(
    `${verb} to PROD is turned off. Turn on argano.bml.${ALLOW_PROD_SETTING} to allow it.`,
    "Open Settings",
  );
  if (choice === "Open Settings") {
    await vscode.commands.executeCommand("workbench.action.openSettings", `argano.bml.${ALLOW_PROD_SETTING}`);
  }
}

async function confirmPublish(target: ServerTarget, label: string, verb: string): Promise<boolean> {
  const relBml = cpqRelativePath(target.uri.fsPath) ?? target.uri.fsPath;
  const choice = await showWarningMessage(`${verb} ${relBml} to ${label}?`, { modal: true }, verb);
  return choice === verb;
}

/** Returns false when the user chose to validate first (or cancelled), so the publish should not go ahead. */
async function passDirtyCheck(target: ServerTarget, label: string, deps: ServerActionDeps): Promise<boolean> {
  await metadataSynced(target.uri.fsPath); // The save before this may still be updating the metadata, which counts in the status.
  const status = await deps.tracker.statusForPath(target.uri.fsPath);
  if (precheckDecision(status) === "proceed") return true;
  const relBml = cpqRelativePath(target.uri.fsPath) ?? target.uri.fsPath;
  const reason = status === "unknown" ? "has never been validated" : status === "failed" ? "failed its last validation" : "has changes that were not validated";
  const choice = await showWarningMessage(
    `${relBml} ${reason} on ${label}.`,
    { modal: true },
    "Validate First",
    "Continue Anyway",
  );
  if (choice === "Validate First") {
    await validateBmlCommand(deps, target.uri);
    noteCancelled();
    return false;
  }
  return choice === "Continue Anyway";
}

/**
 * Saves the script and its -meta.json when they have unsaved edits, so the server receives exactly what is on disk
 * (and in git). Returns false, after telling the user, when a save fails (REVIEW.md B5).
 */
async function saveBeforePublish(target: ServerTarget, verb: string): Promise<boolean> {
  const paths = new Set([target.uri.fsPath, metaPathOf(target.uri.fsPath)]);
  const unsaved = vscode.workspace.textDocuments.filter((doc) => doc.isDirty && paths.has(doc.uri.fsPath));
  for (const doc of unsaved) {
    if (!(await doc.save())) {
      void showErrorMessage(`${verb} cancelled: could not save ${doc.uri.fsPath}. Save it, then try again.`);
      return false;
    }
  }
  return true;
}

/** True, after telling the user, when CPQ has another version that the user has not decided about: sending would replace it. */
function stopForConflict(target: ServerTarget, verb: string, { versions }: ServerActionDeps): boolean {
  if (versions.conflict(target.uri.fsPath) === undefined) return false;
  noteRefused("conflict");
  void showErrorMessage(`${verb} stopped: somebody changed or deleted this script on CPQ. Decide first which version to keep.`, "Resolve Conflict").then((choice) => {
    if (choice === "Resolve Conflict") void vscode.commands.executeCommand("argano.bml.resolveConflicts", target.uri);
  });
  return true;
}

export interface PublishDeps extends ServerActionDeps {
  versions: ScriptVersions;
  aiDescriptions: AiDescriptions;
}

export async function publishBmlCommand(publishAction: PublishAction, deps: PublishDeps, targetArg?: vscode.Uri): Promise<void> {
  const isNotAllowed = ({ customer, environment }: SelectedEnvironment): boolean => stopForChange(deps.service, customer, environment.name, (type) => publishNeeds(publishAction, type));
  const target = await resolveServerTarget(deps.service, targetArg, isNotAllowed);
  if (target === null) return;
  const isStopped = (): boolean => isNotAllowed(target.selected);
  const { adminAction, copy, verb } = PUBLISH[publishAction];
  const label = environmentLabel(target.selected.customer, target.selected.environment);

  const gate = publishGate(target.selected.environment.type, publishAction, allowProdPublish());
  if (gate === "block") {
    noteRefused("notAllowedByExtension");
    await offerProdBlocked(verb);
    return;
  }
  if (stopForConflict(target, verb, deps)) return;
  await whilePublishing(target.uri.fsPath, async () => {
    if (!(await saveBeforePublish(target, verb))) return;
    if (gate === "confirm" && !(await confirmPublish(target, label, verb))) return;
    // Before the status check, because a new description changes the script.
    await deps.aiDescriptions.beforePublish(target.uri.fsPath);
    // The user can type while the AI model answers, and CPQ gets the text of the editor: save again, so both stay the same.
    if (!(await saveBeforePublish(target, verb))) return;
    if (!(await passDirtyCheck(target, label, deps))) return;
    // A download can have found a conflict while the questions were open. No need to ask CPQ then.
    if (stopForConflict(target, verb, deps)) return;
    // Before the script is read: what a download changes from now on is not in the text that is sent.
    const since = deps.versions.mark();
    const beforeSend = async ({ bmlText: bml, metaText: meta }: ScriptUpload): Promise<boolean> => {
      // Before the check of CPQ, because nothing may come between that check and the upload.
      await askAccessNow();
      if (isStopped()) return false;
      if (!(await checkBeforeSending(target, { bml, meta }, since, verb, deps)) || stopForConflict(target, verb, deps) || isStopped()) return false;
      if (deps.service.detect(target.uri.fsPath) === null) return true;
      try {
        await deps.versions.setSent(target.uri.fsPath, { bml, meta });
      } catch (error) {
        // It is only used when CPQ does not answer. Without it, the next check can ask about the user's own text.
        log(deps.output, "Could not store the text that is sent", error);
      }
      return true;
    };
    const accepted = await runServerAction(adminAction, copy, target, deps, { beforeSend });
    if (accepted !== null) void readBack(target, { bml: accepted.bmlText, meta: accepted.metaText }, deps.versions.mark(), deps);
  });
}
