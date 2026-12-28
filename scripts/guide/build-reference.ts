// Writes the pages of the User Guide that list every setting and command, and the contents page for GitHub.
// Run after a change of package.json, contents.json, a page title or the texts beside this file: node scripts/guide/build-reference.ts
// test/resources/guide.test.ts fails when a page is out of date or a text is missing.

import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { readGuidePages, titleOf, withFooter } from "../../src/shared/guides.ts";
import type { GuideInfo } from "../../src/shared/guides.ts";
import { COMMAND_GROUPS, COMMAND_TEXTS } from "./commands.ts";
import { SETTING_GROUPS } from "./settings.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));
const read = (path: string): string => readFileSync(`${root}${path}`, "utf8").replace(/\r\n/g, "\n");

interface MenuEntry {
  command?: string;
  submenu?: string;
  when?: string;
}

interface Manifest {
  contributes: {
    commands: { command: string; title: string }[];
    keybindings: { command: string; key: string }[];
    menus: Record<string, MenuEntry[]>;
    configuration: { properties: Record<string, { default: unknown; enum?: string[]; scope?: string }> };
  };
}

const keyName = (key: string): string => key.split("+").map((part) => part[0].toUpperCase() + part.slice(1)).join("+");

/** Where a user finds each command, from the menus of package.json. */
function placesOf({ contributes: { menus } }: Manifest, command: string): string {
  const has = (menu: string): boolean => (menus[menu] ?? []).some((entry) => entry.command === command);
  const inPalette = (menus.commandPalette ?? []).find((entry) => entry.command === command)?.when !== "false";
  const places = [
    inPalette ? "Command Palette" : "",
    has("editor/title") ? "Editor, top right" : "",
    has("argano.bml.contextMenu") ? "Right-click > BML" : "",
    has("view/item/context") ? "CPQ Explorer, on a row" : "",
    has("argano.bml.commerceOperations") ? "CPQ Explorer, right-click a process" : "",
    has("view/title") ? "CPQ Explorer, title" : "",
  ].filter((place) => place !== "");
  return places.length === 0 ? "Buttons and links" : places.join("; ");
}

function commandsPage(manifest: Manifest): string {
  const { commands, keybindings } = manifest.contributes;
  const titles = new Map(commands.map(({ command, title }) => [command, title]));
  const rowOf = ([name, [page, does]]: [string, readonly [string, string]]): string => {
    const command = `argano.bml.${name}`;
    const key = keybindings.find((binding) => binding.command === command)?.key;
    const text = page === "user-guide/commands" ? does : `${does} [Read more](../${page}.md)`;
    return `| **BML: ${titles.get(command)}** | ${text} | ${placesOf(manifest, command)}${key === undefined ? "" : `; \`${keyName(key)}\``} |`;
  };
  const rows = Object.entries(COMMAND_TEXTS);
  const starts = COMMAND_GROUPS.map(([, first]) => rows.findIndex(([name]) => name === first));
  const groups = COMMAND_GROUPS.map(([title], i) => `## ${title}\n\n| Command | What it does | Where |\n| --- | --- | --- |\n${rows.slice(starts[i], starts[i + 1]).map(rowOf).join("\n")}`);
  return `# All commands

Press \`Ctrl+Shift+P\` and type \`BML:\` to start a command from the **Command Palette**. It shows only the commands that work at that moment. **Where** says where else to find a command. On macOS, use \`Cmd\` in place of \`Ctrl\`.

${groups.join("\n\n")}
`;
}

function defaultText(value: unknown): string {
  if (value === true) return "on";
  if (value === false) return "off";
  if (value === "" || (Array.isArray(value) && value.length === 0)) return "empty";
  return `\`${String(value)}\``;
}

function settingsPage({ contributes: { configuration } }: Manifest): string {
  const settingOf = ([key, { what, why, effect }]: [string, { what: string; why: string; effect: string }]): string => {
    const { default: standard, enum: values, scope } = configuration.properties[key];
    const facts = [`Default: ${defaultText(standard)}`, values === undefined ? "" : `Values: ${values.map((value) => `\`${value}\``).join(", ")}`, scope === "application" ? "Only in your user settings" : ""].filter((fact) => fact !== "");
    return `### \`${key}\`\n\n${what}\n\n- ${facts.join(". ")}.\n- **Why change it:** ${why}\n- **Effect:** ${effect}`;
  };
  return `# All settings

Choose **File > Preferences > Settings** (\`Ctrl+,\`) and type \`argano.bml\`.

![Settings of the extension](../images/settings.webp)

**User** settings work in every folder. **Workspace** settings work only in this folder and win over the user settings. A setting marked "only in your user settings" cannot be changed by a folder that you open.

${SETTING_GROUPS.map(({ title, settings }) => `## ${title}\n\n${Object.entries(settings).map(settingOf).join("\n\n")}`).join("\n\n")}

## Settings of VS Code for BML

For \`.bml\` files the extension uses tabs and does not format when you save. To change that:

\`\`\`json
"[bml]": { "editor.formatOnSave": true, "editor.insertSpaces": true }
\`\`\`
`;
}

/** The start page on GitHub; the extension has its own. */
function contentsPage(guides: readonly GuideInfo[], pages: ReadonlyMap<string, string>): string {
  const texts = guides.map(({ id, title, summary, sections }) => {
    const lists = sections.map((section) => `**${section.title}**\n\n${section.pages.map((name) => `- [${pages.get(`${id}/${name}`)}](${id}/${name}.md)`).join("\n")}`);
    return `## ${title}\n\n${summary}\n\n${lists.join("\n\n")}`;
  });
  return `# Oracle CPQ BML Workbench guides\n\nIn the extension, run **BML: Open User Guide**.\n\n${texts.join("\n\n")}\n`;
}

/** Every page, by its path below the root of the repository: the generated ones, and the others with the links at their end. */
export function referencePages(): Map<string, string> {
  const manifest = JSON.parse(read("package.json")) as Manifest;
  const { guides } = JSON.parse(read("resources/guide/contents.json")) as { guides: GuideInfo[] };
  const generated = new Map([
    ["user-guide/commands", commandsPage(manifest)],
    ["user-guide/settings", settingsPage(manifest)],
  ]);
  const pages = readGuidePages(guides, (ref) => generated.get(ref) ?? read(`resources/guide/${ref}.md`));
  const titles = new Map(pages.map(({ ref, text }) => [ref, titleOf(text)]));
  return new Map([...pages.map(({ ref, text }) => [`resources/guide/${ref}.md`, withFooter(text, guides)] as const), ["resources/guide/README.md", contentsPage(guides, titles)] as const]);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  for (const [path, text] of referencePages()) {
    if (read(path) === text) continue;
    writeFileSync(`${root}${path}`, text);
    console.log(`wrote ${path}`);
  }
}
