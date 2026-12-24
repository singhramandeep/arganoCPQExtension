// The metadata files the AI tools may use: those of every environment, without the commerce processes that are not selected.

import * as vscode from "vscode";
import { METADATA_GLOB } from "../shared/metadata-locator.ts";
import { isInUnselectedProcess } from "../shared/selected-processes.ts";
import type { SelectedProcesses } from "../shared/selected-processes.ts";
import type { EnvironmentService } from "./environment-service.ts";

export async function findMetadataPaths(service: EnvironmentService): Promise<string[]> {
  const files = await vscode.workspace.findFiles(METADATA_GLOB, "**/node_modules/**", 2000);
  const byRoot = new Map<string, SelectedProcesses>();
  return files
    .map((uri) => uri.fsPath)
    .filter((path) => {
      const root = /^(.*)[\\/]metadata[\\/]/i.exec(path)?.[1] ?? path;
      let selected = byRoot.get(root);
      if (selected === undefined) {
        selected = service.selectedProcesses(path);
        byRoot.set(root, selected);
      }
      return !isInUnselectedProcess(path, selected);
    });
}
