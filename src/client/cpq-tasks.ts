// Holds the CPQ tasks that the user fetched (in memory only) and the last Process deployments started here (in VS Code's own storage).

import * as vscode from "vscode";
import { deploymentKey, parseLastDeployments } from "../shared/commerce-operations.ts";
import type { LastDeployment } from "../shared/commerce-operations.ts";
import { groupTasks, TASKS_SHOWN } from "../shared/cpq-tasks.ts";
import type { CpqTask, TaskGroup } from "../shared/cpq-tasks.ts";
import type { Environment } from "../shared/environments.ts";
import { cpqRestBase } from "../shared/environments.ts";
import { steadyState } from "./steady-state.ts";
import type { State } from "./steady-state.ts";

const LAST_DEPLOYMENTS_KEY = "argano.bml.lastProcessDeployments";

export interface FetchedTasks {
  groups: TaskGroup[];
  fetchedAt: number;
  /** One of the two lists could not be read; the other one is shown. */
  problems: string[];
}

export interface TaskOwner {
  customer: string;
  environment: Environment;
}

/** A list belongs to the site it came from: after a change of the URL it is not shown any more. */
const keyOf = ({ customer, environment }: TaskOwner): string => JSON.stringify([customer, environment.name, cpqRestBase(environment), environment.username, environment.oauthClientId]);

export class CpqTaskStore implements vscode.Disposable {
  private readonly emitter = new vscode.EventEmitter<void>();
  private readonly fetched = new Map<string, FetchedTasks>();
  /** How many tasks are shown, per list and category; `TASKS_SHOWN` when missing. */
  private readonly shown = new Map<string, number>();
  private readonly state: State;
  readonly onDidChange = this.emitter.event;

  constructor(globalState: vscode.Memento) {
    this.state = steadyState(globalState);
  }

  tasksOf(owner: TaskOwner): FetchedTasks | undefined {
    return this.fetched.get(keyOf(owner));
  }

  setTasks(owner: TaskOwner, tasks: readonly CpqTask[], problems: string[]): void {
    this.fetched.set(keyOf(owner), { groups: groupTasks(tasks), fetchedAt: Date.now(), problems });
    this.emitter.fire();
  }

  shownCount(owner: TaskOwner, category: string): number {
    return this.shown.get(`${keyOf(owner)}|${category}`) ?? TASKS_SHOWN;
  }

  showMore(owner: TaskOwner, category: string): void {
    this.shown.set(`${keyOf(owner)}|${category}`, this.shownCount(owner, category) + TASKS_SHOWN);
    this.emitter.fire();
  }

  lastDeployment({ customer, environment }: TaskOwner, process: string): LastDeployment | undefined {
    return this.deployments()[deploymentKey(customer, environment, process)];
  }

  /** Only the newest deployment counts: a second one can start while an older one is watched or read. */
  async setLastDeployment(owner: TaskOwner, process: string, deployment: LastDeployment): Promise<void> {
    if ((this.lastDeployment(owner, process)?.startedAt ?? 0) > deployment.startedAt) return;
    await this.state.update(LAST_DEPLOYMENTS_KEY, { ...this.deployments(), [deploymentKey(owner.customer, owner.environment, process)]: deployment });
    this.emitter.fire();
  }

  dispose(): void {
    this.emitter.dispose();
  }

  private deployments(): Record<string, LastDeployment> {
    return parseLastDeployments(this.state.get(LAST_DEPLOYMENTS_KEY));
  }
}
