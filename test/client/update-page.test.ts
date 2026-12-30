import { reset, seen } from "../helpers/vscode-stub.ts";
import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { updatePageHtml } from "../../src/client/webviews/update-html.ts";
import { upgradeInstruction } from "../../src/shared/environment-setup.ts";
import { editorOf } from "../../src/shared/update-check.ts";

const { openUpdatePage } = await import("../../src/client/update-page.ts");
const VSIX = "argano-oracle-cpq-bml-0.1.127.vsix";
const html = (file: string | null = null, appName = "Visual Studio Code"): string =>
  updatePageHtml({ version: "0.1.127", reason: "the <file> is damaged", file, editor: editorOf(appName), nonce: "n", cspSource: "csp" });
const actions = (text: string): string[] => [...text.matchAll(/data-action="(\w+)"/g)].map((m) => m[1]);

beforeEach(reset);

test("the page says what failed and has four steps with the real file name", () => {
  const text = html();
  assert.match(text, /0\.1\.127 could not be installed:<\/strong> the &lt;file&gt; is damaged\./);
  const steps = text.slice(text.indexOf("<ol>"), text.indexOf("</ol>")).split("<li>").slice(1);
  assert.equal(steps.length, 4);
  assert.ok(steps[0].includes(VSIX));
  assert.match(steps[1], /Do not uninstall the old version first/);
  assert.ok(steps[3].includes(upgradeInstruction()));
  assert.deepEqual(actions(text), ["download", "chooseFile", "reload", "environments", "releases"]);
  assert.match(text, new RegExp(`code --install-extension &quot;${VSIX}&quot; --force`));
});

test("after a failed installation, step 1 shows the path of the checked file", () => {
  const path = `C:\\Users\\me\\updates\\0.1.127-a\\${VSIX}`;
  const text = html(path);
  assert.ok(text.includes(path));
  assert.deepEqual(actions(text).slice(0, 3), ["copyPath", "showInFolder", "chooseFile"]);
  assert.doesNotMatch(text, /downloads folder/);
});

test("the texts and the terminal command are those of the editor; an unknown editor gets no command", () => {
  assert.match(html(null, "Cursor"), /In Cursor, press/);
  assert.match(html(null, "Cursor"), /cursor --install-extension/);
  assert.doesNotMatch(html(null, "Cursor").split("<main>")[1], /VS Code/);
  assert.match(html(null, "Some Editor"), /In Some Editor, press/);
  assert.doesNotMatch(html(null, "Some Editor"), /--install-extension/);
});

test("the buttons run fixed actions, and a page message cannot bring an address", async () => {
  openUpdatePage({ version: "0.1.127", reason: "x", file: null });
  openUpdatePage({ version: "0.1.128", reason: "x", file: null });
  assert.equal(seen.pages.length, 1, "one page, with the newest failure");
  const [page] = seen.pages;
  for (const type of ["download", "chooseFile", "reload", "environments", "releases", "showInFolder", "toString"]) await page.send({ type, url: "https://example.com" });
  await page.send(undefined);
  assert.deepEqual(seen.opened, [
    "https://github.com/singhramandeep/arganoCPQExtension/releases/download/v0.1.128/argano-oracle-cpq-bml-0.1.128.vsix",
    "https://github.com/singhramandeep/arganoCPQExtension/releases",
  ]);
  assert.deepEqual(seen.commands.map(([id]) => id), ["workbench.extensions.action.installVSIX", "workbench.action.reloadWindow", "argano.bml.manageEnvironments"]);
});
