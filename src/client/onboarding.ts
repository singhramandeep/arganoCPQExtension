// A dismissible, never-blocking setup prompt shown the first time a .bml file is active in a session.

import * as vscode from "vscode";
import type { EnvironmentService } from "./environment-service.ts";
import { log } from "./files.ts";
import { nextOnboardingStep } from "./onboarding-steps.ts";
import type { OnboardingState } from "./onboarding-steps.ts";

const DISMISSED_KEY = "argano.bml.onboardingDismissed";
const NOT_NOW = "Not now";
const NEVER = "Don't show again";

async function workspaceHas(glob: string): Promise<boolean> {
  return (await vscode.workspace.findFiles(glob, "**/node_modules/**", 1)).length > 0;
}

async function onboardingState(environments: EnvironmentService): Promise<OnboardingState> {
  return {
    hasEnvironment: environments.customers().some((c) => c.environments.length > 0),
    hasDownload: await workspaceHas("**/.bmlenv.json"),
    hasAttributes: await workspaceHas("**/metadata/*/attributes.json"),
  };
}

/** Offers each missing step in turn; stops when a step is declined or leaves the state unchanged. */
export async function runOnboarding(context: vscode.ExtensionContext, environments: EnvironmentService, output: vscode.OutputChannel, fromCommand: boolean): Promise<void> {
  try {
    let previous: string | undefined;
    for (let step = nextOnboardingStep(await onboardingState(environments)); step !== null; step = nextOnboardingStep(await onboardingState(environments))) {
      if (step.command === previous) return;
      const choice = await vscode.window.showInformationMessage(step.message, step.action, NOT_NOW, ...(fromCommand ? [] : [NEVER]));
      if (choice === NEVER) await context.globalState.update(DISMISSED_KEY, true);
      if (choice !== step.action) return;
      previous = step.command;
      await vscode.commands.executeCommand(step.command);
    }
    if (fromCommand) void vscode.window.showInformationMessage("Argano BML is set up: environment, code and attributes are in place.");
  } catch (error) {
    log(output, "Onboarding prompt failed", error);
  }
}

export function registerOnboarding(context: vscode.ExtensionContext, environments: EnvironmentService, output: vscode.OutputChannel): void {
  let shown = false;
  const maybeShow = (editor: vscode.TextEditor | undefined): void => {
    if (shown || editor?.document.languageId !== "bml" || context.globalState.get<boolean>(DISMISSED_KEY, false)) return;
    shown = true;
    void runOnboarding(context, environments, output, false);
  };
  context.subscriptions.push(
    vscode.commands.registerCommand("argano.bml.getStarted", () => runOnboarding(context, environments, output, true)),
    vscode.window.onDidChangeActiveTextEditor(maybeShow),
  );
  maybeShow(vscode.window.activeTextEditor);
}
