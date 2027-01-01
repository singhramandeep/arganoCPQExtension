// Tells the user about a new version of the extension and installs it after a click (ADR 0018).

import { rmSync } from "node:fs";
import { access, mkdir, mkdtemp, readFile, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import * as vscode from "vscode";
import {
  PRODUCT, RELEASES_URL, availableText, claimNames, editorOf, fileProblem, installedAfter, installedText, isCheckDue, isLeftover, nothingNewText, releaseUrl, updateState, versionOfFolder, vsixName,
} from "../shared/update-check.ts";
import { compareVersions } from "../shared/versions.ts";
import type { UpdateState } from "../shared/update-check.ts";
import { showWarningMessage } from "./dialogs.ts";
import { log } from "./files.ts";
import { withElapsed } from "./progress.ts";
import { registerCommand } from "./register-command.ts";
import { openInBrowser, openUpdatePage } from "./update-page.ts";
import { githubReleases } from "./update-source.ts";
import type { UpdateSource } from "./update-source.ts";

export const AUTOMATIC_CHECK = "argano.bml.updates.checkAutomatically";
const INSTALL = "Install Update";
const WHAT_CHANGED = "What Changed";
const RELOAD = "Reload Window";
const LATER = "Later";
const SEE_RELEASES = "See All Releases";

/** How often a window looks whether a day has passed. One timer of a day is not reliable on a computer that sleeps. */
const LOOK_EVERY_MS = 60 * 60_000;

export interface UpdateNoticeParts {
  source: UpdateSource;
  /** The version that runs in this window. */
  running: string;
  /** When this window started the extension. */
  startedAt: number;
  now: () => number;
  /** Where the editor keeps the installed extensions. */
  extensions: string;
  /** The folder for downloads and claims. */
  storage: string;
  isAutomatic: () => boolean;
  output: vscode.OutputChannel;
}

const reasonOf = (error: unknown): string => (error instanceof Error ? error.message : String(error)).replace(/\s*[\r\n]+\s*/g, " ").replace(/\.$/, "");

const exists = (path: string): Promise<boolean> => access(path).then(() => true, () => false);

export class UpdateNotice {
  private readonly parts: UpdateNoticeParts;
  private lastAttempt: number | null = null;
  private isInstalling = false;
  /** The file that says this window shows the message. */
  private ownClaim: string | null = null;
  /** Installed by this window. Its folder can be older than the window, when another profile had this version already. */
  private installedHere: string | null = null;

  constructor(parts: UpdateNoticeParts) {
    this.parts = parts;
  }

  /** At the start, once an hour and after a change of the setting: looks when a day has passed, and says nothing when it fails. */
  async checkWhenDue(): Promise<void> {
    const { isAutomatic, now, output } = this.parts;
    if (!isAutomatic() || !isCheckDue(this.lastAttempt, now())) return;
    this.lastAttempt = now();
    try {
      const state = await this.look();
      if ((state.kind === "available" || state.kind === "reload") && (await this.claim(state.version))) await this.show(state);
    } catch (error) {
      output.appendLine(`Could not check for updates: ${reasonOf(error)}`);
    }
  }

  /** The command: it always answers. */
  async checkNow(): Promise<void> {
    let state: UpdateState & { newest: string };
    try {
      state = await withElapsed({ location: vscode.ProgressLocation.Window, title: "Checking for updates" }, () => this.look());
    } catch (error) {
      if ((await showWarningMessage(`Could not check for updates: ${reasonOf(error)}.`, SEE_RELEASES)) === SEE_RELEASES) await openInBrowser(RELEASES_URL);
      return;
    }
    if (state.kind === "available" || state.kind === "reload") await this.show(state);
    else void vscode.window.showInformationMessage(nothingNewText(state.kind, this.parts.running, state.newest));
  }

  /** The window closes: after a reload it may show the message again at once. Not async, because VS Code does not wait. */
  dispose(): void {
    if (this.ownClaim !== null) rmSync(this.ownClaim, { force: true });
  }

  /** Removes old claims and the files of versions that are not newer than this one. */
  async cleanUp(): Promise<void> {
    const { storage, running, now } = this.parts;
    const names = await readdir(storage).catch(() => []);
    await Promise.all(names.filter((name) => isLeftover(name, running, now())).map((name) => rm(join(storage, name), { recursive: true, force: true })));
  }

  private async look(): Promise<UpdateState & { newest: string }> {
    const newest = await this.parts.source.newestVersion();
    return { ...updateState({ running: this.parts.running, newest, installedLater: await this.installedLater() }), newest };
  }

  private async installedLater(): Promise<string | null> {
    const { extensions, startedAt } = this.parts;
    const names = (await readdir(extensions).catch(() => [])).filter((name) => versionOfFolder(name) !== null);
    const folders = await Promise.all(
      names.map(async (name) => {
        const createdAt = (await this.isInstalled(name)) ? await stat(join(extensions, name)).then((s) => s.birthtimeMs, () => 0) : 0;
        return { name, createdAt };
      }),
    );
    const found = [installedAfter(folders, startedAt), this.installedHere].filter((version) => version !== null);
    return found.sort(compareVersions).at(-1) ?? null;
  }

  private async isInstalled(folder: string): Promise<boolean> {
    try {
      JSON.parse(await readFile(join(this.parts.extensions, folder, "package.json"), "utf8"));
      return true;
    } catch {
      return false;
    }
  }

  /** Whether this window shows the message. `globalState` cannot decide it: its values reach other windows too late. */
  private async claim(version: string): Promise<boolean> {
    const { storage, now } = this.parts;
    const { own, before } = claimNames(version, now());
    if (await exists(join(storage, before))) return false;
    try {
      await mkdir(storage, { recursive: true });
      await writeFile(join(storage, own), "", { flag: "wx" });
      this.ownClaim = join(storage, own);
      return true;
    } catch (error) {
      // Two messages are better than none.
      return (error as NodeJS.ErrnoException).code !== "EEXIST";
    }
  }

  private async show({ kind, version }: { kind: "reload" | "available"; version: string }): Promise<void> {
    if (kind === "reload") return this.offerReload(version);
    let choice: string | undefined;
    do {
      choice = await vscode.window.showInformationMessage(availableText(version, this.parts.running), INSTALL, WHAT_CHANGED, LATER);
      if (choice === WHAT_CHANGED) await openInBrowser(releaseUrl(version));
    } while (choice === WHAT_CHANGED);
    if (choice === INSTALL) await this.install(version);
  }

  private async offerReload(version: string): Promise<void> {
    if ((await vscode.window.showInformationMessage(installedText(version), RELOAD, LATER)) === RELOAD) await vscode.commands.executeCommand("workbench.action.reloadWindow");
  }

  private async install(version: string): Promise<void> {
    if (this.isInstalling) return;
    this.isInstalling = true;
    let isDone: boolean;
    try {
      isDone = await this.downloadAndInstall(version);
    } finally {
      this.isInstalling = false;
    }
    if (isDone) await this.offerReload(version);
  }

  /** False when it was cancelled, or when it failed and the page is open. */
  private async downloadAndInstall(version: string): Promise<boolean> {
    let file: string | null = null;
    try {
      file = await this.download(version);
      if (file === null) return false;
      const uri = vscode.Uri.file(file);
      // Without Cancel: nothing can stop the editor once it installs. This command is not in the documentation of
      // VS Code, so any problem leads to the page, never to a second try.
      await withElapsed({ location: vscode.ProgressLocation.Notification, title: `Installing version ${version}` }, () => vscode.commands.executeCommand("workbench.extensions.installExtension", uri));
      if (!(await this.hasFolderOf(version))) throw new Error(`${editorOf(vscode.env.appName).name} did not install the file`);
    } catch (error) {
      log(this.parts.output, `Could not install version ${version}`, error);
      openUpdatePage({ version, reason: reasonOf(error), file });
      return false;
    }
    this.installedHere = version;
    await rm(dirname(file), { recursive: true, force: true }).catch((error: unknown) => log(this.parts.output, "Could not delete the downloaded file", error));
    return true;
  }

  private async hasFolderOf(version: string): Promise<boolean> {
    const names = await readdir(this.parts.extensions).catch(() => []);
    const folder = names.find((name) => versionOfFolder(name) === version);
    return folder !== undefined && this.isInstalled(folder);
  }

  /** The path of the checked file, or null when the user cancelled. */
  private download(version: string): Thenable<string | null> {
    return withElapsed({ location: vscode.ProgressLocation.Notification, title: `Downloading version ${version}`, cancellable: true }, async (_progress, token) => {
      const cancel = new AbortController();
      token.onCancellationRequested(() => cancel.abort());
      const { source, storage } = this.parts;
      let folder: string | null = null;
      try {
        const checksum = await source.checksumOf(version, cancel.signal);
        const bytes = await source.download(version, cancel.signal);
        const problem = fileProblem(bytes, checksum, version);
        if (problem !== null) throw new Error(problem);
        await mkdir(storage, { recursive: true });
        // A folder for each download: another window that installs the same version deletes only its own file.
        folder = await mkdtemp(join(storage, `${version}-`));
        const file = join(folder, vsixName(version));
        await writeFile(`${file}.part`, bytes);
        await rename(`${file}.part`, file);
        cancel.signal.throwIfAborted();
        return file;
      } catch (error) {
        if (folder !== null) await rm(folder, { recursive: true, force: true });
        if (cancel.signal.aborted) return null;
        throw error;
      }
    });
  }
}

export function registerUpdates(context: vscode.ExtensionContext, output: vscode.OutputChannel): void {
  const notice = new UpdateNotice({
    source: githubReleases(),
    running: String((context.extension.packageJSON as { version?: string }).version),
    startedAt: Date.now(),
    now: Date.now,
    extensions: dirname(context.extensionPath),
    storage: join(context.globalStorageUri.fsPath, "updates"),
    isAutomatic: () => vscode.workspace.getConfiguration().get(AUTOMATIC_CHECK, true),
    output,
  });
  const failed = (error: unknown): void => log(output, `${PRODUCT} could not look for updates`, error);
  context.subscriptions.push(notice, registerCommand("argano.bml.checkForUpdates", () => notice.checkNow()));
  notice.cleanUp().catch(failed);
  // While the extension is developed or tested, only the command calls GitHub.
  if (context.extensionMode !== vscode.ExtensionMode.Production) return;
  const check = (): void => void notice.checkWhenDue().catch(failed);
  const timer = setInterval(check, LOOK_EVERY_MS);
  context.subscriptions.push(
    { dispose: () => clearInterval(timer) },
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration(AUTOMATIC_CHECK)) check();
    }),
  );
  check();
}
