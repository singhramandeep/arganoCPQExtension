// Keeps the user guide honest: it must mention every command and setting, and every image it shows must exist.

import { upgradeInstruction } from "../../src/shared/environment-setup.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
const read = (relative: string): string => readFileSync(`${root}${relative}`, "utf8");
const manifest = JSON.parse(read("package.json"));
const guide = read("resources/guide/user-guide.md");

test("the guide has the sections the install and test instructions need", () => {
  for (const heading of ["Requirements", "Install on a new PC", "Moving to a new PC", "Upgrade to a new version", "Set up your workspace", "Features", "Test the features", "Settings", "Troubleshooting"]) {
    assert.match(guide, new RegExp(`^## .*${heading}`, "m"), `missing section: ${heading}`);
  }
});

test("every command in the manifest is described in the guide as 'BML: <title>'", () => {
  for (const command of manifest.contributes.commands) {
    assert.ok(guide.includes(`BML: ${command.title}`), `guide does not mention BML: ${command.title}`);
  }
});

test("every setting in the manifest is described in the guide", () => {
  for (const key of Object.keys(manifest.contributes.configuration.properties)) {
    assert.ok(guide.includes(key), `guide does not mention ${key}`);
  }
});

test("every image the guide shows exists next to it", () => {
  const images = [...guide.matchAll(/!\[[^\]]*\]\(([^)]+)\)/g)].map((m) => m[1]);
  assert.ok(images.length >= 5, "the guide should include screenshots");
  for (const image of images) assert.ok(existsSync(`${root}resources/guide/${image}`), `missing image ${image}`);
});

test("the guide never hard-codes where the .vsix is downloaded from", () => {
  assert.doesNotMatch(guide, /https?:\/\/(?!code\.visualstudio\.com|[\w.-]*example\.com)/i, "only VS Code and example.com links are expected");
  assert.match(guide, /extension owner/i);
});

test("the guide covers passwords, Settings Sync and the version upgrade steps", () => {
  assert.match(guide, /passwords? (do|does) not sync|not synced|do not sync/i);
  assert.match(guide, /--install-extension/);
  assert.match(guide, /--uninstall-extension/);
  assert.match(guide, /Reload Window/);
});

test("the README points to the guide and the development notes exist", () => {
  assert.ok(read("README.md").includes("BML: Open User Guide"));
  const development = read("DEVELOPMENT.md");
  for (const script of ["npm run build", "npm test", "npm run e2e", "npm run package"]) assert.ok(development.includes(script), `DEVELOPMENT.md misses ${script}`);
});

test("the TODO still lists the GitHub release", () => {
  const todo = read("TODO.md");
  assert.match(todo, /GitHub release/i);
});

test("CHANGELOG.md documents the current package version", () => {
  const changelog = read("CHANGELOG.md");
  assert.match(changelog, new RegExp(`^## ${manifest.version.replace(/\./g, "\\.")}\\b`, "m"), `CHANGELOG.md is missing a section for ${manifest.version}`);
});

test("the release notes and the upgrade guide say to run every setup step again", () => {
  for (const path of ["../../CHANGELOG.md", "../../resources/guide/user-guide.md"]) {
    assert.ok(readFileSync(new URL(path, import.meta.url), "utf8").includes(upgradeInstruction()), path);
  }
});
