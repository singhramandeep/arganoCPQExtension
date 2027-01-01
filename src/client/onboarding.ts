// Install / update Welcome & What's New webview plus dismissible setup prompt.

import { randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import * as vscode from "vscode";
import { classifyLaunch, extractChangelogSince } from "../shared/onboarding-release.ts";
import { RELEASES_URL, REPO_URL } from "../shared/update-check.ts";
import type { EnvironmentService } from "./environment-service.ts";
import { hasEnvironmentFolder } from "./explorer-guide.ts";
import { log } from "./files.ts";
import { loadGuides } from "./guide-files.ts";
import { nextOnboardingStep } from "./onboarding-steps.ts";
import type { OnboardingState } from "./onboarding-steps.ts";
import { registerCommand } from "./register-command.ts";
import { welcomePageHtml } from "./webviews/welcome-html.ts";
import { PAGE_OPTIONS } from "./webviews/options.ts";

const DISMISSED_KEY = "argano.bml.onboardingDismissed";
const LAST_VERSION_KEY = "argano.bml.lastSeenVersion";
const NOT_NOW = "Not now";
const NEVER = "Don't show again";

async function workspaceHas(glob: string): Promise<boolean> {
  return (await vscode.workspace.findFiles(glob, "**/node_modules/**", 1)).length > 0;
}

async function onboardingState(environments: EnvironmentService): Promise<OnboardingState> {
  return {
    hasEnvironment: environments.customers().some((c) => c.environments.length > 0),
    hasDownload: hasEnvironmentFolder(environments),
    hasSystemAttributes: await workspaceHas("**/metadata/system-attributes.json"),
    hasAttributes: (await vscode.workspace.findFiles("**/metadata/*/attributes.json", "**/node_modules/**", 200)).some((uri) => !environments.isUnselected(uri.fsPath)),
  };
}

function showWelcomePanel(
  context: vscode.ExtensionContext,
  mode: "install" | "update",
  currentVersion: string,
  lastSeenVersion: string,
  output: vscode.OutputChannel,
): void {
  try {
    const changelogPath = ["CHANGELOG.md", "changelog.md"]
      .map((name) => context.asAbsolutePath(name))
      .find((p) => existsSync(p));
    const changelog = changelogPath ? readFileSync(changelogPath, "utf8") : "";
    const sections = mode === "update" ? extractChangelogSince(changelog, lastSeenVersion) : [];
    const title = mode === "install" ? "Welcome to Oracle CPQ BML Workbench" : `What's New in Oracle CPQ BML Workbench v${currentVersion}`;
    const panel = vscode.window.createWebviewPanel("argano.bml.welcome", title, vscode.ViewColumn.Active, PAGE_OPTIONS);
    panel.webview.html = welcomePageHtml({
      mode,
      currentVersion,
      sections,
      guides: loadGuides(context.asAbsolutePath("resources")).guides,
      repoUrl: REPO_URL,
      nonce: randomBytes(16).toString("hex"),
      cspSource: panel.webview.cspSource,
    });
    panel.webview.onDidReceiveMessage((msg: { type?: string }) => {
      if (msg?.type === "manageEnvironments") void vscode.commands.executeCommand("argano.bml.manageEnvironments");
      if (msg?.type === "openExplorer") void vscode.commands.executeCommand("argano.bml.openExplorer");
      if (msg?.type === "openRepo") void vscode.env.openExternal(vscode.Uri.parse(REPO_URL));
      if (msg?.type === "openReleases") void vscode.env.openExternal(vscode.Uri.parse(RELEASES_URL));
    });
  } catch (error) {
    log(output, "Could not open Welcome / What's New panel", error);
  }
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
    if (fromCommand) void vscode.window.showInformationMessage("Oracle CPQ BML Workbench is set up: environment, code and attributes are in place.");
  } catch (error) {
    log(output, "Onboarding prompt failed", error);
  }
}

export function registerOnboarding(context: vscode.ExtensionContext, environments: EnvironmentService, output: vscode.OutputChannel): void {
  const currentVersion = String((context.extension.packageJSON as { version?: string }).version ?? "");
  const lastSeenVersion = context.globalState.get<string>(LAST_VERSION_KEY);
  const launch = currentVersion ? classifyLaunch(lastSeenVersion, currentVersion) : "none";
  if (launch === "install" || launch === "update") {
    void context.globalState.update(LAST_VERSION_KEY, currentVersion);
    showWelcomePanel(context, launch, currentVersion, lastSeenVersion ?? "", output);
  }

  let shown = false;
  const maybeShow = (editor: vscode.TextEditor | undefined): void => {
    if (shown || editor?.document.languageId !== "bml" || context.globalState.get<boolean>(DISMISSED_KEY, false)) return;
    shown = true;
    void runOnboarding(context, environments, output, false);
  };
  context.subscriptions.push(
    registerCommand("argano.bml.getStarted", () => {
      showWelcomePanel(context, "install", currentVersion, "", output);
      void runOnboarding(context, environments, output, true);
    }),
    vscode.window.onDidChangeActiveTextEditor(maybeShow),
  );
  maybeShow(vscode.window.activeTextEditor);
}
