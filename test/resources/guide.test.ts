// Keeps the guides honest: complete contents, no broken link or picture, every command, setting and rule described.
// A test cannot see whether the words are still right: the code review does that.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { upgradeInstruction } from "../../src/shared/environment-setup.ts";
import { GUIDE_URL, HELP, guideLink, guideRefs, headingsOf, readGuidePages } from "../../src/shared/guides.ts";
import type { GuideInfo } from "../../src/shared/guides.ts";
import { COMMAND_GROUPS, COMMAND_TEXTS } from "../../scripts/guide/commands.ts";
import { SETTING_GROUPS } from "../../scripts/guide/settings.ts";
import { referencePages } from "../../scripts/guide/build-reference.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));
const read = (relative: string): string => readFileSync(`${root}${relative}`, "utf8").replace(/\r\n/g, "\n");
const manifest = JSON.parse(read("package.json"));
const { guides } = JSON.parse(read("resources/guide/contents.json")) as { guides: GuideInfo[] };
const pages = readGuidePages(guides, (ref) => read(`resources/guide/${ref}.md`));
const byRef = new Map(pages.map((page) => [page.ref, page]));
const changelog = read("CHANGELOG.md");

/** Problems of the links in a text, for a readable failure. */
function brokenLinks(text: string, from: string): string[] {
  return [...text.matchAll(/(?<!!)\[[^\]]*\]\(([^)\s]+)\)/g)].flatMap(([, href]) => {
    const link = guideLink(href, from);
    if (link?.ref === "") return [];
    if (link === null) return /^https:\/\//.test(href) ? [] : [`${from}: ${href}`];
    const page = byRef.get(link.ref);
    if (page === undefined) return [`${from}: ${href} (no such page)`];
    return link.anchor === "" || headingsOf(page.text, true).some(({ id }) => id === link.anchor) ? [] : [`${from}: ${href} (no such heading)`];
  });
}

const picturesOf = (text: string): string[] => [...text.matchAll(/!\[[^\]]*\]\(([^)]+)\)/g)].map(([, path]) => path);

test("the four guides are there, and the contents hold every page exactly once", () => {
  assert.deepEqual(guides.map(({ title }) => title), ["Getting Started", "Find Your Way Around", "How-to", "User Guide"]);
  const files = guides.flatMap(({ id }) => readdirSync(`${root}resources/guide/${id}`).map((name) => `${id}/${name.replace(/\.md$/, "")}`));
  assert.deepEqual(guideRefs(guides).sort(), files.sort());
});

test("every page starts with its title, and no two pages have the same title in one guide", () => {
  for (const { ref, text, title } of pages) assert.ok(title !== "" && text.startsWith("# "), ref);
  const titles = pages.map(({ guide, title }) => `${guide}: ${title}`);
  assert.equal(new Set(titles).size, titles.length);
});

test("no link in a guide is broken", () => {
  assert.deepEqual(pages.flatMap(({ ref, text }) => brokenLinks(text, ref)), []);
});

test("every picture in a guide exists, has a description, and no picture is unused", () => {
  const used = pages.flatMap(({ ref, text }) => picturesOf(text).map((path) => ({ ref, path })));
  for (const { ref, path } of used) assert.match(path, /^\.\.\/images\/[\w-]+\.webp$/, ref);
  for (const { ref, text } of pages) assert.doesNotMatch(text, /!\[\s*\]/, `${ref}: a picture without a description`);
  const names = new Set(used.map(({ path }) => path.replace("../images/", "")));
  assert.deepEqual([...names].filter((name) => !existsSync(`${root}resources/guide/images/${name}`)).sort(), [], "missing pictures: npm run screenshots");
  const readme = read("README.md");
  assert.deepEqual(readdirSync(`${root}resources/guide/images`).filter((name) => !names.has(name) && !readme.includes(`images/${name}`)), [], "pictures that no page shows");
});

/** Commands that only a click on a row or a link starts. Nobody sees their title, so a page tells where to click. */
const CLICK_ONLY = ["openConfigAttributes", "openDataTable", "openTopic", "openFunctionDoc"].map((name) => `argano.bml.${name}`);

test("every command has a text and a page that names it", () => {
  const commands: { command: string; title: string }[] = manifest.contributes.commands;
  const texts = COMMAND_TEXTS as Record<string, readonly [string, string]>;
  assert.deepEqual(Object.keys(texts).sort(), commands.map(({ command }) => command.replace("argano.bml.", "")).sort());
  for (const [title, first] of COMMAND_GROUPS) assert.ok(first in texts, `${title} starts with ${first}`);
  const silent = commands.filter(({ command, title }) => !CLICK_ONLY.includes(command) && !byRef.get(texts[command.replace("argano.bml.", "")][0])?.text.includes(title.replace(/ \(WIP\)$/, "")));
  assert.deepEqual(silent.map(({ command, title }) => `${title}: ${texts[command.replace("argano.bml.", "")][0]}`), [], "the page of a command must name it");
});

