// "Compare Selected Scripts" and "Export as Zip" in the Explorer: for the selected rows of scripts, or for a folder of them.

import { dirname } from "node:path";
import * as vscode from "vscode";
import { placeTitle } from "../../shared/environment-tags.ts";
import { exportFoldersOf, LIBRARY_FOLDER, UTIL_LIBRARY } from "../../shared/all-code-tree.ts";
import { breather } from "../../shared/breathe.ts";
import { counted } from "../../shared/counted.ts";
import { workspaceScriptOf } from "../../shared/open-workspace.ts";
import { scriptTargetOf } from "../../shared/pathing.ts";
import { returnTextOf } from "../../shared/return-text.ts";
import { typeKey } from "../../shared/script-types.ts";
import { comparePlan, MAX_COMPARE, sameCodeMessage, titlesOf, zipPathsOf } from "../../shared/selected-scripts.ts";
import type { SelectedScript } from "../../shared/selected-scripts.ts";
import { createZip } from "../../shared/zip.ts";
import type { BmlTreeNode } from "../bml-tree-view.ts";
import { showErrorMessage, showQuickPick, showSaveDialog, showWarningMessage } from "../dialogs.ts";
import type { EnvironmentService } from "../environment-service.ts";
import { log } from "../files.ts";
import { withElapsed } from "../progress.ts";
import { searchResultUri } from "../script-details.ts";
import { readChosenTypes } from "../open-workspace.ts";
import { textAt } from "../workspace-target.ts";
import type { BmlSearches } from "./bml-search.ts";

interface Script extends SelectedScript {
  uri: vscode.Uri;
}

/** Where the last zip was saved, until the window is reloaded. */
let lastFolder: vscode.Uri | undefined;

export class SelectedScripts {
  private readonly service: EnvironmentService;
  private readonly searches: BmlSearches;
  private readonly childrenOf: (node: BmlTreeNode) => BmlTreeNode[];
  private readonly output: vscode.OutputChannel;

  constructor(service: EnvironmentService, searches: BmlSearches, childrenOf: (node: BmlTreeNode) => BmlTreeNode[], output: vscode.OutputChannel) {
    this.service = service;
    this.searches = searches;
    this.childrenOf = childrenOf;
    this.output = output;
  }

  /** The row that was right-clicked is the base. */
  async compare(node: BmlTreeNode | undefined, selected: readonly BmlTreeNode[] | undefined): Promise<void> {
    if (node === undefined) return;
    const scripts = [node, ...(selected ?? []).filter((row) => row !== node)].flatMap((row) => this.scriptOf(row) ?? []);
    await this.show(scripts);
  }

  /** The scripts of one type of a rule, with the first as the base. */
  async compareFolder(node: BmlTreeNode | undefined): Promise<void> {
    if (node === undefined) return;
    const scripts = this.childrenOf(node).flatMap((row) => {
      const script = this.scriptOf(row);
      return script === null ? [] : [{ row, script }];
    });
    if (scripts.length <= MAX_COMPARE) return this.show(scripts.map(({ script }) => script));
    const picked = await showQuickPick(
      scripts.map(({ row, script }) => ({ label: returnTextOf(script.code)?.label ?? row.label, description: `${row.label} · ${script.name}`, script })),
      { title: "Compare Scripts", placeHolder: `Select 2 to ${MAX_COMPARE} scripts. The first one is compared with the others.`, canPickMany: true },
    );
    if (picked !== undefined) await this.show(picked.map(({ script }) => script));
  }

  private async show(scripts: readonly Script[]): Promise<void> {
    const [base, ...others] = scripts;
    if (base === undefined || others.length === 0) return void vscode.window.showInformationMessage("Select two or more scripts to compare: hold Ctrl and click them, then right-click one of them.");
    if (scripts.length > MAX_COMPARE) return void showWarningMessage(`Select at most ${MAX_COMPARE} scripts to compare. You selected ${scripts.length}.`);
    const titles = new Map(titlesOf(scripts).map((title, i) => [scripts[i], title]));
    const titleOf = (script: Script): string => titles.get(script) ?? script.name;
    const { different, same } = comparePlan([base, ...others]);
    const message = sameCodeMessage(titleOf(base), same.map(titleOf), different.length);
    if (message !== null) void vscode.window.showInformationMessage(message);
    if (different.length === 1) await vscode.commands.executeCommand("vscode.diff", base.uri, different[0].uri, `${titleOf(base)} ↔ ${titleOf(different[0])}`);
    if (different.length > 1) await vscode.commands.executeCommand("vscode.changes", `${titleOf(base)} ↔ ${counted(different.length, "script")}`, different.map(({ uri }) => [uri, base.uri, uri]));
  }

