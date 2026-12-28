// The saved searches of each customer, in VS Code's own storage. They can hold customer details, so they never go to
// settings.json, the workspace or a log.

import { randomUUID } from "node:crypto";
import * as vscode from "vscode";
import { parseSavedSearches, sameName } from "../shared/saved-searches.ts";
import type { SavedSearch, SearchDraft } from "../shared/saved-searches.ts";

const KEY = "argano.bml.savedSearches";

type State = Pick<vscode.Memento, "get" | "update">;

export class SavedSearches implements vscode.Disposable {
  private readonly state: State;
  private readonly changed = new vscode.EventEmitter<void>();
  readonly onDidChange = this.changed.event;

  constructor(state: State) {
    this.state = state;
  }

  private all(): Readonly<Record<string, unknown>> {
    return this.state.get<Record<string, unknown>>(KEY) ?? {};
  }

  /** By name. */
  of(customer: string): SavedSearch[] {
    return parseSavedSearches(this.all()[customer]).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  }

  find(customer: string, id: unknown): SavedSearch | undefined {
    return this.of(customer).find((search) => search.id === id);
  }

  named(customer: string, name: string): SavedSearch | undefined {
    return this.of(customer).find((search) => sameName(search.name, name));
  }

  /** Without `id` it is a new one. */
  async save(customer: string, draft: SearchDraft, id: string = randomUUID()): Promise<SavedSearch> {
    const saved: SavedSearch = { ...draft, id };
    await this.write(customer, [...this.of(customer).filter((search) => search.id !== id), saved]);
    return saved;
  }

  async delete(customer: string, id: string): Promise<void> {
    await this.write(customer, this.of(customer).filter((search) => search.id !== id));
  }

  /** With the customer itself. */
  async forget(customer: string): Promise<void> {
    if (customer in this.all()) await this.write(customer, []);
  }

  private async write(customer: string, searches: readonly SavedSearch[]): Promise<void> {
    const { [customer]: _, ...others } = this.all();
    await this.state.update(KEY, searches.length === 0 ? others : { ...others, [customer]: searches });
    this.changed.fire();
  }

  dispose(): void {
    this.changed.dispose();
  }
}
