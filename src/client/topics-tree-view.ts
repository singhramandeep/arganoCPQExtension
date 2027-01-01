// Read-only "BML Topics" sidebar view and virtual Markdown preview provider for bundled resources/topics/*.md.

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import * as vscode from "vscode";
import {
  TOPIC_URI_SCHEME,
  listBundledTopics,
  topicFileNameFromUriPath,
} from "../shared/topics-browser.ts";
import type { TopicEntry } from "../shared/topics-browser.ts";
import { showErrorMessage } from "./dialogs.ts";
import { log } from "./files.ts";
import { registerCommand } from "./register-command.ts";

class TopicContentProvider implements vscode.TextDocumentContentProvider {
  private readonly topicsDir: string;

  constructor(topicsDir: string) {
    this.topicsDir = topicsDir;
  }

  provideTextDocumentContent(uri: vscode.Uri): string {
    const fileName = topicFileNameFromUriPath(uri.path);
    if (fileName === null) return "";
    const fullPath = join(this.topicsDir, fileName);
    return existsSync(fullPath) ? readFileSync(fullPath, "utf8") : "";
  }
}

class BmlTopicsTreeDataProvider implements vscode.TreeDataProvider<TopicEntry> {
  private readonly topicsDir: string;

  constructor(topicsDir: string) {
    this.topicsDir = topicsDir;
  }

  getTreeItem(topic: TopicEntry): vscode.TreeItem {
    const item = new vscode.TreeItem(topic.title, vscode.TreeItemCollapsibleState.None);
    item.iconPath = new vscode.ThemeIcon("book");
    if (topic.tags.length > 0) item.tooltip = topic.tags.join(", ");
    item.command = {
      title: "Open BML Topic",
      command: "argano.bml.openTopic",
      arguments: [topic.fileName],
    };
    return item;
  }

  getChildren(element?: TopicEntry): TopicEntry[] {
    if (element !== undefined) return [];
    return listBundledTopics(this.topicsDir);
  }
}

export function registerTopicsBrowser(
  context: vscode.ExtensionContext,
  resources: string,
  output: vscode.OutputChannel,
): void {
  const topicsDir = join(resources, "topics");
  context.subscriptions.push(
    vscode.workspace.registerTextDocumentContentProvider(TOPIC_URI_SCHEME, new TopicContentProvider(topicsDir)),
    vscode.window.registerTreeDataProvider("argano.bml.topics", new BmlTopicsTreeDataProvider(topicsDir)),
    registerCommand("argano.bml.openTopic", async (fileName?: string) => {
      if (typeof fileName !== "string" || topicFileNameFromUriPath(fileName) === null) return;
      try {
        const uri = vscode.Uri.from({ scheme: TOPIC_URI_SCHEME, path: `/${fileName}` });
        await vscode.commands.executeCommand("markdown.showPreview", uri);
      } catch (error) {
        log(output, `Could not open BML topic ${fileName}`, error);
        void showErrorMessage(`Could not open topic ${fileName}.`);
      }
    }),
  );
}
