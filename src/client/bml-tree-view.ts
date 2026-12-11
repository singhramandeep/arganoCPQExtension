// Explorer Sidebar Tree View ("Argano CPQ"): Customers -> Environments -> Util / Commerce / Data Tables.

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import * as vscode from "vscode";
import { parseDataTablesJson } from "../shared/data-tables.ts";
import { dataTablesExplorerChildren } from "../shared/data-tables-explorer.ts";
import { environmentFolderName } from "../shared/environments.ts";
import type { EnvironmentService } from "./environment-service.ts";
import type { OpenDataTableArgs } from "./commands/open-data-table.ts";
import type { SelectedEnvironment } from "./commands/download.ts";

interface BmlTreeNode {
  kind: "customer" | "environment" | "group" | "script" | "dataTable" | "notFetched";
  label: string;
  description?: string;
  path?: string;
  customerName?: string;
  environmentName?: string;
  envPath?: string;
  groupKind?: "util" | "commerce" | "dataTables";
  tableName?: string;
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

function loadDataTablesFile(envPath: string) {
  const path = join(envPath, "metadata", "dataTables.json");
  if (!existsSync(path)) return null;
  try {
    return parseDataTablesJson(readFileSync(path, "utf8"));
  } catch {
    return null;
  }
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
    const leaf =
      node.kind === "script" || node.kind === "dataTable" || node.kind === "notFetched";
    const item = new vscode.TreeItem(
      node.label,
      leaf ? vscode.TreeItemCollapsibleState.None : vscode.TreeItemCollapsibleState.Collapsed,
    );
    item.description = node.description;
    if (node.kind === "customer") item.iconPath = new vscode.ThemeIcon("organization");
    else if (node.kind === "environment") item.iconPath = new vscode.ThemeIcon("server-environment");
    else if (node.kind === "group") {
      item.iconPath = new vscode.ThemeIcon(node.groupKind === "dataTables" ? "table" : "folder-library");
    } else if (node.kind === "script" && node.path !== undefined) {
      item.iconPath = new vscode.ThemeIcon("file-code");
      item.resourceUri = vscode.Uri.file(node.path);
      item.command = { title: "Open BML Script", command: "vscode.open", arguments: [vscode.Uri.file(node.path)] };
    } else if (node.kind === "dataTable" && node.envPath !== undefined && node.customerName !== undefined && node.environmentName !== undefined && node.tableName !== undefined) {
      item.iconPath = new vscode.ThemeIcon("symbol-ruler");
      const args: OpenDataTableArgs = {
        customer: node.customerName,
        environmentName: node.environmentName,
        envPath: node.envPath,
        tableName: node.tableName,
      };
      item.command = { title: "Open Data Table", command: "argano.bml.openDataTable", arguments: [args] };
    } else if (node.kind === "notFetched" && node.customerName !== undefined && node.environmentName !== undefined) {
      item.iconPath = new vscode.ThemeIcon("cloud-download");
      const selected = this.resolveSelected(node.customerName, node.environmentName);
      if (selected !== null) {
        item.command = {
          title: "Fetch Data Tables Metadata",
          command: "argano.bml.fetchDataTables",
          arguments: [selected],
        };
      }
    }
    return item;
  }

  private resolveSelected(customerName: string, environmentName: string): SelectedEnvironment | null {
    const customer = this.service.customers().find((c) => c.name === customerName);
    const environment = customer?.environments.find((e) => e.name === environmentName);
    if (customer === undefined || environment === undefined) return null;
    return { customer: customer.name, environment };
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
        customerName: customer.name,
        environmentName: e.name,
        envPath: workspace !== undefined ? join(workspace, environmentFolderName(customer.name), environmentFolderName(e.name)) : undefined,
      }));
    }
    if (element.kind === "environment" && element.envPath !== undefined) {
      return [
        {
          kind: "group",
          label: "Util Libraries",
          envPath: element.envPath,
          customerName: element.customerName,
          environmentName: element.environmentName,
          groupKind: "util",
        },
        {
          kind: "group",
          label: "Commerce Libraries",
          envPath: element.envPath,
          customerName: element.customerName,
          environmentName: element.environmentName,
          groupKind: "commerce",
        },
        {
          kind: "group",
          label: "Data Tables",
          envPath: element.envPath,
          customerName: element.customerName,
          environmentName: element.environmentName,
          groupKind: "dataTables",
        },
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
      if (element.groupKind === "commerce") {
        return listCommerceScripts(element.envPath).map((s) => ({
          kind: "script",
          label: s.label,
          description: s.description,
          path: s.path,
        }));
      }
      if (element.groupKind === "dataTables") {
        const children = dataTablesExplorerChildren(loadDataTablesFile(element.envPath));
        return children.map((child) => {
          if (child.kind === "not-fetched") {
            return {
              kind: "notFetched" as const,
              label: "Not fetched",
              description: "Fetch data tables metadata",
              customerName: element.customerName,
              environmentName: element.environmentName,
              envPath: element.envPath,
            };
          }
          return {
            kind: "dataTable" as const,
            label: child.name,
            tableName: child.name,
            customerName: element.customerName,
            environmentName: element.environmentName,
            envPath: element.envPath,
          };
        });
      }
    }
    return [];
  }
}
