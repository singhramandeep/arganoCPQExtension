// Reads the guides that ship with the extension.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { readGuidePages } from "../shared/guides.ts";
import type { GuideInfo, GuidePage } from "../shared/guides.ts";

export interface LoadedGuides {
  guides: GuideInfo[];
  pages: GuidePage[];
}

let loaded: LoadedGuides | null = null;

/** Read once: the files change only with a new version of the extension. */
export function loadGuides(resources: string): LoadedGuides {
  if (loaded === null) {
    const folder = join(resources, "guide");
    const { guides } = JSON.parse(readFileSync(join(folder, "contents.json"), "utf8")) as { guides: GuideInfo[] };
    loaded = { guides, pages: readGuidePages(guides, (ref) => readFileSync(join(folder, `${ref}.md`), "utf8")) };
  }
  return loaded;
}
