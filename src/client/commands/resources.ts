// "BML: Insert Example" and "BML: Search Docs", both fed from the data bundled in resources/.

import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import * as vscode from "vscode";
import { createCatalog } from "../../shared/catalog.ts";
import type { RawCatalog } from "../../shared/catalog.ts";
import { OPEN_FUNCTION_DOC_COMMAND } from "../../shared/features/hover-commands.ts";
import { functionKey } from "../../shared/function-library.ts";
import { exampleItems, parseTopic } from "../../shared/resource-search.ts";
import type { Example } from "../../shared/resource-search.ts";
import { log } from "../files.ts";

function readJson<T>(path: string): T {
  return JSON.parse(readFileSync(path, "utf8")) as T;
}

export async function insertExample(resources: string, output: vscode.OutputChannel): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (editor === undefined) {
    void vscode.window.showErrorMessage("Open a script first.");
    return;
  }
  try {
    const { examples } = readJson<{ examples: Example[] }>(join(resources, "examples.json"));
    const pick = await vscode.window.showQuickPick(exampleItems(examples), { title: "Insert example", matchOnDescription: true, matchOnDetail: true, placeHolder: "Search by kind, tag or code" });
    if (pick === undefined) return;
    await editor.insertSnippet(new vscode.SnippetString().appendText(examples[pick.index].code));
  } catch (error) {
    log(output, "Insert example failed", error);
    void vscode.window.showErrorMessage("Could not load the bundled examples.");
  }
}

interface DocPick extends vscode.QuickPickItem {
  open: () => Promise<void>;
}

async function showMarkdown(markdown: string): Promise<void> {
  const document = await vscode.workspace.openTextDocument({ language: "markdown", content: markdown });
  await vscode.commands.executeCommand("markdown.showPreview", document.uri);
}

function docPicks(resources: string): DocPick[] {
  const catalog = createCatalog(readJson<RawCatalog>(join(resources, "catalog.json")));
  const topics = readdirSync(join(resources, "topics")).filter((f) => f.endsWith(".md")).sort();
  const topicPicks = topics.map((file): DocPick => {
    const topic = parseTopic(file, readFileSync(join(resources, "topics", file), "utf8"));
    return { label: `$(book) ${topic.title}`, description: "guide", detail: topic.tags.join(" "), open: () => showMarkdown(topic.text) };
  });
  const functionPicks = catalog.functions().flatMap((fn) => fn.forms ?? [fn]).map((fn): DocPick => ({
    label: `$(symbol-function) ${functionKey(fn.entry)}`,
    description: fn.category,
    detail: fn.description.slice(0, 140),
    open: async () => void (await vscode.commands.executeCommand(OPEN_FUNCTION_DOC_COMMAND, { fn: functionKey(fn.entry) })),
  }));
  return [...topicPicks, ...functionPicks];
}

export async function searchDocs(resources: string, output: vscode.OutputChannel): Promise<void> {
  try {
    const pick = await vscode.window.showQuickPick(docPicks(resources), { title: "Search BML docs", matchOnDescription: true, matchOnDetail: true, placeHolder: "Function name, topic or keyword" });
    await pick?.open();
  } catch (error) {
    log(output, "Search docs failed", error);
    void vscode.window.showErrorMessage("Could not load the bundled documentation.");
  }
}
