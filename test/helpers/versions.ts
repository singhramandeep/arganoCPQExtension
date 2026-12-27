// A real tracker and a real store of versions in a temporary folder, for commands that write what CPQ sent.
// Import it after vscode-stub.ts, or after another stand-in for "vscode".

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { EnvironmentService } from "../../src/client/environment-service.ts";
import type { ScriptVersions as Versions } from "../../src/client/script-versions.ts";
import type { ValidationTracker as Tracker } from "../../src/client/validation-tracker.ts";

const { ScriptVersions } = await import("../../src/client/script-versions.ts");
const { ValidationTracker } = await import("../../src/client/validation-tracker.ts");

const folders: string[] = [];
process.on("exit", () => folders.forEach((folder) => rmSync(folder, { recursive: true, force: true })));

/** Outside the workspace, as in VS Code. */
export function versionsFolder(): string {
  const folder = mkdtempSync(join(tmpdir(), "bml-versions-"));
  folders.push(folder);
  return folder;
}

export const newVersions = (folder = versionsFolder()): Versions => new ScriptVersions(folder);

export function applyDeps(service: EnvironmentService): { tracker: Tracker; versions: Versions } {
  const stored: Record<string, unknown> = {};
  const memento = { get: (key: string, fallback: unknown) => stored[key] ?? fallback, update: async (key: string, value: unknown) => void (stored[key] = structuredClone(value)) };
  return { tracker: new ValidationTracker(memento as never, service), versions: newVersions() };
}
