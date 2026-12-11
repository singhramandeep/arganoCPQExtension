// Explorer Sidebar Tree View ("Argano BML"): Customers -> Environments -> Util / Commerce Libraries.

import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import * as vscode from "vscode";
import { environmentFolderName } from "../shared/environments.ts";
import type { EnvironmentService } from "./environment-service.ts";

interface BmlTreeNode {
  kind: "customer" | "environment" | "group" | "script";
  label: string;
  description?: string;
  path?: string;
  customerName?: string;
  envPath?: string;
  groupKind?: "util" | "commerce";
}

function listBmlScripts(dir: string): { label: string; path: string }[] {
  if (!existsSync(dir)) return [];
  const results: { label: string; path: string }[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const bmlPath = join(dir, entry.name, `${entry.name}.bml`);
    if (existsSync(bmlPath)) results.push({ label: entry.name, path: bmlPath });
  }
  return results.sort((a, b) => a.label.localeCompare(b.label));
}

function listCommerceScripts(envRoot: string): { label: string; description: string; path: string }[] {
  const procBase = join(envRoot, "commerceAndDocuments", "processDefinition");
  if (!existsSync(procBase)) return [];
  const results: { label: string; description: string; path: string }[] = [];
  for (const proc of readdirSync(procBase, { withFileTypes: true })) {
    if (!proc.isDirectory()) continue;
    const libDir = join(procBase, proc.name, "transaction", "libraries");
    for (const s of listBmlScripts(libDir)) {
      results.push({ label: s.label, description: proc.name, path: s.path });
    }
  }
  return results.sort((a, b) => a.label.localeCompare(b.label));
}

export class BmlTreeDataProvider implements vscode.TreeDataProvider<BmlTreeNode> {
  private readonly emitter = new vscode.EventEmitter<BmlTreeNode | undefined>();
  private readonly service: EnvironmentService;
  readonly onDidChangeTreeData = this.emitter.event;

  constructor(service: EnvironmentService) {
    this.service = service;
  }

  refresh(): void {
    this.emitter.fire(undefined);
  }

  getTreeItem(node: BmlTreeNode): vscode.TreeItem {
    const collapsible = node.kind === "script" ? vscode.TreeItemCollapsibleState.None : vscode.TreeItemCollapsibleState.Collapsed;
    const item = new vscode.TreeItem(node.label, collapsible);
    item.description = node.description;
    if (node.kind === "customer") item.iconPath = new vscode.ThemeIcon("organization");
    else if (node.kind === "environment") item.iconPath = new vscode.ThemeIcon("server-environment");
    else if (node.kind === "group") item.iconPath = new vscode.ThemeIcon("folder-library");
    else if (node.kind === "script" && node.path !== undefined) {
      item.iconPath = new vscode.ThemeIcon("file-code");
      item.resourceUri = vscode.Uri.file(node.path);
      item.command = { title: "Open BML Script", command: "vscode.open", arguments: [vscode.Uri.file(node.path)] };
    }
    return item;
  }

  getChildren(element?: BmlTreeNode): BmlTreeNode[] {
    const workspace = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
    if (element === undefined) {
      return this.service.customers().map((c) => ({
        kind: "customer",
        label: c.name,
        description: `${c.environments.length} env${c.environments.length === 1 ? "" : "s"}`,
        customerName: c.name,
      }));
    }
    if (element.kind === "customer" && element.customerName !== undefined) {
      const customer = this.service.customers().find((c) => c.name === element.customerName);
      if (customer === undefined) return [];
      return customer.environments.map((e) => ({
        kind: "environment",
        label: e.name,
        description: e.type === "prod" ? "PROD" : e.type,
        envPath: workspace !== undefined ? join(workspace, environmentFolderName(customer.name), environmentFolderName(e.name)) : undefined,
      }));
    }
    if (element.kind === "environment" && element.envPath !== undefined) {
      return [
        { kind: "group", label: "Util Libraries", envPath: element.envPath, groupKind: "util" },
        { kind: "group", label: "Commerce Libraries", envPath: element.envPath, groupKind: "commerce" },
      ];
    }
    if (element.kind === "group" && element.envPath !== undefined) {
      if (element.groupKind === "util") {
        return listBmlScripts(join(element.envPath, "developerTools", "bmlLibrary")).map((s) => ({
          kind: "script",
          label: s.label,
          path: s.path,
        }));
      }
      return listCommerceScripts(element.envPath).map((s) => ({
        kind: "script",
        label: s.label,
        description: s.description,
        path: s.path,
      }));
    }
    return [];
  }
}
