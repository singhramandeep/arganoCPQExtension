// The Metadata Files group of an Environment: the files a developer reads or adds User Descriptions to, and the Setup step that creates each.

import { setupStepTitle } from "./environment-setup.ts";
import type { SetupStepAction } from "./environment-setup.ts";
import { environmentFolderName } from "./environments.ts";
import { SYSTEM_ATTRIBUTES_MD } from "./system-attributes.ts";

export interface MetadataFile {
  name: string;
  /** Folders and name below the environment's folder. */
  segments: string[];
  /** The commerce process the file belongs to. */
  process?: string;
  step: SetupStepAction;
}

/** `processes`: only the ones the Explorer shows, so a process that is not selected is never listed (ADR 0011). */
export function metadataFiles(processes: readonly string[]): MetadataFile[] {
  const file = (name: string, step: SetupStepAction, process?: string): MetadataFile => ({
    name,
    segments: ["metadata", ...(process === undefined ? [] : [environmentFolderName(process)]), name],
    ...(process === undefined ? {} : { process }),
    step,
  });
  return [
    file("library-directory.md", "downloadEnvironment"),
    file(SYSTEM_ATTRIBUTES_MD, "fetchSystemAttributes"),
    ...processes.map((process) => file("common-variables.md", "analyzeCode", process)),
  ];
}

/** The text beside the file name. */
export function metadataFileDescription(file: MetadataFile, exists: boolean): string {
  return [...(file.process === undefined ? [] : [file.process]), ...(exists ? [] : [`Not created yet. ${setupStepTitle(file.step)}`])].join(" · ");
}
