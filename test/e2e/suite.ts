// Runs inside the VS Code extension host (see scripts/e2e.mjs). Plain assertions, no test framework.

import assert from "node:assert/strict";
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import * as vscode from "vscode";
import { hasClipboard } from "./clipboard.ts";
import { cpqServerChecks } from "./cpq-server.ts";
import { accessServiceChecks } from "./access-service.ts";
import { offerVersion } from "./github.ts";
import { clickInMessage, clickInPage, inWebview, webviewPages } from "./webview-text.ts";

const COMMANDS = ["checkForUpdates", "restoreCpqVersion", "newLibrary", "selectOccurrences", "commentUnusedVariables", "regenerateCode", "createDeveloperDocument", "saveDocumentAsPdf", "editMetadata", "generateMetadata", "regenerateMetadata", "generateOrUpdateMetadata", "showLegend", "openAttributesPanel", "copyVariableName", "copyName", "revealScript", "insertExample", "searchDocs", "manageEnvironments", "openUserGuide", "reviewScript", "showLastReview", "clearSavedReviews", "leaveOutOfChecks", "includeInChecks", "showSkippedChecks", "getLatestFromServer", "searchTasks", "clearTaskCache", "deployProcess", "repopulateColumnData", "resolveConflicts", "revertToFetched", "revertAllToFetched", "compareWithFetched", "restoreMyVersion", "deleteModifications", "deleteWorkspaceScript"].map((c) => `argano.bml.${c}`);

