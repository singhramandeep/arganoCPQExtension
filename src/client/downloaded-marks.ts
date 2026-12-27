// Which libraries of All Code are also among the downloaded libraries, for the rows of the Explorer. Paired as in Compare Libraries.

import { normalizePath } from "../shared/pathing.ts";
import { isProcessSelected } from "../shared/selected-processes.ts";
import type { SelectedProcesses } from "../shared/selected-processes.ts";
import { compareLibraries } from "./commands/compare-libraries.ts";
import { processFolders } from "./commands/pick-process.ts";

export interface DownloadedMark {
  /** `in Util Libraries, different code` */
  text: string;
  /** The downloaded library; null when several have the name and it is not certain which one it is. */
  library: { path: string; variableName: string } | null;
}

const keyOf = (path: string): string => normalizePath(path).toLowerCase();

/** The marks of one environment, by the path of the file in All Code. */
export class DownloadedMarks {
  private readonly marks = new Map<string, DownloadedMark>();

  constructor(root: string, selected: SelectedProcesses) {
    const processes = processFolders(root).filter((name) => isProcessSelected(name, selected));
    const [util, ...commerce] = compareLibraries(root, processes.map((name) => ({ name, title: name })));
    for (const [place, folders] of [["Util Libraries", [util]], ["Commerce", commerce]] as const) {
      for (const { state, local, allCode } of folders.flatMap(({ pairs }) => pairs)) {
        if (allCode === null || state === "onlyAllCode") continue;
        const text = `in ${place}${state === "different" ? ", different code" : state === "notCertain" ? ", not certain which" : ""}`;
        this.marks.set(keyOf(allCode.path), { text, library: local === null ? null : { path: local.path, variableName: local.variableName } });
      }
    }
  }

  of(path: string): DownloadedMark | undefined {
    return this.marks.get(keyOf(path));
  }
}
