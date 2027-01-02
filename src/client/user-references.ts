// Searches the scripts of an environment for its user groups and CPQ users. It never calls CPQ, and it writes and logs
// nothing: the result names people, so the caller keeps it in memory only.

import { existsSync } from "node:fs";
import { join } from "node:path";
import * as vscode from "vscode";
import { withPauses } from "../shared/breathe.ts";
import type { UsersAndGroups } from "../shared/cpq-users.ts";
import { ENV_MARKER } from "../shared/environments.ts";
import { isInUnselectedProcess } from "../shared/selected-processes.ts";
import type { SelectedProcesses } from "../shared/selected-processes.ts";
import { COUNT_SERVER_SCRIPTS_SETTING } from "../shared/server-scripts.ts";
import { userReferencesWork } from "../shared/user-references.ts";
import type { UserReferences } from "../shared/user-references.ts";
import type { EnvironmentService } from "./environment-service.ts";
import { downloadedSources, openEditorMap, serverSources } from "./script-sources.ts";
import type { ScriptSource } from "./script-sources.ts";
import { readAllCodeIndex } from "./workspace-target.ts";

/** The references, and what was searched, so that "No reference found" can say what is missing. */
export interface FoundUserReferences extends UserReferences {
  /** The number of downloaded scripts; 0 before Download Code. */
  downloaded: number;
  /** Whether rules and actions were searched: Get All Code did not run, or the setting leaves them out. */
  serverScripts: "counted" | "noAllCode" | "off";
}

function serverScriptsState(root: string): FoundUserReferences["serverScripts"] {
  if (vscode.workspace.getConfiguration().get<boolean>(COUNT_SERVER_SCRIPTS_SETTING) === false) return "off";
  return readAllCodeIndex(root).files.size > 0 ? "counted" : "noAllCode";
}

/** `root` is the folder of the environment. Fails when a script cannot be read, because the result would then be incomplete. */
export async function findUserReferences(
  root: string,
  data: Pick<UsersAndGroups, "groups" | "users">,
  service: Pick<EnvironmentService, "selectedProcessesIn">,
): Promise<FoundUserReferences> {
  const selected: SelectedProcesses = service.selectedProcessesIn(root);
  const openEditors = openEditorMap();
  // A folder with its own marker file is another environment, or an old second copy of this one.
  const isSkipped = (folder: string): boolean => isInUnselectedProcess(`${folder}/`, selected) || existsSync(join(folder, ENV_MARKER));
  let downloaded = 0;
  function* scripts(): Generator<ScriptSource, void> {
    for (const source of downloadedSources(root, openEditors, isSkipped)) {
      downloaded++;
      yield source;
    }
    yield* serverSources(root, openEditors, selected);
  }
  const found = await withPauses(userReferencesWork(data, scripts()));
  return { ...found, downloaded, serverScripts: serverScriptsState(root) };
}
