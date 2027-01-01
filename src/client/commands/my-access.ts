// "BML: Show My Access" - one tab with the access, messages and recorded activity of this person. It works without a
// connection: then only the activity is missing.

import { randomBytes } from "node:crypto";
import * as vscode from "vscode";
import type { ActionTitles } from "../../shared/activity-words.ts";
import { environmentLabel } from "../../shared/environment-tags.ts";
import { contactText, limitRows, permissionRows, placeRows } from "../../shared/my-access.ts";
import type { MyActivityResponse } from "../../shared/service-contract.ts";
import type { AccessParts } from "../access-service.ts";
import { onPage } from "../action-scope.ts";
import type { EnvironmentService } from "../environment-service.ts";
import { registerCommand } from "../register-command.ts";
import { myAccessHtml } from "../webviews/my-access-html.ts";
import { PAGE_OPTIONS } from "../webviews/options.ts";

const DAYS = 30;
const PREFIX = "argano.bml.";

interface PageMessage {
  type?: unknown;
  name?: unknown;
  email?: unknown;
}

function titlesOf(context: vscode.ExtensionContext): ActionTitles {
  const { contributes } = context.extension.packageJSON as { contributes: { commands: { command: string; title: string }[] } };
  return Object.fromEntries(contributes.commands.map(({ command, title }) => [command.slice(PREFIX.length), title]));
}

export function registerMyAccess(context: vscode.ExtensionContext, environments: EnvironmentService, parts: AccessParts | undefined): void {
  let open: { panel: vscode.WebviewPanel; load: () => Promise<void> } | undefined;

  const show = async (): Promise<void> => {
    if (parts === undefined) return void vscode.window.showInformationMessage("This version has no access service: everything is allowed, and nothing is recorded.");
    if (open !== undefined) {
      open.panel.reveal();
      return open.load();
    }
    const { service, folder, messages, computer } = parts;
    const titles = titlesOf(context);
    const panel = vscode.window.createWebviewPanel("argano.bml.myAccess", "My Access", vscode.ViewColumn.Active, PAGE_OPTIONS);
    let activity: MyActivityResponse | "loading" | "failed" = "loading";
    let isEditing = false;
    let isClosed = false;

    const draw = (): void => {
      // The fields keep what the person types; the page is drawn again after Save or Cancel.
      if (isClosed || isEditing) return;
      const state = { ...service.current, version: computer.extensionVersion, now: Date.now() };
      const places = environments.customers().flatMap(({ name, environments: all }) =>
        all.map((environment) => ({ label: environmentLabel(name, environment), url: environment.url, isProduction: environment.type === "prod", mode: environment.mode })));
      const shown = messages.current();
      panel.webview.html = myAccessHtml({
        person: folder.person(),
        machineName: computer.machineName,
        contact: contactText(state),
        isDifferentKey: state.access?.differentKey === true,
        places: placeRows(state, places),
        permissions: permissionRows(state),
        limits: limitRows(state),
        messages: shown,
        activity,
        titles,
        nonce: randomBytes(16).toString("hex"),
        cspSource: panel.webview.cspSource,
      });
      messages.markSeen(shown.map(({ id }) => id));
    };
    const load = async (): Promise<void> => {
      await service.sync();
      const to = Date.now();
      activity = await service.myActivity(new Date(to - DAYS * 24 * 60 * 60_000), new Date(to)).catch(() => "failed" as const);
      draw();
    };
    open = { panel, load };
    const changes = [messages.onDidChange(draw), service.onDidChange(draw), vscode.workspace.onDidChangeConfiguration((event) => event.affectsConfiguration("argano.bml.customers") && draw())];
    panel.onDidDispose(() => {
      isClosed = true;
      open = undefined;
      changes.forEach((change) => change.dispose());
    });
    panel.webview.onDidReceiveMessage(
      onPage("myAccess", async ({ type, name, email }: PageMessage) => {
        if (type === "edit") isEditing = true;
        else if (type === "cancel") {
          isEditing = false;
          draw();
        } else if (type === "refresh") await load();
        else if (type === "savePerson" && typeof name === "string" && typeof email === "string") {
          folder.savePerson({ name: name.trim().slice(0, 200), email: email.trim().slice(0, 254) });
          isEditing = false;
          draw();
          await load();
        }
      }),
    );
    draw();
    await load();
  };

  context.subscriptions.push(registerCommand("argano.bml.showMyAccess", show), { dispose: () => open?.panel.dispose() });
}