async function until<T>(description: string, probe: () => T | undefined | Promise<T | undefined>, timeoutMs = 20000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await probe();
    if (value !== undefined) return value;
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${description}`);
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
}

/** Into a file that scripts/e2e.mjs shows: VS Code closes right after a failure, and then text on the console can be lost. */
function report(line: string): void {
  appendFileSync(process.env.BML_E2E_REPORT ?? "", `${line}\n`);
}

/** Part of a check's name (`--only`). The checks before it run too, because a check can need what they did; the ones after it are left out. */
const only = (process.env.BML_E2E_ONLY ?? "").toLowerCase();
let found = false;
/** A dialog that nobody answers would keep VS Code open for ever. */
const CHECK_LIMIT_MS = 90_000;

async function check(name: string, run: () => Promise<void>): Promise<void> {
  const chosen = name.toLowerCase().includes(only);
  if (found && !chosen) return;
  found ||= chosen;
  let timer: NodeJS.Timeout | undefined;
  try {
    const limit = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => reject(new Error(`"${name}" took longer than ${CHECK_LIMIT_MS / 1000} seconds`)), CHECK_LIMIT_MS);
    });
    await Promise.race([run(), limit]);
  } catch (error) {
    report(`  not ok - ${name}`);
    throw error;
  } finally {
    clearTimeout(timer);
  }
  report(`  ok - ${name}`);
}

export async function run(): Promise<void> {
  try {
    await runChecks();
    assert.ok(found, `no check of this part has "${only}" in its name`);
  } catch (error) {
    report(`${error instanceof Error ? error.stack : String(error)}`);
    throw error;
  }
}

async function runChecks(): Promise<void> {
  const root = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
  assert.ok(root, "a workspace folder is open");
  const extension = vscode.extensions.getExtension("argano.argano-oracle-cpq-bml");
  assert.ok(extension, "the extension is installed");
  await extension.activate();

  await check("all commands are registered", async () => {
    const registered = new Set(await vscode.commands.getCommands(true));
    for (const command of COMMANDS) assert.ok(registered.has(command), `${command} is missing`);
  });

  if (process.env.BML_E2E_PART === "access") return accessServiceChecks(root, check, until);
  if (process.env.BML_E2E_PART === "cpq") return cpqServerChecks(root, check, until, report);

  const caller = vscode.Uri.file(join(root, "acme/dev/developerTools/bmlLibrary/caller/caller.bml"));
  const document = await vscode.workspace.openTextDocument(caller);
  await vscode.window.showTextDocument(document);

  await check("the language id is bml", async () => assert.equal(document.languageId, "bml"));

  await check("diagnostics arrive from the language server", async () => {
    const codes = await until("diagnostics", () => {
      const found = vscode.languages.getDiagnostics(caller).map((d) => String(d.code));
      return found.includes("unresolved-library") ? found : undefined;
    });
    assert.ok(codes.includes("unresolved-library"));
  });

  await check("completion after util. offers library scripts", async () => {
    const position = new vscode.Position(0, "x = util.".length);
    const list = await vscode.commands.executeCommand<vscode.CompletionList>("vscode.executeCompletionItemProvider", caller, position);
    assert.ok(list.items.some((i) => (typeof i.label === "string" ? i.label : i.label.label) === "helper"));
  });

  await check("hover shows library documentation", async () => {
    const hovers = await vscode.commands.executeCommand<vscode.Hover[]>("vscode.executeHoverProvider", caller, new vscode.Position(0, 11));
    const text = hovers.flatMap((h) => h.contents).map((c) => (typeof c === "string" ? c : c.value)).join("\n");
    assert.match(text, /util\.helper\(p: String\)/);
  });

  await check("inlay hints show the library parameter name before the argument", async () => {
    const range = new vscode.Range(0, 0, 1, 0);
    const hints = await until("inlay hints", async () => {
      const found = await vscode.commands.executeCommand<vscode.InlayHint[]>("vscode.executeInlayHintProvider", caller, range);
      return found && found.length > 0 ? found : undefined;
    });
    const labels = hints.map((h) => (typeof h.label === "string" ? h.label : h.label.map((part) => part.value).join("")));
    assert.deepEqual(labels, ["p:"]);
    assert.equal(hints[0].position.character, "x = util.helper(".length);
  });
  await check("formatting rewrites the document", async () => {
    const messy = vscode.Uri.file(join(root, "acme/dev/developerTools/bmlLibrary/messy/messy.bml"));
    const messyDocument = await vscode.workspace.openTextDocument(messy);
    const edits = await vscode.commands.executeCommand<vscode.TextEdit[]>("vscode.executeFormatDocumentProvider", messy, { tabSize: 4, insertSpaces: false });
    const workspaceEdit = new vscode.WorkspaceEdit();
    workspaceEdit.set(messy, edits ?? []);
    await vscode.workspace.applyEdit(workspaceEdit);
    assert.equal(messyDocument.getText(), "x = 1;\ny = 2;\n");
  });

  await check("an undefined variable without metadata offers to generate the metadata", async () => {
    const script = vscode.Uri.file(join(root, "acme/dev/developerTools/bmlLibrary/nometa/nometa.bml"));
    await vscode.workspace.openTextDocument(script);
    const diagnostic = await until("undefined-variable diagnostic", () => vscode.languages.getDiagnostics(script).find((d) => d.code === "undefined-variable"));
    const actions = await vscode.commands.executeCommand<vscode.CodeAction[]>("vscode.executeCodeActionProvider", script, diagnostic.range);
    assert.ok(actions.some((a) => a.title === "Generate metadata file"), "expected the generate-metadata quick fix");
    const ignore = actions.find((a) => a.title.startsWith("Ignore this warning (undefined-variable)"));
    assert.ok(ignore?.edit?.get(script).some((e) => e.newText.includes("//bml-ignore undefined-variable")), "expected the ignore-this-warning quick fix to add its comment");
  });

  await check("the generate-metadata command creates the meta file", async () => {
    const script = join(root, "acme/dev/developerTools/bmlLibrary/nometa/nometa.bml");
    await vscode.commands.executeCommand("argano.bml.generateMetadata", script);
    const metaPath = script.replace(/\.bml$/, "-meta.json");
    await until("meta file", () => (existsSync(metaPath) ? true : undefined));
    const meta = JSON.parse(readFileSync(metaPath, "utf8"));
    assert.equal(meta.variableName, "nometa");
    assert.deepEqual(meta.parameters.map((p: { name: string }) => p.name), ["price"]);
    const remaining = await until("diagnostics to refresh", () => {
      const codes = vscode.languages.getDiagnostics(vscode.Uri.file(script)).map((d) => String(d.code));
      return codes.includes("undefined-variable") || codes.includes("missing-metadata") ? undefined : codes;
    });
    assert.deepEqual(remaining, []);
  });

  await check("the add-library quick fix edits the meta file", async () => {
    await vscode.commands.executeCommand("argano.bml.addLibraryToMeta", caller.fsPath, "util.helper");
    const meta = JSON.parse(readFileSync(caller.fsPath.replace(/\.bml$/, "-meta.json"), "utf8"));
    assert.ok(meta.libraryFunctions.includes("util.helper"));
  });

  await check("workspace symbol search finds a library with its environment and opens its .bml", async () => {
    const symbols = await until("workspace symbols for caller", async () => {
      const found = await vscode.commands.executeCommand<vscode.SymbolInformation[]>("vscode.executeWorkspaceSymbolProvider", "caller");
      return found.some((s) => s.name === "caller") ? found : undefined;
    });
    const hit = symbols.find((s) => s.name === "caller");
    assert.ok(hit, "expected a symbol named caller");
    assert.equal(hit.containerName, "acme / dev");
    assert.equal(hit.location.uri.fsPath.toLowerCase(), caller.fsPath.toLowerCase());
  });

  await check("the link after the menu options opens the saved attributes at that attribute", async () => {
    const script = vscode.Uri.file(join(root, "acme/uat/commerceAndDocuments/processDefinition/oraclecpqo/transaction/libraries/sizes/sizes.bml"));
    await vscode.workspace.openTextDocument(script);
    const link = await until("the hover of the line attribute", async () => {
      const hovers = await vscode.commands.executeCommand<vscode.Hover[]>("vscode.executeHoverProvider", script, new vscode.Position(1, "  s = line.si".length));
      const text = hovers.flatMap((h) => h.contents).map((c) => (typeof c === "string" ? c : c.value)).join("\n");
      return /\[and 2 more\]\(command:([\w.]+)\?([^)]+)\)/.exec(text) ?? undefined;
    });
    await vscode.commands.executeCommand(link[1], ...(JSON.parse(decodeURIComponent(link[2])) as unknown[]));
    const editor = vscode.window.activeTextEditor;
    assert.ok(editor, "an editor is active");
    assert.ok(editor.document.uri.fsPath.endsWith("attributes.json"), "expected the saved attributes");
    // The header has an attribute with the same name, so the second one is the right place.
    const text = editor.document.getText();
    assert.equal(editor.selection.active.line, editor.document.positionAt(text.lastIndexOf('"variableName": "size"')).line);
  });

  await check("the line number in a variable hover opens the script at that line", async () => {
    const script = vscode.Uri.file(join(root, "acme/uat/commerceAndDocuments/processDefinition/oraclecpqo/transaction/libraries/sizes/sizes.bml"));
    const editor = await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(script));
    const end = new vscode.Position(3, 0);
    editor.selection = new vscode.Selection(end, end);
    const link = await until("the hover of the local variable", async () => {
      const hovers = await vscode.commands.executeCommand<vscode.Hover[]>("vscode.executeHoverProvider", script, new vscode.Position(1, "  s".length));
      const text = hovers.flatMap((h) => h.contents).map((c) => (typeof c === "string" ? c : c.value)).join("\n");
      return /First value.*\[line 2\]\(command:([\w.]+)\?([^)]+)\)/.exec(text) ?? undefined;
    });
    await vscode.commands.executeCommand(link[1], ...(JSON.parse(decodeURIComponent(link[2])) as unknown[]));
    const active = vscode.window.activeTextEditor;
    assert.equal(active?.document.uri.fsPath.toLowerCase(), script.fsPath.toLowerCase());
    assert.equal(active?.selection.active.line, 1);
  });

  await check("autosuggest inside strings opens for BMQL get() and return-string attributes", async () => {
    const file = vscode.Uri.file(join(root, "acme/dev/commerceAndDocuments/processDefinition/oraclecpqo/transaction/libraries/autosuggest/autosuggest.bml"));
    const doc = await vscode.workspace.openTextDocument(file);
    const editor = await vscode.window.showTextDocument(doc);
    /** Types one character at the end of `before`, and accepts the suggestion that opens. */
    const typeAndAccept = async (line: number, before: string, text: string, expected: RegExp): Promise<void> => {
      const original = doc.lineAt(line).text;
      const at = new vscode.Position(line, before.length);
      const now = (): string => doc.lineAt(line).text;
      // Another part of the window, or another program, can take the keyboard focus. Then the character goes there, or the
      // list closes. So all of it starts again; the list is never opened by a command, because typing must open it.
      let tries = 0;
      await until(`the suggestion ${expected} in line ${line + 1}`, async () => {
        tries++;
        await vscode.commands.executeCommand("workbench.action.focusActiveEditorGroup");
        if (now() !== original) await editor.edit((edit) => edit.replace(doc.lineAt(line).range, original));
        editor.selection = new vscode.Selection(at, at);
        await vscode.commands.executeCommand("type", { text });
        for (let i = 0; i < 40; i++) {
          await new Promise((r) => setTimeout(r, 50));
          await vscode.commands.executeCommand("acceptSelectedSuggestion"); // does nothing until the list is open
          if (expected.test(now())) return true;
        }
        return undefined;
      });
      if (tries > 1) console.log(`  note: ${text} in line ${line + 1} needed ${tries} tries`);
    };

    // 1) Typing '"' in get(rec, ) opens SELECT column autosuggest
    await typeAndAccept(2, "  a = get(rec, ", '"', /get\(rec, "TransactionVersion"\)/);
    // 2) Typing a letter inside get(rec, "") opens autosuggest (quickSuggestions.strings = "on")
    await typeAndAccept(3, '  b = get(rec, "', "V", /get\(rec, "VersionReason"\)/);
    // 3) Typing '~' after "1 opens Header attribute autosuggest and inserts name~
    await typeAndAccept(5, 'sbappend(retVal, "1', "~", /"1~transactionNumber_t~"/);
  });

  const selectme = vscode.Uri.file(join(root, "acme/dev/developerTools/bmlLibrary/selectme/selectme.bml"));
  const parameterAt = new vscode.Position(0, "total = ".length);

  await check("select occurrences selects every use of the parameter under the cursor", async () => {
    const doc = await vscode.workspace.openTextDocument(selectme);
    const editor = await vscode.window.showTextDocument(doc);
    editor.selection = new vscode.Selection(parameterAt, parameterAt);
    await until("the parameter highlights", async () => {
      const highlights = await vscode.commands.executeCommand<vscode.DocumentHighlight[]>("vscode.executeDocumentHighlights", selectme, parameterAt);
      return highlights.length === 2 ? highlights : undefined;
    });
    await vscode.commands.executeCommand("argano.bml.selectOccurrences");
    assert.equal(editor.selections.length, 2);
  });

  await check("renaming a parameter renames its declaration in the meta file too", async () => {
    const doc = await vscode.workspace.openTextDocument(selectme);
    const edit = await vscode.commands.executeCommand<vscode.WorkspaceEdit>("vscode.executeDocumentRenameProvider", selectme, parameterAt, "amount");
    assert.ok(edit, "the rename provider returned edits");
    assert.ok(await vscode.workspace.applyEdit(edit), "the edits applied");
    assert.equal(doc.getText(), "total = amount + 1;\nreturn total + amount;\n");
    const meta = await vscode.workspace.openTextDocument(vscode.Uri.file(join(root, "acme/dev/developerTools/bmlLibrary/selectme/selectme-meta.json")));
    assert.match(meta.getText(), /"name"\s*:\s*"amount"/);
    assert.doesNotMatch(meta.getText(), /"name"\s*:\s*"p"/);
  });

  await check("the duplicate declaration quick fix removes the first line, and one undo brings it back", async () => {
    const script = vscode.Uri.file(join(root, "acme/dev/developerTools/bmlLibrary/twice/twice.bml"));
    const doc = await vscode.workspace.openTextDocument(script);
    await vscode.window.showTextDocument(doc);
    const before = doc.getText();
    const warning = () => vscode.languages.getDiagnostics(script).find((d) => d.code === "duplicate-declaration");
    const found = await until("the duplicate declaration warning", warning);
    const actions = await vscode.commands.executeCommand<vscode.CodeAction[]>("vscode.executeCodeActionProvider", script, found.range);
    const fix = actions.find((a) => a.title.startsWith("Remove the first declaration of 'headers'"));
    assert.ok(fix?.edit, "expected the quick fix with its edit");
    assert.ok(await vscode.workspace.applyEdit(fix.edit), "the edit applied");
    assert.equal(doc.getText(), before.slice(before.indexOf("\n") + 1));
    await until("the warning to go", () => (warning() === undefined ? true : undefined));
    await vscode.commands.executeCommand("undo");
    assert.equal(doc.getText(), before);
  });

  await check("the function documentation opens in one reused tab", async () => {
    const tabs = () => vscode.window.tabGroups.all.flatMap((g) => g.tabs).filter((t) => t.input instanceof vscode.TabInputWebview && t.input.viewType.endsWith("argano.bml.functionDocs"));
    for (const [page, title] of [[{}, "Inbuilt Functions"], [{ folder: "Date" }, "Date"], [{ fn: "adddays" }, "adddays"]] as const) {
      await vscode.commands.executeCommand("argano.bml.openFunctionDoc", page);
      await until(`the ${title} page`, () => (tabs()[0]?.label === title ? true : undefined));
      assert.equal(tabs().length, 1);
    }
  });

  await check("Generate / Update Metadata creates a metadata file and then updates it", async () => {
    const script = join(root, "acme/dev/developerTools/bmlLibrary/fresh/fresh.bml");
    mkdirSync(dirname(script), { recursive: true });
    writeFileSync(script, "return 1;\n");
    const metaPath = script.replace(/\.bml$/, "-meta.json");
    await vscode.commands.executeCommand("argano.bml.generateOrUpdateMetadata", { path: script });
    const created = JSON.parse(readFileSync(metaPath, "utf8"));
    assert.equal(created.variableName, "fresh");
    writeFileSync(metaPath, JSON.stringify({ ...created, description: "By hand.", libraryFunctions: [] }));
    writeFileSync(script, 'x = util.helper("a");\nreturn x;\n');
    await until("the changed files in VS Code", async () => {
      const [code, meta] = await Promise.all([script, metaPath].map((p) => vscode.workspace.openTextDocument(vscode.Uri.file(p))));
      return code.getText().includes("util.helper") && meta.getText().includes("By hand.") ? true : undefined;
    });
    await vscode.commands.executeCommand("argano.bml.generateOrUpdateMetadata", vscode.Uri.file(script));
    const updated = JSON.parse(readFileSync(metaPath, "utf8"));
    assert.deepEqual([updated.description, updated.libraryFunctions], ["By hand.", ["util.helper"]]);
  });

  await check("the copy commands put the name of a row on the clipboard", async () => {
    const before = await vscode.env.clipboard.readText();
    // The unit tests in explorer-tree.test.ts still check the names.
    if (!(await hasClipboard("copying the name of a row"))) return;
    try {
      await vscode.commands.executeCommand("argano.bml.copyVariableName", { kind: "script", label: "caller" });
      assert.equal(await vscode.env.clipboard.readText(), "caller");
      await vscode.commands.executeCommand("argano.bml.copyName", { kind: "dataTable", label: "Part_Rates" });
      assert.equal(await vscode.env.clipboard.readText(), "Part_Rates");
    } finally {
      await vscode.env.clipboard.writeText(before);
    }
  });

  await check("Install Update opens the page with the steps by hand when GitHub does not give the file", async () => {
    const takeAway = offerVersion("99.0.0");
    try {
      void vscode.commands.executeCommand("argano.bml.checkForUpdates");
      await until("the message about a new version", () => clickInMessage("Install Update"));
      const html = await until("the update page", async () => (await webviewPages()).find((page) => page.includes("99.0.0 could not be installed")));
      assert.match(html, /GitHub could not be reached/);
      assert.match(html, /argano-oracle-cpq-bml-99\.0\.0\.vsix/);
      assert.deepEqual([...html.matchAll(/data-action="(\w+)"/g)].map((m) => m[1]), ["download", "chooseFile", "reload", "environments", "releases"]);
    } finally {
      takeAway();
      await vscode.commands.executeCommand("workbench.action.closeActiveEditor");
    }
  });
  await check("the legend opens in one reused tab", async () => {
    const tabs = () => vscode.window.tabGroups.all.flatMap((g) => g.tabs).filter((t) => t.input instanceof vscode.TabInputWebview && t.input.viewType.endsWith("argano.bml.legend"));
    await vscode.commands.executeCommand("argano.bml.showLegend");
    await until("the legend", () => (tabs().length === 1 ? true : undefined));
    await vscode.commands.executeCommand("argano.bml.showLegend");
    await new Promise((resolve) => setTimeout(resolve, 500));
    assert.equal(tabs().length, 1);
  });

  await check("a metadata file opens as text, also when Markdown opens as a preview", async () => {
    const file = join(root, "acme/dev/metadata/library-directory.md");
    writeFileSync(file, "# Libraries\n");
    const settings = vscode.workspace.getConfiguration("workbench");
    await settings.update("editorAssociations", { "*.md": "vscode.markdown.preview.editor" }, vscode.ConfigurationTarget.Global);
    try {
      // The command and arguments of the row in the Explorer (test/client/explorer-tree.test.ts checks them).
      await vscode.commands.executeCommand("vscode.openWith", vscode.Uri.file(file), "default");
      const input = await until("the metadata file", () => vscode.window.tabGroups.activeTabGroup.activeTab?.input);
      assert.ok(input instanceof vscode.TabInputText, "expected the text editor");
      assert.equal(input.uri.fsPath.toLowerCase(), file.toLowerCase());
    } finally {
      await settings.update("editorAssociations", undefined, vscode.ConfigurationTarget.Global);
    }
  });

  await check("a right-click on an environment opens Manage Customer Environments with that environment selected", async () => {
    const settings = vscode.workspace.getConfiguration("argano.bml");
    await settings.update("customers", [{ name: "acme", environments: ["dev", "test"].map((name) => ({ name, type: "non-prod", url: `https://${name}.example.com`, username: "u" })) }], vscode.ConfigurationTarget.Global);
    try {
      // Both in turn, so neither the first environment nor the one used last can pass for the clicked one.
      for (const environmentName of ["dev", "test"]) {
        await vscode.commands.executeCommand("argano.bml.manageEnvironments", { customerName: "acme", environmentName });
        await until(`acme / ${environmentName} on the page`, async () => (await webviewPages()).find((html) => html.includes(`<h1>acme / ${environmentName.toUpperCase()}</h1>`)));
      }
    } finally {
      await settings.update("customers", undefined, vscode.ConfigurationTarget.Global);
    }
  });

  await check("an open file is checked again when it is left out in the rules file, and when it is included again", async () => {
    const rules = join(root, "acme/dev/.bmlrules.json");
    await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(caller));
    const reportsWarnings = (): boolean => vscode.languages.getDiagnostics(caller).some((d) => d.code === "unresolved-library");
    await until("the warnings of the open file", () => (reportsWarnings() ? true : undefined));
    try {
      writeFileSync(rules, JSON.stringify({ leftOut: ["developerTools/bmlLibrary/caller/"] }));
      await until("the warnings to go when the file is left out", () => (reportsWarnings() ? undefined : true));
    } finally {
      rmSync(rules, { force: true });
    }
    await until("the warnings to come back", () => (reportsWarnings() ? true : undefined));
  });

  await check("Leave Out of Checks hides the warnings of an open file, and Include in Checks brings them back", async () => {
    const rules = join(root, "acme/dev/.bmlrules.json");
    await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(caller));
    const reportsWarnings = (): boolean => vscode.languages.getDiagnostics(caller).some((d) => d.code === "unresolved-library");
    await until("the warnings of the open file", () => (reportsWarnings() ? true : undefined));
    try {
      // From the File Explorer, then from the Command Palette for the active script.
      await vscode.commands.executeCommand("argano.bml.leaveOutOfChecks", caller);
      assert.deepEqual(JSON.parse(readFileSync(rules, "utf8")), { leftOut: ["developerTools/bmlLibrary/caller/caller.bml"] });
      await until("the warnings to go", () => (reportsWarnings() ? undefined : true));
      await vscode.commands.executeCommand("argano.bml.includeInChecks");
      assert.deepEqual(JSON.parse(readFileSync(rules, "utf8")), { rules: {} });
      await until("the warnings to come back", () => (reportsWarnings() ? true : undefined));
    } finally {
      rmSync(rules, { force: true });
    }
  });

  await check("Show Skipped Checks lists unsaved text, Refresh updates it, and a row opens its line", async () => {
    const script = join(root, "acme/dev/developerTools/bmlLibrary/skipped/skipped.bml");
    mkdirSync(dirname(script), { recursive: true });
    writeFileSync(script, 'return "";\n');
    const settings = vscode.workspace.getConfiguration("argano.bml");
    await settings.update("customers", [{ name: "acme", environments: [{ name: "dev", type: "prod", url: "https://dev.example.com", username: "u" }] }], vscode.ConfigurationTarget.Global);
    const skippedDocument = await vscode.workspace.openTextDocument(script);
    const insertAtTop = async (text: string): Promise<void> => {
      const edit = new vscode.WorkspaceEdit();
      edit.insert(skippedDocument.uri, new vscode.Position(0, 0), text);
      await vscode.workspace.applyEdit(edit);
    };
    const rowAt = (line: number): string => `tr[data-path$="skipped/skipped.bml"][data-line="${line}"]`;
    const page = async (): Promise<string | undefined> => (await webviewPages()).find((html) => html.includes("<h1>Skipped checks</h1>"));
    const shows = (text: string) => async (): Promise<string | undefined> => ((await page())?.includes(text) ? page() : undefined);
    try {
      await vscode.window.showTextDocument(skippedDocument);
      await insertAtTop('print "a"; //bml-ignore print-statement\n');
      await vscode.commands.executeCommand("argano.bml.showSkippedChecks");
      const html = await until("the unsaved comment on the page", shows('skipped/skipped.bml" data-line="1"'));
      assert.match(html, /class="band prod"/);
      assert.match(html, /acme \/ DEV, production/);

      await insertAtTop("\n\n");
      await clickInPage("#refresh");
      await until("the new line number after Refresh", shows('skipped/skipped.bml" data-line="3"'));

      await vscode.commands.executeCommand("argano.bml.showSkippedChecks", { customerName: "acme", environmentName: "dev" });
      await until("the page from the row of the Explorer", shows('skipped/skipped.bml" data-line="3"'));
      await clickInPage(`${rowAt(3)} a`);
      await until("the script at line 3", () => {
        const editor = vscode.window.activeTextEditor;
        return editor?.document === skippedDocument && editor.selection.active.line === 2 ? true : undefined;
      });
      assert.ok(skippedDocument.isDirty, "the page never saves");

      await clickInPage(`${rowAt(3)} button`);
      await until("the comment to go from the editor", () => (skippedDocument.lineAt(2).text === 'print "a";' ? true : undefined));
      await until("the page without the row", async () => ((await page())?.includes("Ignored warnings (0)") ? true : undefined));
      assert.ok(skippedDocument.isDirty, "an action never saves");
      assert.equal(readFileSync(script, "utf8"), 'return "";\n');
    } finally {
      await settings.update("customers", undefined, vscode.ConfigurationTarget.Global);
      await vscode.window.showTextDocument(skippedDocument);
      await vscode.commands.executeCommand("workbench.action.revertAndCloseActiveEditor");
      rmSync(dirname(script), { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
    }
  });

  await check("the light bulb gives the second of two declarations its own name, and one undo brings it back", async () => {
    const script = join(root, "acme/dev/developerTools/bmlLibrary/twoNames/twoNames.bml");
    mkdirSync(dirname(script), { recursive: true });
    const code = 'h = dict("string");\nh = dict("string");\nput(h, "a", "b");\nreturn get(h, "a");\n';
    writeFileSync(script, code);
    const twice = await vscode.workspace.openTextDocument(script);
    try {
      await vscode.window.showTextDocument(twice);
      const warning = await until("the warning", () => vscode.languages.getDiagnostics(twice.uri).find((d) => d.code === "duplicate-declaration"));
      const action = await until("the quick fix", async () =>
        (await vscode.commands.executeCommand<vscode.CodeAction[]>("vscode.executeCodeActionProvider", twice.uri, warning.range)).find((a) => a.title.startsWith("Give the second")),
      );
      assert.ok(action.command);
      const done = Promise.resolve(vscode.commands.executeCommand(action.command.command, ...(action.command.arguments ?? [])));
      const renamed = code.replace('\nh = dict', '\nh2 = dict').replace("put(h,", "put(h2,").replace("get(h,", "get(h2,");
      // Accepts the suggested name in the input box.
      await until("the new name in the editor", async () => {
        if (twice.getText() === renamed) return true;
        await vscode.commands.executeCommand("quickInput.accept");
        return undefined;
      });
      await done;
      assert.equal(readFileSync(script, "utf8"), code, "the fix never saves");
      await vscode.window.showTextDocument(twice);
      await vscode.commands.executeCommand("undo");
      assert.equal(twice.getText(), code);
    } finally {
      await vscode.window.showTextDocument(twice);
      await vscode.commands.executeCommand("workbench.action.revertAndCloseActiveEditor");
      rmSync(dirname(script), { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
    }
  });

  await check("New Library creates a script from its page, with the header", async () => {
    const pages = () => vscode.window.tabGroups.all.flatMap((g) => g.tabs).filter((t) => t.input instanceof vscode.TabInputWebview && t.input.viewType.endsWith("argano.bml.newLibrary"));
    await vscode.commands.executeCommand("argano.bml.newLibrary");
    // Typed as a user does: the variable name must come from the page and the extension together.
    const type = (id: string, text: string): string => `{ const f = doc.getElementById("${id}"); f.value = ${JSON.stringify(text)}; f.dispatchEvent(new Event("input", { bubbles: true })); }`;
    await until("the New Library page", () => inWebview("#varName", type("description", "Adds two numbers.") + type("author", "Test Author") + type("name", "Add Two Numbers")));
    await until("the suggested name", () => inWebview("#varName", `if (doc.getElementById("varName").value !== "addTwoNumbers") return ""`));
    await until("the Create button", () => inWebview("#varName", `doc.querySelector("button[type=submit]").click()`));
    const file = join(root, "developerTools/bmlLibrary/addTwoNumbers/addTwoNumbers.bml");
    await until("the new script", () => (existsSync(file) ? true : undefined));
    assert.match(readFileSync(file, "utf8"), /Library: +Add Two Numbers \(addTwoNumbers\)\nAuthor: +Test Author/);
    await until("the page to close", () => (pages().length === 0 ? true : undefined));
    await vscode.workspace.getConfiguration("argano.bml").update("authorName", undefined, vscode.ConfigurationTarget.Global);
  });

  await check("a click on Commerce Attributes opens the panel, and typing and moving are saved", async () => {
    const attr = (variableName: string) => ({ variableName, label: variableName, description: "", type: "Text", usageType: "General", userDefault: null, dateModified: null });
    const metadata = join(root, "acme/dev/metadata/oraclecpqo");
    mkdirSync(metadata, { recursive: true });
    writeFileSync(join(metadata, "attributes.json"), JSON.stringify({ processVarName: "oraclecpqo", transactionVarName: "transaction", transactionLineVarName: "transactionLine", transaction: [attr("first_t"), attr("second_t")], transactionLine: [] }));
    const settings = vscode.workspace.getConfiguration("argano.bml");
    await settings.update("customers", [{ name: "acme", environments: [{ name: "dev", type: "non-prod", url: "https://dev.example.com", username: "u" }] }], vscode.ConfigurationTarget.Global);
    try {
      // The command and arguments of the row in the Explorer (test/client/explorer-tree.test.ts checks them).
      await vscode.commands.executeCommand("argano.bml.openAttributesPanel", { kind: "group", groupKind: "commerceAttributes", customerName: "acme", environmentName: "dev" });
      const row = `[data-name="second_t"]`;
      await until("the Attributes panel", () => inWebview(row, `const f = doc.querySelector('${row} textarea'); f.value = "Mine"; f.dispatchEvent(new Event("input", { bubbles: true })); doc.querySelector('${row} [data-move="top"]').click()`));
      const notes = join(metadata, "attribute-notes.json");
      const saved = await until("the saved notes", () => {
        const text = existsSync(notes) ? readFileSync(notes, "utf8") : "";
        return text.includes("fixed") ? JSON.parse(text) : undefined;
      });
      assert.deepEqual(saved.header, { fixed: ["second_t"], attributes: { second_t: { userDescription: "Mine" } } });
      await until("the moved row", async () => (await webviewPages()).find((html) => /<tbody><tr data-name="second_t"/.test(html)));
      assert.match(readFileSync(join(metadata, "common-variables.md"), "utf8"), /second_t.*Mine/);
    } finally {
      await settings.update("customers", undefined, vscode.ConfigurationTarget.Global);
    }
  });

  await check("opening a second BML with preview disabled keeps the first file's markers", async () => {
    await vscode.commands.executeCommand("workbench.action.closeAllEditors");
    const fileA = vscode.Uri.file(join(root, "acme/dev/developerTools/bmlLibrary/caller/caller.bml"));
    const fileB = vscode.Uri.file(join(root, "acme/dev/developerTools/bmlLibrary/messy/messy.bml"));
    await vscode.commands.executeCommand("vscode.open", fileA, { preview: false });
    await until("caller diagnostics", () => {
      const found = vscode.languages.getDiagnostics(fileA);
      return found.length > 0 ? found : undefined;
    });
    await vscode.commands.executeCommand("vscode.open", fileB, { preview: false });
    await new Promise((resolve) => setTimeout(resolve, 500));
    assert.ok(vscode.languages.getDiagnostics(fileA).length > 0, "file A lost markers after opening file B");
  });
}
