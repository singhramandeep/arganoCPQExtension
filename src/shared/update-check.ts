// New versions of the extension: which one is newest, what the user is told, and whether a downloaded file may be installed.
// Pure: src/client/update-source.ts asks GitHub, src/client/update-notice.ts shows the messages.

import { createHash } from "node:crypto";
import { detectIde } from "./ai-knowledge.ts";
import { extractZip } from "./zip.ts";

const REPO = "singhramandeep/arganoCPQExtension";
export const REPO_URL = `https://github.com/${REPO}`;
export const RELEASES_URL = `${REPO_URL}/releases`;
/** Answers with a redirect to the newest release, without drafts and pre-releases. It has no limit for each network, unlike GitHub's API. */
export const LATEST_RELEASE_URL = `${RELEASES_URL}/latest`;

export const PRODUCT = "Oracle CPQ BML Workbench";
const PUBLISHER = "argano";
const NAME = "argano-oracle-cpq-bml";
/** The folder of an installed version is this and the version. */
const FOLDER_PREFIX = `${PUBLISHER}.${NAME}-`;

export const releaseUrl = (version: string): string => `${RELEASES_URL}/tag/v${version}`;
export const vsixName = (version: string): string => `${NAME}-${version}.vsix`;
export const downloadUrl = (version: string): string => `${RELEASES_URL}/download/v${version}/${vsixName(version)}`;
export const releaseApiUrl = (version: string): string => `https://api.github.com/repos/${REPO}/releases/tags/v${version}`;

const DOWNLOAD_HOSTS: readonly string[] = ["github.com", "release-assets.githubusercontent.com"];

/** Whether the download may go to this address, also after a redirect. */
export function isDownloadAddress(address: string): boolean {
  if (!URL.canParse(address)) return false;
  const { protocol, host, username, password } = new URL(address);
  return protocol === "https:" && DOWNLOAD_HOSTS.includes(host) && username === "" && password === "";
}

const VERSION = /^\d+\.\d+\.\d+$/;

/** Below 0 when `a` is the lower version. The parts are numbers: 0.1.99 is lower than 0.1.126. */
export function compareVersions(a: string, b: string): number {
  const [left, right] = [a, b].map((version) => version.split(".").map(Number));
  return left.map((part, i) => part - right[i]).find((difference) => difference !== 0) ?? 0;
}

/** The version in the address that `LATEST_RELEASE_URL` sends us to, or null when it is not a release of this extension. */
export function versionOfRedirect(location: string | null): string | null {
  const start = releaseUrl("");
  if (location === null || !location.startsWith(start)) return null;
  const version = location.slice(start.length);
  return VERSION.test(version) ? version : null;
}

/** The SHA-256 that GitHub gives for the `.vsix` of a release, from the answer of `releaseApiUrl`. */
export function checksumIn(release: unknown, version: string): string | null {
  const assets = (release as { assets?: unknown } | null)?.assets;
  if (!Array.isArray(assets)) return null;
  const asset = (assets as ({ name?: unknown; digest?: unknown } | null)[]).find((a) => a?.name === vsixName(version));
  return typeof asset?.digest === "string" ? (/^sha256:([0-9a-f]{64})$/i.exec(asset.digest)?.[1].toLowerCase() ?? null) : null;
}

/** Why the file must not be installed, as the end of a sentence; null when it may be. */
export function fileProblem(bytes: Uint8Array, checksum: string | null, version: string): string | null {
  if (checksum === null) return "GitHub gave no checksum for the file, so it cannot be checked";
  if (createHash("sha256").update(bytes).digest("hex") !== checksum) return "the downloaded file is damaged or was changed, because its checksum is not the one from GitHub";
  let manifest: { publisher?: unknown; name?: unknown; version?: unknown } | null;
  try {
    const entry = extractZip(bytes).find((file) => file.path === "extension/package.json");
    manifest = entry === undefined ? null : JSON.parse(new TextDecoder().decode(entry.data));
  } catch {
    manifest = null;
  }
  if (manifest?.publisher !== PUBLISHER || manifest.name !== NAME) return `the downloaded file is not ${PRODUCT}`;
  return manifest.version === version ? null : `the downloaded file holds version ${String(manifest.version)}`;
}

