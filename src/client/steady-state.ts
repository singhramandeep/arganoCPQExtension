// VS Code sends every change of an extension's global storage back to the extension a moment later. When a second change
// was made in between, the first one comes back over it, for all keys at once: reading then gives the old value, and
// writing another key stores it. This keeps what was written here steady until that moment is over.

import type * as vscode from "vscode";

export type State = Pick<vscode.Memento, "get" | "update">;

/** Much longer than VS Code needs (about 0.1 seconds). Afterwards changes from another window count again. */
const SETTLED_MS = 3000;

class SteadyState implements State {
  private readonly state: State;
  private readonly recent = new Map<string, { value: unknown; until: number }>();

  constructor(state: State) {
    this.state = state;
  }

  get<T>(key: string): T | undefined;
  get<T>(key: string, defaultValue: T): T;
  get<T>(key: string, defaultValue?: T): T | undefined {
    const written = this.recent.get(key);
    if (written === undefined || written.until < Date.now()) return this.state.get(key, defaultValue);
    return (written.value as T | undefined) ?? defaultValue;
  }

  async update(key: string, value: unknown): Promise<void> {
    this.recent.set(key, { value: structuredClone(value), until: Date.now() + SETTLED_MS });
    for (const [name, { until }] of this.recent) if (until < Date.now()) this.recent.delete(name);
    // The other recent ones too: one of them can be hidden by an older value just now.
    await Promise.all([...this.recent].map(([name, written]) => this.state.update(name, written.value)));
  }
}

const known = new WeakMap<State, State>();

/** The same object for the same storage, so that every part of the extension sees what another part wrote. */
export function steadyState(state: State): State {
  const steady = known.get(state) ?? new SteadyState(state);
  known.set(state, steady);
  return steady;
}
