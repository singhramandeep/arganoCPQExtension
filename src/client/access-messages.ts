// Messages of the administrator: a row in the CPQ Explorer for each, and one notification for an Important one, also when
// several windows are open.

import * as vscode from "vscode";
import { currentMessages, notificationText, openMessages } from "../shared/access-messages.ts";
import type { AccessMessage } from "../shared/service-contract.ts";
import type { AccessFolder } from "./access-folder.ts";
import type { AccessService } from "./access-service.ts";

const SHOW_MESSAGE = "Show Message";
const OPEN_LINK = "Open Link";

export interface AccessMessagesDeps {
  access: Pick<AccessService, "current" | "sync">;
  folder: Pick<AccessFolder, "claimMessage" | "markSeen" | "seenMessages" | "forgetMessages">;
  now: () => number;
  report: (message: string, error: unknown) => void;
}

export class AccessMessages implements vscode.Disposable {
  private readonly deps: AccessMessagesDeps;
  private readonly changed = new vscode.EventEmitter<void>();
  private shown = "";

  /** When the rows of the Explorer are different. */
  readonly onDidChange = this.changed.event;

  constructor(deps: AccessMessagesDeps) {
    this.deps = deps;
  }

  /** What was not seen yet. */
  open(): AccessMessage[] {
    return openMessages(this.all(), this.seenHere(), this.deps.now());
  }

  /** Every message that did not end, for My Access. */
  current(): AccessMessage[] {
    return currentMessages(this.all(), this.deps.now());
  }

  /** After each contact and each minute: another window can have shown a message, and a message can end. */
  refresh(): void {
    const { access } = this.deps.access.current;
    if (access !== null) this.attempt(() => this.deps.folder.forgetMessages(new Set(access.messages.map(({ id }) => id))));
    const open = this.open();
    for (const message of open) if (message.kind === "important") this.notify(message);
    const shown = open.map(({ id }) => id).join();
    if (shown === this.shown) return;
    this.shown = shown;
    this.changed.fire();
  }

  markSeen(ids: readonly string[]): void {
    const open = new Set(this.open().map(({ id }) => id));
    const isNew = ids.filter((id) => open.has(id));
    if (isNew.length === 0) return;
    this.attempt(() => isNew.forEach((id) => this.deps.folder.markSeen(id)));
    this.refresh();
    void this.deps.access.sync();
  }

  dispose(): void {
    this.changed.dispose();
  }

  private notify(message: AccessMessage): void {
    let isMine = false;
    this.attempt(() => (isMine = this.deps.folder.claimMessage(message.id)));
    if (!isMine) return;
    const { link } = message;
    void vscode.window.showInformationMessage(notificationText(message), SHOW_MESSAGE, ...(link === null ? [] : [OPEN_LINK])).then(async (choice) => {
      this.markSeen([message.id]);
      if (choice === SHOW_MESSAGE) await vscode.commands.executeCommand("argano.bml.showMyAccess");
      if (choice === OPEN_LINK && link !== null) await vscode.env.openExternal(vscode.Uri.parse(link, true));
    });
  }

  private all(): readonly AccessMessage[] {
    return this.deps.access.current.access?.messages ?? [];
  }

  private seenHere(): Set<string> {
    let seen: string[] = [];
    this.attempt(() => (seen = this.deps.folder.seenMessages()));
    return new Set(seen);
  }

  private attempt(run: () => unknown): void {
    try {
      run();
    } catch (error) {
      this.deps.report("The messages of the administrator could not be read or kept", error);
    }
  }
}
