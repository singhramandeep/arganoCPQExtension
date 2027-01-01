// Asks an AI model for a library's description at its first Save or Deploy, when the user ticked that on the New Library page.
// The user picks the model and accepts the text. Whatever goes wrong, the user's own description stays and publishing goes on.

import { basename } from "node:path";
import * as vscode from "vscode";
import { buildDescriptionPrompt, descriptionConsentText, readDescriptionReply } from "../shared/ai-description.ts";
import { librarySummaryMode } from "../shared/library-directory.ts";
import { setHeaderDescription } from "../shared/library-header.ts";
import { parseMeta, serializeMeta } from "../shared/meta.ts";
import type { ScriptMeta } from "../shared/meta.ts";
import { parse } from "../shared/parser.ts";
import { normalizePath } from "../shared/pathing.ts";
import { estimateTokens } from "../shared/script-review-prompt.ts";
import { countLines } from "../shared/script-size.ts";
import { showWarningMessage } from "./dialogs.ts";
import { log, metaPathOf, readTextFile, replaceTextFile } from "./files.ts";
import { withElapsed } from "./progress.ts";
import { chooseModel, completeWithModel } from "./lm-models.ts";
import { trackMetadataSync } from "./metadata-sync.ts";
import { ensureDescriptionFile } from "./open-workspace.ts";
import { SCRIPT_REVIEW_MODEL_KEY, SCRIPT_REVIEW_SETTING } from "./script-review.ts";
import { writesAs } from "./script-writes.ts";

const PENDING_KEY = "argano.bml.aiDescriptionPending";
const USE = "Use This Description";

export class AiDescriptions {
  private readonly pending: vscode.Memento;
  private readonly models: vscode.Memento;
  private readonly output: vscode.OutputChannel;

  /** `pending`: this workspace's state. `models`: the state that remembers the last model. */
  constructor(pending: vscode.Memento, models: vscode.Memento, output: vscode.OutputChannel) {
    this.pending = pending;
    this.models = models;
    this.output = output;
  }

  private paths(): string[] {
    return this.pending.get<string[]>(PENDING_KEY, []);
  }

  async remember(codePath: string): Promise<void> {
    await this.pending.update(PENDING_KEY, [...new Set([...this.paths(), normalizePath(codePath)])]);
  }

  /** Runs once for each ticked script, just before its first Save or Deploy. Never throws. */
  async beforePublish(codePath: string): Promise<void> {
    const key = normalizePath(codePath);
    if (!this.paths().includes(key)) return;
    try {
      const code = await readTextFile(codePath);
      const metaText = await readTextFile(metaPathOf(codePath));
      const meta = metaText === null ? null : parseMeta(metaText).meta;
      // An empty script has nothing to describe yet.
      if (code === null || meta === null || parse(code).program.body.length === 0) return;
      await this.pending.update(PENDING_KEY, this.paths().filter((path) => path !== key));
      const description = await this.ask(basename(codePath), code, meta);
      if (description !== null) await this.apply(codePath, description);
    } catch (error) {
      log(this.output, `AI description for ${codePath} failed; the description stays as it is`, error);
      void showWarningMessage(`The AI description failed, so your own description stays: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  /** The button of a copy in the Open Workspace: asks now, also when nothing was ticked. */
  async describe(codePath: string): Promise<void> {
    try {
      await ensureDescriptionFile(codePath);
      const code = await readTextFile(codePath);
      const { meta } = parseMeta((await readTextFile(metaPathOf(codePath))) ?? "");
      if (code === null || meta === null) throw new Error("the script or its metadata file cannot be read");
      const description = await this.ask(basename(codePath), code, meta);
      if (description !== null) await this.apply(codePath, description);
    } catch (error) {
      log(this.output, `AI description for ${codePath} failed; the description stays as it is`, error);
      void showWarningMessage(`The AI description failed, so the description stays as it is: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  private async ask(fileName: string, code: string, meta: ScriptMeta): Promise<string | null> {
    const choice = await chooseModel({
      mode: librarySummaryMode(vscode.workspace.getConfiguration("argano.bml").inspect<string>(SCRIPT_REVIEW_SETTING)?.globalValue),
      subject: `AI description for ${fileName}`,
      fallback: "the description stays as it is",
      consentTitle: descriptionConsentText(fileName, countLines(code).total, estimateTokens(code)),
      settingName: SCRIPT_REVIEW_SETTING,
      declineLabel: "Keep my description",
      declineDetail: "Nothing is sent.",
      lastModelKey: SCRIPT_REVIEW_MODEL_KEY,
      state: this.models,
      output: this.output,
    });
    if (choice.model === null) return null;
    const { model } = choice;
    const reply = await withElapsed(
      { location: vscode.ProgressLocation.Notification, title: `Writing a description for ${fileName}...`, cancellable: true },
      async (_progress, token) => {
        const text = await completeWithModel(model, buildDescriptionPrompt({ varName: meta.variableName, description: meta.description, code }), token);
        return token.isCancellationRequested ? null : text;
      },
    );
    if (reply === null) return null;
    const description = readDescriptionReply(reply);
    if (description === null) throw new Error("the model sent no text");
    const detail = `${description}\n\nYour description: ${meta.description}`;
    const answer = await vscode.window.showInformationMessage(`Use this description for ${meta.variableName}?`, { modal: true, detail }, USE);
    return answer === USE ? description : null;
  }

  /** Changes both files and saves them, so the server receives the new text. */
  private async apply(codePath: string, description: string): Promise<void> {
    const code = await readTextFile(codePath);
    if (code !== null) {
      const updated = setHeaderDescription(code, description);
      if (updated !== code) await writesAs(codePath, "ai", () => replaceTextFile(codePath, updated));
    }
    await trackMetadataSync(codePath, async () => {
      const metaPath = metaPathOf(codePath);
      const { meta } = parseMeta((await readTextFile(metaPath)) ?? "");
      if (meta !== null) await replaceTextFile(metaPath, serializeMeta({ ...meta, description }));
    });
  }
}
