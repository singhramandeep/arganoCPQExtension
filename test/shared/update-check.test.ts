import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import {
  checksumIn, claimNames, downloadUrl, editorOf, fileProblem, installedAfter, isCheckDue, isDownloadAddress, isLeftover, nothingNewText, updateState, versionOfRedirect,
} from "../../src/shared/update-check.ts";
import { compareVersions } from "../../src/shared/versions.ts";
import { createZip } from "../../src/shared/zip.ts";

const HOUR = 3_600_000;
const release = "https://github.com/singhramandeep/arganoCPQExtension/releases/tag/";
const state = (running: string, newest: string, installedLater: string | null = null) => updateState({ running, newest, installedLater });

test("versions are compared as numbers", () => {
  assert.ok(compareVersions("0.1.99", "0.1.126") < 0);
  assert.ok(compareVersions("0.2.0", "0.1.126") > 0);
  assert.equal(compareVersions("0.1.126", "0.1.126"), 0);
});

test("the newest version is read only from a release tag of this repository", () => {
  assert.equal(versionOfRedirect(`${release}v0.1.126`), "0.1.126");
  for (const wrong of [null, "", `${release}v0.1.126-beta`, `${release}0.1.126`, `${release}v0.1`, `${release}v0.1.126/x`, "https://github.com/someone/arganoCPQExtension/releases/tag/v0.1.126", "https://example.com/v0.1.126", "https://github.com/login"]) {
    assert.equal(versionOfRedirect(wrong), null, String(wrong));
  }
});

test("a higher release is available; the same or a lower one is not", () => {
  assert.deepEqual(state("0.1.99", "0.1.126"), { kind: "available", version: "0.1.126" });
  assert.deepEqual(state("0.1.126", "0.1.126"), { kind: "current" });
  assert.deepEqual(state("0.1.127", "0.1.126"), { kind: "ahead" });
});

test("a version installed after the window started needs only a reload, unless a still newer one is out", () => {
  assert.deepEqual(state("0.1.126", "0.1.127", "0.1.127"), { kind: "reload", version: "0.1.127" });
  assert.deepEqual(state("0.1.126", "0.1.126", "0.1.127"), { kind: "reload", version: "0.1.127" });
  assert.deepEqual(state("0.1.126", "0.1.128", "0.1.127"), { kind: "available", version: "0.1.128" });
  assert.deepEqual(state("0.1.126", "0.1.126", "0.1.125"), { kind: "current" }, "an older version was installed again");
});

test("only folders of this extension that are newer than the window count as installed later", () => {
  const folder = (version: string, createdAt: number, id = "argano.argano-oracle-cpq-bml") => ({ name: `${id}-${version}`, createdAt });
  assert.equal(installedAfter([folder("0.1.127", 900), folder("0.1.126", 100)], 1000), null, "a folder of another profile");
  assert.equal(installedAfter([folder("0.1.99", 1100), folder("0.1.127", 1100)], 1000), "0.1.127");
  assert.equal(installedAfter([folder("0.1.127", 1100, "someone.argano-oracle-cpq-bml"), folder("0.1.127-old", 1100)], 1000), null);
});

test("the command says that nothing is new", () => {
  assert.equal(nothingNewText("current", "0.1.126", "0.1.126"), "You have the newest version of Oracle CPQ BML Workbench (0.1.126).");
  assert.equal(nothingNewText("ahead", "0.1.127", "0.1.126"), "You have 0.1.127, which is newer than the latest release (0.1.126).");
});

test("a window looks at its start and again after 24 hours, also when the computer slept", () => {
  assert.equal(isCheckDue(null, 0), true);
  assert.equal(isCheckDue(0, 23 * HOUR), false);
  assert.equal(isCheckDue(0, 24 * HOUR - 50), true, "a timer that is a moment early must not wait another hour");
  assert.equal(isCheckDue(0, 80 * HOUR), true);
});

