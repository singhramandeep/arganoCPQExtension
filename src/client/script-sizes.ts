// Counts the lines of Scripts on disk. A file is read again only when it changed.

import { readFile, stat } from "node:fs/promises";
import { countLines } from "../shared/script-size.ts";
import type { ScriptSize } from "../shared/script-size.ts";

export class ScriptSizes {
  private readonly sizes = new Map<string, { stamp: string; size: ScriptSize }>();
  private readonly read: (path: string) => Promise<string>;

  constructor(read: (path: string) => Promise<string> = (path) => readFile(path, "utf8")) {
    this.read = read;
  }

  /** Null when the file is gone or cannot be read. */
  async of(path: string): Promise<ScriptSize | null> {
    try {
      const { mtimeMs, size: bytes } = await stat(path);
      const stamp = `${mtimeMs}:${bytes}`;
      const known = this.sizes.get(path);
      if (known?.stamp === stamp) return known.size;
      const size = countLines(await this.read(path));
      this.sizes.set(path, { stamp, size });
      return size;
    } catch {
      this.sizes.delete(path);
      return null;
    }
  }
}
