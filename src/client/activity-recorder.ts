// Turns what happens in VS Code into activity events. It only listens: it never changes, stops or delays what the user does.

import * as vscode from "vscode";
import { actionEvent, aiEvent, assistantEvent, scriptOfPath, type ActionNotes, type EventPlace, type EventScript, type EventSource } from "../shared/activity.ts";
import type { Assistant } from "../shared/assistant-writes.ts";
import { workspaceScriptOf } from "../shared/open-workspace.ts";
import { isToolAction, usesActiveScript, type ActionId } from "../shared/permissions.ts";
import { hostOf, type ActivityEvent } from "../shared/service-contract.ts";
import type { ActivitySink, FinishedAction } from "./action-scope.ts";
import type { EnvironmentService } from "./environment-service.ts";
import { chosenTypeOf } from "./script-type-commands.ts";

export interface RecorderDeps {
  record: (event: ActivityEvent) => void;
  environments: EnvironmentService;
  source: EventSource;
  /** The user works now. */
  used: () => void;
  now: () => number;
}

export class ActivityRecorder implements ActivitySink {
  private readonly deps: RecorderDeps;

  constructor(deps: RecorderDeps) {
    this.deps = deps;
  }

  started(action: ActionId, notes: ActionNotes): void {
    if (action !== "autoValidate" && !isToolAction(action)) this.deps.used();
    // Read at the start: the command can open another file.
    const active = usesActiveScript(action) ? vscode.window.activeTextEditor?.document.uri : undefined;
    if (active?.scheme === "file") notes.path = active.fsPath.replace(/-meta\.json$/i, ".bml");
  }

  ended({ action, notes, startedAt, endedAt, thrown }: FinishedAction): void {
    const script = notes.path === undefined ? null : this.scriptOf(notes.path);
    this.deps.record(actionEvent({ action, startedAt, endedAt, ...notes.end(thrown), place: this.placeOf(notes), script }, this.deps.source));
  }

  generated(action: ActionId | "other", model: string): void {
    this.deps.record(aiEvent(action, model, this.deps.now(), this.deps.source));
  }

  assisted(assistant: Assistant, generations: number, lines: number): void {
    this.deps.record(assistantEvent(assistant, generations, lines, this.deps.now(), this.deps.source));
  }

  whereIs(path: string): { place: EventPlace | null; script: EventScript | null } {
    const detected = this.deps.environments.detect(path);
    const place = detected === null ? null : { url: detected.environment.url, customer: detected.customer.name, environment: detected.environment.name };
    return { place, script: this.scriptOf(path) };
  }

  private scriptOf(path: string): EventScript | null {
    const copy = workspaceScriptOf(path);
    return scriptOfPath(path, copy === null ? null : chosenTypeOf(copy));
  }

  /** The site that was asked decides. The names come from the settings: those of the script or the row, when they are of that site. */
  placeOf({ url, path, named }: ActionNotes): EventPlace | null {
    const { environments } = this.deps;
    const detected = path === undefined ? null : environments.detect(path);
    const chosen = named === undefined ? null : environments.findEnvironment(named.customer, named.environment);
    const known = [
      ...(chosen === null ? [] : [{ customer: chosen.customer, environment: chosen.environment }]),
      ...(detected === null ? [] : [{ customer: detected.customer.name, environment: detected.environment }]),
      ...(url === undefined ? [] : environments.customers().flatMap(({ name, environments: all }) => all.map((environment) => ({ customer: name, environment })))),
    ];
    const found = url === undefined ? known[0] : known.find(({ environment }) => hostOf(environment.url) === hostOf(url));
    if (found === undefined) return url === undefined ? null : { url, customer: null, environment: null };
    return { url: url ?? found.environment.url, customer: found.customer, environment: found.environment.name };
  }
}