test("old claims and downloads are left over, newer downloads are not", () => {
  const now = 1000 * HOUR;
  assert.equal(isLeftover(claimNames("0.1.127", now - 25 * HOUR).own, "0.1.126", now), true);
  assert.equal(isLeftover(claimNames("0.1.127", now - HOUR).own, "0.1.126", now), false);
  assert.equal(isLeftover("0.1.126-abc", "0.1.126", now), true);
  assert.equal(isLeftover("0.1.99-abc", "0.1.126", now), true);
  assert.equal(isLeftover("0.1.127-abc", "0.1.126", now), false);
  assert.equal(isLeftover("something else", "0.1.126", now), false);
});

const vsix = (manifest: object): Uint8Array => createZip([{ path: "extension/package.json", data: new TextEncoder().encode(JSON.stringify(manifest)) }]);
const OURS = { publisher: "argano", name: "argano-oracle-cpq-bml", version: "0.1.127" };
const sha = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex");
const problem = (manifest: object): string | null => fileProblem(vsix(manifest), sha(vsix(manifest)), "0.1.127");

test("only the offered version of this extension, with the right checksum, may be installed", () => {
  assert.equal(problem(OURS), null);
  assert.match(fileProblem(vsix(OURS), sha(new Uint8Array([1])), "0.1.127") ?? "", /checksum is not the one from GitHub/);
  assert.match(fileProblem(vsix(OURS), null, "0.1.127") ?? "", /no checksum/);
  assert.match(problem({ ...OURS, name: "other" }) ?? "", /is not Oracle CPQ BML Workbench/);
  assert.match(problem({ ...OURS, publisher: "someone" }) ?? "", /is not Oracle CPQ BML Workbench/);
  assert.match(problem({ ...OURS, version: "0.1.125" }) ?? "", /holds version 0\.1\.125/);
  const text = new TextEncoder().encode("not a zip");
  assert.match(fileProblem(text, sha(text), "0.1.127") ?? "", /is not Oracle CPQ BML Workbench/);
});

test("the publisher and name are those of package.json", () => {
  const manifest = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8"));
  assert.deepEqual([manifest.publisher, manifest.name], [OURS.publisher, OURS.name]);
});

test("the checksum is that of the file with exactly the expected name", () => {
  const hex = "a".repeat(64);
  const asset = (name: string, digest: unknown) => ({ name, digest });
  assert.equal(checksumIn({ assets: [asset("other.vsix", `sha256:${"b".repeat(64)}`), asset("argano-oracle-cpq-bml-0.1.127.vsix", `sha256:${hex}`)] }, "0.1.127"), hex);
  for (const wrong of [null, {}, { assets: [null] }, { assets: [asset("argano-oracle-cpq-bml-0.1.126.vsix", `sha256:${hex}`)] }, { assets: [asset("argano-oracle-cpq-bml-0.1.127.vsix", null)] }, { assets: [asset("argano-oracle-cpq-bml-0.1.127.vsix", `md5:${hex}`)] }]) {
    assert.equal(checksumIn(wrong, "0.1.127"), null);
  }
});

test("a download goes only to the two addresses of GitHub, over https", () => {
  assert.equal(downloadUrl("0.1.127"), "https://github.com/singhramandeep/arganoCPQExtension/releases/download/v0.1.127/argano-oracle-cpq-bml-0.1.127.vsix");
  assert.equal(isDownloadAddress(downloadUrl("0.1.127")), true);
  assert.equal(isDownloadAddress("https://release-assets.githubusercontent.com/x?y=z"), true);
  for (const wrong of ["http://github.com/x", "https://github.com.example.com/x", "https://github.com:8443/x", "https://github.com@example.com/", "https://me:secret@github.com/", "file:///c:/x", "/x", ""]) {
    assert.equal(isDownloadAddress(wrong), false, wrong);
  }
});

test("texts use the name and the terminal command of the editor", () => {
  assert.deepEqual(editorOf("Visual Studio Code"), { name: "VS Code", command: "code" });
  assert.deepEqual(editorOf("Visual Studio Code - Insiders"), { name: "VS Code Insiders", command: "code-insiders" });
  assert.deepEqual(editorOf("Cursor"), { name: "Cursor", command: "cursor" });
  assert.deepEqual(editorOf("Antigravity IDE"), { name: "Antigravity IDE", command: "antigravity-ide" });
  assert.deepEqual(editorOf("Somebody's Editor"), { name: "Somebody's Editor", command: null });
});
