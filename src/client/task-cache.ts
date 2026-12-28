// The Task cache: the last task list of each environment and the task files that the user opened, on this computer. They can hold
// customer data, so they lie in VS Code's own storage, never in the workspace, a log or an AI tool. This module alone reads and
// writes them (ADR 0015).

import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { mkdir, rename, rm, utimes, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { TASK_CACHE_FOLDER } from "../shared/pathing.ts";
import { DAY_MS, TASK_CACHE_DAYS } from "../shared/task-table.ts";
import type { TaskList } from "../shared/task-table.ts";

export const MAX_CACHED_FILE = 50 * 1024 * 1024;
export const MAX_TASK_CACHE = 200 * 1024 * 1024;
const HOUR_MS = 60 * 60 * 1000;
/** Another form of the list in a later version of the extension starts with an empty cache. */
const FORM = 1;
const LIST = "list.json";

/** Whose tasks they are. `site`: address and login, so that a changed environment never shows the tasks of another site. */
export interface CacheOwner {
  customer: string;
  environment: string;
  site: string;
}

export interface CachedFile {
  contentType: string;
  data: Uint8Array;
  /** When CPQ sent it. */
  at: number;
}

const hash = (...parts: string[]): string => createHash("sha256").update(JSON.stringify(parts)).digest("hex").slice(0, 24);
const environmentPart = (customer: string, environment: string): string => hash(customer.toLowerCase(), environment.toLowerCase());
const folderName = ({ customer, environment, site }: CacheOwner): string => `${environmentPart(customer, environment)}-${hash(site)}`;

function namesIn(folder: string): string[] {
  try {
    return readdirSync(folder);
  } catch {
    return [];
  }
}

/**
 * Puts a finished file in place of another one. Windows refuses that while another window or a virus scanner has the old one
 * open; when it stays open, the text goes into the old file. A reader that then sees half of it finds no cache, which is safe.
 */
async function replace(from: string, to: string, data: string | Uint8Array): Promise<void> {
  for (let tries = 1; tries <= 4; tries++) {
    try {
      return await rename(from, to);
    } catch (error) {
      if (!["EPERM", "EACCES", "EBUSY"].includes((error as NodeJS.ErrnoException).code ?? "")) break;
      await new Promise((resolve) => setTimeout(resolve, 20 * tries));
    }
  }
  await rm(from, { force: true });
  await writeFile(to, data);
}

interface Stored {
  path: string;
  bytes: number;
  usedAt: number;
}

export class TaskCache {
  private readonly root: string;
  /** One change after the other, so that a clear is never followed by a write that was asked for before it. */
  private queue: Promise<unknown> = Promise.resolve();

  constructor(storage: string) {
    this.root = join(storage, TASK_CACHE_FOLDER);
  }

  /** Undefined when there is none or it cannot be read. */
  readList(owner: CacheOwner): TaskList | undefined {
    const file = join(this.root, folderName(owner), LIST);
    try {
      const { form, list } = JSON.parse(readFileSync(file, "utf8")) as { form: number; list: TaskList };
      if (form !== FORM || !Array.isArray(list.records) || !Array.isArray(list.criteria) || typeof list.fetchedAt !== "number") return undefined;
      this.touch(file);
      return list;
    } catch {
      return undefined;
    }
  }

  writeList(owner: CacheOwner, list: TaskList): Promise<void> {
    return this.change(() => this.write(join(this.root, folderName(owner)), LIST, JSON.stringify({ form: FORM, list })));
  }

  readFile(owner: CacheOwner, task: string, name: string): CachedFile | null {
    const file = join(this.root, folderName(owner), hash(task, name));
    try {
      const { contentType, at } = JSON.parse(readFileSync(`${file}.json`, "utf8")) as { contentType: string; at: number };
      const data = new Uint8Array(readFileSync(file));
      this.touch(file);
      return { contentType, at, data };
    } catch {
      return null;
    }
  }

  /** When CPQ sent a file, without reading the file itself; null when it is not stored. */
  fileTime(owner: CacheOwner, task: string, name: string): number | null {
    try {
      const { at } = JSON.parse(readFileSync(join(this.root, folderName(owner), `${hash(task, name)}.json`), "utf8")) as { at: number };
      return typeof at === "number" ? at : null;
    } catch {
      return null;
    }
  }

  /** False for a file that is too large to keep. */
  async writeFile(owner: CacheOwner, task: string, name: string, file: CachedFile): Promise<boolean> {
    if (file.data.byteLength > MAX_CACHED_FILE) return false;
    const folder = join(this.root, folderName(owner));
    const id = hash(task, name);
    await this.change(async () => {
      await this.write(folder, id, file.data);
      // Last, because a file without it does not count as stored.
      await this.write(folder, `${id}.json`, JSON.stringify({ contentType: file.contentType, at: file.at }));
    });
    await this.prune();
    return true;
  }

  /** Bytes of one environment, or of all. */
  size(owner?: CacheOwner): number {
    return this.stored(owner === undefined ? undefined : folderName(owner)).reduce((sum, { bytes }) => sum + bytes, 0);
  }

  /** One environment, or all. */
  clear(owner?: CacheOwner): Promise<void> {
    return this.change(() => rm(owner === undefined ? this.root : join(this.root, folderName(owner)), { recursive: true, force: true }));
  }

  /** Also the tasks of an earlier address or login of this environment. */
  forget(customer: string, environment: string): Promise<void> {
    const start = `${environmentPart(customer, environment)}-`;
    return this.change(async () => {
      for (const name of namesIn(this.root)) if (name.startsWith(start)) await rm(join(this.root, name), { recursive: true, force: true });
    });
  }

  /** The environment is a production one now: its files must not stay on disk. The lists do. */
  forgetFiles(customer: string, environment: string): Promise<void> {
    const start = `${environmentPart(customer, environment)}-`;
    return this.change(async () => {
      for (const folder of namesIn(this.root).filter((name) => name.startsWith(start))) {
        for (const name of namesIn(join(this.root, folder))) if (name !== LIST) await rm(join(this.root, folder, name), { recursive: true, force: true });
      }
    });
  }

  /** Removes what was not used for 30 days, then the oldest until the rest fits. */
  prune(now = Date.now(), limit = MAX_TASK_CACHE): Promise<void> {
    return this.change(async () => {
      const newestFirst = this.stored().sort((a, b) => b.usedAt - a.usedAt);
      let total = 0;
      let isFull = false;
      for (const { path, bytes, usedAt } of newestFirst) {
        total += bytes;
        // From the first one that does not fit, everything older goes.
        isFull ||= total > limit;
        if (now - usedAt <= TASK_CACHE_DAYS * DAY_MS && !isFull) continue;
        await rm(path, { force: true });
        await rm(`${path}.json`, { force: true });
      }
    });
  }

  private stored(only?: string): Stored[] {
    return (only === undefined ? namesIn(this.root) : [only]).flatMap((folder) =>
      namesIn(join(this.root, folder)).flatMap((name): Stored[] => {
        // The small file beside a task file goes with it.
        if (name !== LIST && name.endsWith(".json")) return [];
        const path = join(this.root, folder, name);
        try {
          const { size, mtimeMs } = statSync(path);
          return [{ path, bytes: size, usedAt: mtimeMs }];
        } catch {
          return [];
        }
      }),
    );
  }

  /** Once an hour is enough for a limit in days, and each time keeps the file open for a moment. */
  private touch(file: string): void {
    const now = new Date();
    if (now.getTime() - statSync(file).mtimeMs < HOUR_MS) return;
    this.change(() => utimes(file, now, now)).catch(() => undefined);
  }

  private change(run: () => Promise<void>): Promise<void> {
    const next = this.queue.catch(() => undefined).then(run);
    this.queue = next;
    return next;
  }

  /** In one step, so that another window never reads half a file. */
  private async write(folder: string, name: string, data: string | Uint8Array): Promise<void> {
    await mkdir(folder, { recursive: true });
    const part = join(folder, `${name}.${process.pid}.part`);
    await writeFile(part, data);
    await replace(part, join(folder, name), data);
  }
}