export interface ExtensionFolder {
  name: string;
  createdAt: number;
}

/** The version in the name of a folder with an installed extension, or null when it is another extension. */
export function versionOfFolder(name: string): string | null {
  const version = name.startsWith(FOLDER_PREFIX) ? name.slice(FOLDER_PREFIX.length) : "";
  return VERSION.test(version) ? version : null;
}

/**
 * The highest version that was installed after this window started. An older folder does not count: the profiles of
 * VS Code share the folder, so it can belong to another profile, and a reload would then change nothing.
 */
export function installedAfter(folders: readonly ExtensionFolder[], startedAt: number): string | null {
  const versions = folders.flatMap(({ name, createdAt }) => {
    const version = createdAt > startedAt ? versionOfFolder(name) : null;
    return version === null ? [] : [version];
  });
  return versions.sort(compareVersions).at(-1) ?? null;
}

export type UpdateState = { kind: "reload" | "available"; version: string } | { kind: "current" | "ahead" };

export function updateState({ running, newest, installedLater }: { running: string; newest: string; installedLater: string | null }): UpdateState {
  if (installedLater !== null && compareVersions(installedLater, running) > 0 && compareVersions(installedLater, newest) >= 0) return { kind: "reload", version: installedLater };
  const difference = compareVersions(newest, running);
  if (difference > 0) return { kind: "available", version: newest };
  return { kind: difference === 0 ? "current" : "ahead" };
}

export const availableText = (version: string, running: string): string => `${PRODUCT} ${version} is available. You have ${running}.`;
export const installedText = (version: string): string => `Version ${version} is installed. Reload the window to use it.`;

/** What the command says when there is nothing to install. */
export const nothingNewText = (kind: "current" | "ahead", running: string, newest: string): string =>
  kind === "current" ? `You have the newest version of ${PRODUCT} (${running}).` : `You have ${running}, which is newer than the latest release (${newest}).`;

const DAY_MS = 24 * 60 * 60_000;
const MINUTE_MS = 60_000;

/** Whether a window looks again. `last` is the time of its last attempt, also one that failed. A minute early counts: the next look at the clock is an hour later. */
export const isCheckDue = (last: number | null, now: number): boolean => last === null || now - last >= DAY_MS - MINUTE_MS;

/** The file that a window creates to show a message, so that no other window shows it too. `before` is that of a window one minute earlier. */
export function claimNames(version: string, now: number): { own: string; before: string } {
  const minute = Math.floor(now / MINUTE_MS);
  return { own: `shown-${version}-${minute}`, before: `shown-${version}-${minute - 1}` };
}

/** Whether a file or folder of the updates folder can go: a claim older than a day, or a download that is not newer than this version. */
export function isLeftover(name: string, running: string, now: number): boolean {
  const claim = /^shown-.+-(\d+)$/.exec(name);
  if (claim !== null) return now - Number(claim[1]) * MINUTE_MS > DAY_MS;
  const download = /^(\d+\.\d+\.\d+)-/.exec(name);
  return download !== null && compareVersions(download[1], running) <= 0;
}

export interface Editor {
  name: string;
  /** Its command in a terminal; null for an editor we do not know. */
  command: string | null;
}

/** The editor, from `vscode.env.appName`. */
export function editorOf(appName: string): Editor {
  const isInsiders = /insiders/i.test(appName);
  switch (detectIde(appName)) {
    case "vscode":
      return isInsiders ? { name: "VS Code Insiders", command: "code-insiders" } : { name: "VS Code", command: "code" };
    case "cursor":
      return { name: "Cursor", command: "cursor" };
    case "antigravity":
      return /\bide\b/i.test(appName) ? { name: "Antigravity IDE", command: "antigravity-ide" } : { name: "Antigravity", command: "antigravity" };
    default:
      return { name: appName, command: null };
  }
}
