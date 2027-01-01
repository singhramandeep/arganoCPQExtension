// Answers the questions of access-gate.ts with the access of the person at this computer.

import * as vscode from "vscode";
import { refusalOf, type AccessRefusal, type AccessSite } from "../shared/access.ts";
import type { ActionNotes } from "../shared/activity.ts";
import { environmentLabel } from "../shared/environment-tags.ts";
import { hostOf } from "../shared/service-contract.ts";
import type { SavedAccess } from "./access-folder.ts";
import type { AccessGate, AccessQuestion } from "./access-gate.ts";
import { showWarningMessage } from "./dialogs.ts";
import type { EnvironmentService } from "./environment-service.ts";

export interface GuardDeps {
  access: { readonly current: SavedAccess } & Pick<AccessGate, "askNow" | "takeGeneration" | "returnGeneration">;
  environments: EnvironmentService;
  /** The address of the site that an action is about. */
  siteOf: (notes: ActionNotes) => string | undefined;
  version: string;
  now: () => number;
}

const CHECK_FOR_UPDATES = "Check for Updates";

export class AccessGuard implements AccessGate {
  private readonly deps: GuardDeps;

  constructor(deps: GuardDeps) {
    this.deps = deps;
  }

  refusalOf({ needs, does, url, isCounted }: AccessQuestion): AccessRefusal | null {
    const { access, version, now } = this.deps;
    return refusalOf({ ...access.current, version, now: now() }, { needs, does, isCounted, site: url === undefined ? null : this.site(url) });
  }

  siteOf(notes: ActionNotes): string | undefined {
    return this.deps.siteOf(notes);
  }

  tell({ reason, text }: AccessRefusal): void {
    const buttons = reason === "minimumVersion" ? [CHECK_FOR_UPDATES] : [];
    void showWarningMessage(text, ...buttons).then((choice) => {
      if (choice === CHECK_FOR_UPDATES) void vscode.commands.executeCommand("argano.bml.checkForUpdates");
    });
  }

  askNow(): Promise<void> {
    return this.deps.access.askNow();
  }

  takeGeneration(id: string): Promise<boolean> {
    return this.deps.access.takeGeneration(id);
  }

  returnGeneration(id: string): Promise<void> {
    return this.deps.access.returnGeneration(id);
  }

  /** The host decides, never a name. A site that is production in one place of the settings is production. */
  private site(url: string): AccessSite {
    const host = hostOf(url);
    const known = this.deps.environments
      .customers()
      .flatMap(({ name, environments }) => environments.map((environment) => ({ label: environmentLabel(name, environment), environment })))
      .filter(({ environment }) => (host === null ? environment.url === url : hostOf(environment.url) === host));
    return { url, label: known[0]?.label ?? host ?? url, isProduction: known.some(({ environment }) => environment.type === "prod") };
  }
}
