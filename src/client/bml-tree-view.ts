// Explorer Sidebar Tree View ("Argano CPQ"): Customers -> Environments -> Util / Commerce / Data Tables.

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import * as vscode from "vscode";
import {
  dataTablesExplorerChildren,
  dataTablesMetadataStatus,
} from "../shared/data-tables-explorer.ts";
import { environmentFolderName } from "../shared/environments.ts";
import type { EnvironmentService } from "./environment-service.ts";
import { log } from "./files.ts";
import type { OpenDataTableArgs } from "./commands/open-data-table.ts";

interface BmlTreeNode {
  kind: "customer" | "environment" | "group" | "script" | "dataTable" | "notFetched" | "invalidDataTables";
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

function loadDataTablesStatus(envPath: string, output: vscode.OutputChannel) {
  const path = join(envPath, "metadata", "dataTables.json");
  if (!existsSync(path)) return dataTablesMetadataStatus(null);
  try {
    return dataTablesMetadataStatus(readFileSync(path, "utf8"));
  } catch (error) {
    log(output, `Could not read ${path}`, error);
    return dataTablesMetadataStatus("{");
  }
}

function fetchDataTablesCommandArgs(
  service: EnvironmentService,
  customerName: string | undefined,
  environmentName: string | undefined,
) {
  if (customerName === undefined || environmentName === undefined) return undefined;
  const selected = service.findEnvironment(customerName, environmentName);
  return selected === null
    ? undefined
    : { title: "Fetch Data Tables Metadata", command: "argano.bml.fetchDataTables", arguments: [selected] };
}

export class BmlTreeDataProvider implements vscode.TreeDataProvider<BmlTreeNode> {
  private readonly emitter = new vscode.EventEmitter<BmlTreeNode | undefined>();
  private readonly service: EnvironmentService;
  private readonly output: vscode.OutputChannel;
  readonly onDidChangeTreeData = this.emitter.event;

  constructor(service: EnvironmentService, output: vscode.OutputChannel) {
    this.service = service;
    this.output = output;
  }

  refresh(): void {
    this.emitter.fire(undefined);
  }

  getTreeItem(node: BmlTreeNode): vscode.TreeItem {
    const leaf =
      node.kind === "script" ||
      node.kind === "dataTable" ||
      node.kind === "notFetched" ||
      node.kind === "invalidDataTables";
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
    } else if (node.kind === "notFetched" || node.kind === "invalidDataTables") {
      item.iconPath = new vscode.ThemeIcon(node.kind === "invalidDataTables" ? "warning" : "cloud-download");
      item.command = fetchDataTablesCommandArgs(this.service, node.customerName, node.environmentName);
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
        const children = dataTablesExplorerChildren(loadDataTablesStatus(element.envPath, this.output));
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
          if (child.kind === "invalid") {
            return {
              kind: "invalidDataTables" as const,
              label: "Invalid metadata",
              description: "Re-fetch data tables metadata",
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