test("every setting has a text", () => {
  const described = SETTING_GROUPS.flatMap(({ settings }) => Object.keys(settings));
  assert.deepEqual(described.sort(), Object.keys(manifest.contributes.configuration.properties).sort());
});

test("the pages made from package.json are up to date, and every page ends with links to the guides", () => {
  for (const [path, text] of referencePages()) assert.equal(read(path), text, `${path}: run node scripts/guide/build-reference.ts`);
});

test("the Checks page describes every rule", () => {
  const rules: string[] = JSON.parse(read("resources/schemas/bmlrules.schema.json")).properties.rules.propertyNames.enum;
  const text = byRef.get("user-guide/checks")?.text ?? "";
  assert.deepEqual(rules.filter((rule) => !text.includes(`\`${rule}\``)), []);
});

test("Help on every page of the extension leads to a guide page", () => {
  for (const ref of Object.values(HELP)) assert.ok(byRef.has(ref), ref);
});

test("the walkthrough of VS Code links to pages that exist", () => {
  for (const name of readdirSync(`${root}resources/walkthrough`)) {
    const [, args] = /command:argano\.bml\.openGuidePage\?([^)]+)\)/.exec(read(`resources/walkthrough/${name}`)) ?? assert.fail(`${name} has no link to a guide`);
    const [ref] = JSON.parse(decodeURIComponent(args)) as string[];
    assert.ok(byRef.has(ref), `${name}: ${ref}`);
  }
});

test("each new release note links to its guide page, or says that no page is needed", () => {
  const sections = changelog.split(/^(?=## \d)/m).slice(1);
  const since = sections.findIndex((section) => section.startsWith("## 0.1.118"));
  assert.ok(since > 0);
  const notes = sections.slice(0, since).flatMap((section) => section.split("\n").filter((line) => line.startsWith("- ")));
  assert.deepEqual(notes.filter((note) => !note.includes(GUIDE_URL) && !note.includes("<!-- no guide -->")), []);
  assert.deepEqual(notes.flatMap((note) => brokenLinks(note, "")), []);
});

test('a page says "run" only for a command that the Command Palette offers', () => {
  const isHidden = new Set(manifest.contributes.menus.commandPalette.filter(({ when }: { when?: string }) => when === "false").map(({ command }: { command: string }) => command));
  const hidden = manifest.contributes.commands.filter(({ command }: { command: string }) => isHidden.has(command)).map(({ category, title }: { category?: string; title: string }) => `${category}: ${title}`);
  assert.ok(hidden.includes("BML: Validate on CPQ Server"));
  const wrong = pages.flatMap(({ ref, text }) => [...text.matchAll(/\brun \*\*([^*]+)\*\*/gi)].filter(([, title]) => hidden.includes(title)).map(([, title]) => `${ref}: ${title}`));
  assert.deepEqual(wrong, []);
});

test("the guides say where to get the extension and cover passwords, Settings Sync and upgrades", () => {
  const start = pages.filter(({ guide }) => guide === "Getting Started").map(({ text }) => text).join("\n");
  assert.match(start, /github\.com\/singhramandeep\/arganoCPQExtension\/releases/);
  assert.match(start, /Settings Sync/);
  assert.match(start, /passwords?/i);
  assert.match(start, /--install-extension/);
  assert.match(start, /Reload Window/);
});

test("the README points to the guides and the development notes exist", () => {
  const readme = read("README.md");
  assert.ok(readme.includes("BML: Open User Guide"));
  for (const { id } of guides) assert.ok(readme.includes(`resources/guide/README.md`) && readme.includes(`resources/guide/${id}/`), `README has no link to ${id}`);
  for (const path of picturesOf(readme)) assert.ok(existsSync(`${root}${path}`), path);
  const development = read("DEVELOPMENT.md");
  for (const script of ["npm run build", "npm test", "npm run e2e", "npm run package"]) assert.ok(development.includes(script), `DEVELOPMENT.md misses ${script}`);
});

test("CHANGELOG.md documents the current package version", () => {
  assert.match(changelog, new RegExp(`^## ${manifest.version.replace(/\./g, "\\.")}\\b`, "m"), `CHANGELOG.md is missing a section for ${manifest.version}`);
});

test("the release notes and the upgrade page say to run every setup step again", () => {
  assert.ok(changelog.includes(upgradeInstruction()));
  assert.ok(byRef.get("getting-started/upgrade")?.text.includes(upgradeInstruction()));
});