  async exportZip(node: BmlTreeNode | undefined, selected: readonly BmlTreeNode[] | undefined): Promise<void> {
    if (node === undefined) return;
    const rows = this.scriptRows(selected === undefined || selected.length === 0 ? [node] : selected);
    if (rows.length === 0) return void vscode.window.showInformationMessage("There are no scripts here to export.");
    const name = `${rows.length === 1 ? "script" : "scripts"}-${new Date().toISOString().slice(0, 10)}.zip`;
    const target = await showSaveDialog({
      title: `Export ${counted(rows.length, "script")} as Zip`,
      filters: { Zip: ["zip"] },
      ...(lastFolder === undefined ? {} : { defaultUri: vscode.Uri.joinPath(lastFolder, name) }),
    });
    if (target === undefined) return;
    lastFolder = vscode.Uri.file(dirname(target.fsPath));
    try {
      const { count, missing } = await withElapsed({ location: vscode.ProgressLocation.Notification, title: `Exporting ${counted(rows.length, "script")}...` }, async () => {
        const pause = breather();
        const scripts: Script[] = [];
        for (const row of rows) {
          await pause();
          const script = this.scriptOf(row);
          if (script !== null) scripts.push(script);
        }
        const paths = zipPathsOf(scripts);
        const entries = scripts.map(({ code }, i) => ({ path: paths[i], data: Buffer.from(code, "utf8") }));
        await pause();
        await vscode.workspace.fs.writeFile(target, createZip(entries, { compress: true, utf8Names: true }));
        return { count: scripts.length, missing: rows.length - scripts.length };
      });
      const left = missing === 0 ? "" : ` ${counted(missing, "script")} could not be read.`;
      const open = "Show in Folder";
      const answer = await vscode.window.showInformationMessage(
        `Exported ${counted(count, "script")} to ${target.fsPath}.${left} The zip holds customer code, and the extension does not keep AI assistants from reading it.`,
        open,
      );
      if (answer === open) await vscode.commands.executeCommand("revealFileInOS", target);
    } catch (error) {
      log(this.output, "The export as zip failed", error);
      void showErrorMessage(`The zip could not be written: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  /** The rows of scripts in these rows and below them, each once. */
  private scriptRows(rows: readonly BmlTreeNode[]): BmlTreeNode[] {
    const found = new Map<string, BmlTreeNode>();
    const visit = (row: BmlTreeNode): void => {
      if (row.kind === "script" || row.kind === "allCodeScript" || row.kind === "openWorkspaceScript" || row.kind === "bmlSearchResult") {
        found.set(row.path?.toLowerCase() ?? JSON.stringify([row.customerName, row.environmentName, row.resultIndex]), row);
      } else if (row.kind !== "bmlSearchVersion") this.childrenOf(row).forEach(visit);
    };
    rows.forEach(visit);
    return [...found.values()];
  }

  /** Null for a row that is not a script, or one that is gone. */
  private scriptOf(row: BmlTreeNode): Script | null {
    if (row.kind === "bmlSearchResult") return this.resultOf(row);
    if (row.path === undefined || (row.kind !== "script" && row.kind !== "allCodeScript" && row.kind !== "openWorkspaceScript")) return null;
    const code = textAt(row.path);
    if (code === null) return null;
    const place = this.service.placeOf(row.path);
    const shared = { environment: place === null ? "" : `${place.customer} - ${placeTitle(place)}`, code, uri: vscode.Uri.file(row.path), ...(row.isNumbered === true && { number: row.label }) };
    const script = workspaceScriptOf(row.path);
    if (script !== null) {
      const chosen = script.area === "openWorkspace" ? (readChosenTypes(script.root).get(typeKey(script.segments)) ?? null) : null;
      return { ...shared, name: nameIn(script.segments), area: script.area === "openWorkspace" ? "Open Workspace" : "All Code", folders: exportFoldersOf(script.segments, chosen) };
    }
    const library = scriptTargetOf(row.path);
    const process = library?.process ?? null;
    const name = library?.varName ?? row.label.replace(/\.bml$/i, "");
    const title = process === null || place === null ? process : this.service.processTitle(place.customer, place.environment, process);
    return { ...shared, name, area: "Downloaded Libraries", folders: title === null ? [UTIL_LIBRARY] : ["Commerce", title, LIBRARY_FOLDER] };
  }

  /** The version that a click on the row opens. */
  private resultOf({ customerName, environmentName, resultIndex, side, localVersion }: BmlTreeNode): Script | null {
    if (customerName === undefined || environmentName === undefined || resultIndex === undefined) return null;
    const found = this.searches.scriptOf(customerName, environmentName, resultIndex);
    if (found === null) return null;
    const { root, result } = found;
    const localPath = side === "local" ? localVersion?.path : undefined;
    const localCode = localPath === undefined ? null : textAt(localPath);
    return {
      name: nameIn(result.segments),
      environment: `${customerName} - ${this.service.titleOf(customerName, environmentName)}`,
      area: "BML Search",
      folders: exportFoldersOf(result.segments),
      code: localCode ?? result.code,
      uri: localPath !== undefined && localCode !== null ? vscode.Uri.file(localPath) : searchResultUri(root, result),
    };
  }
}

const nameIn = (segments: readonly string[]): string => (segments[segments.length - 1] ?? "").replace(/\.bml$/i, "");
