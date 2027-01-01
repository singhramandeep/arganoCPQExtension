// What the access service needs on this computer, in ~/.argano-bml/: all windows of VS Code, Cursor and Antigravity share it,
// so that one installation has one computer key and the question for the name comes once.

import { randomBytes, randomUUID } from "node:crypto";
import { linkSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseAccessSnapshot, type AccessSnapshot } from "../shared/service-contract.ts";

export interface PersonDetails {
  name: string;
  email: string;
}

export interface SavedAccess {
  /** The first start with the access service, for a computer that never reached it. */
  firstStartAt: string;
  lastContactAt: string | null;
  access: AccessSnapshot | null;
}

const KEY = /^[0-9a-f]{64}$/;
const GENERATION_ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
/** More than anyone uses in the days without a contact: a damaged file must not become an endless list. */
const MAX_GENERATIONS = 1_000;
const MAX_LEFT_BEHIND = 100;
/** A window touches its file each minute; one that is older belongs to a window that is gone. */
const LEFT_BEHIND_MS = 5 * 60_000;

const errorCode = (error: unknown): string | undefined => (error as NodeJS.ErrnoException).code;

export class AccessFolder {
  private readonly folder: string;
  private readonly activity: string;
  private readonly ownFile: string;

  constructor(folder: string) {
    this.folder = folder;
    this.activity = join(folder, "activity");
    this.ownFile = join(this.activity, `${randomUUID()}.json`);
  }

  /** The key of this installation. Made once, also when two windows start at the same moment. */
  computerKey(): string {
    const path = join(this.folder, "computer-key");
    const existing = this.read(path)?.trim();
    if (existing !== undefined && KEY.test(existing)) return existing;
    const key = randomBytes(32).toString("hex");
    if (existing !== undefined) {
      // Damaged: nothing can be read from it, so a new one takes its place.
      this.replace(path, key);
      return key;
    }
    if (this.create(path, key)) return key;
    const other = this.read(path)?.trim();
    if (other === undefined || !KEY.test(other)) throw new Error("The computer key could not be read");
    return other;
  }

  /** True for only one window, once: the one that asks for the name. */
  claimQuestion(): boolean {
    return this.create(join(this.folder, "person.json"), JSON.stringify({ name: "", email: "" }));
  }

  person(): PersonDetails {
    const raw = this.json(join(this.folder, "person.json"));
    return { name: typeof raw?.name === "string" ? raw.name : "", email: typeof raw?.email === "string" ? raw.email : "" };
  }

  savePerson({ name, email }: PersonDetails): void {
    this.replace(join(this.folder, "person.json"), JSON.stringify({ name, email }));
  }

  access(now: number): SavedAccess {
    const path = join(this.folder, "access.json");
    const raw = this.json(path);
    const isDate = (value: unknown): value is string => typeof value === "string" && !Number.isNaN(Date.parse(value));
    const parsed = raw?.access === null || raw?.access === undefined ? undefined : parseAccessSnapshot(raw.access);
    const saved: SavedAccess = {
      firstStartAt: isDate(raw?.firstStartAt) ? raw.firstStartAt : new Date(now).toISOString(),
      lastContactAt: isDate(raw?.lastContactAt) ? raw.lastContactAt : null,
      access: parsed?.ok === true ? parsed.value : null,
    };
    if (raw?.firstStartAt !== saved.firstStartAt) this.saveAccess(saved);
    return saved;
  }

  saveAccess(saved: SavedAccess): void {
    this.replace(join(this.folder, "access.json"), JSON.stringify(saved));
  }

  /** Generations that were used without the service, and are not counted yet. */
  generations(): string[] {
    const raw: unknown = this.json(join(this.folder, "generations.json"))?.ids;
    return Array.isArray(raw) ? raw.filter((id): id is string => typeof id === "string" && GENERATION_ID.test(id)) : [];
  }

  changeGenerations(change: (ids: string[]) => string[]): void {
    const ids = this.generations();
    const next = change(ids).slice(-MAX_GENERATIONS);
    if (next.length !== ids.length || next.some((id, at) => id !== ids[at])) this.replace(join(this.folder, "generations.json"), JSON.stringify({ ids: next }));
  }

  /** True for only one window, once: the one that shows the notification. */
  claimMessage(id: string): boolean {
    return this.create(join(this.folder, "messages", `${id}.shown`), "");
  }

  markSeen(id: string): void {
    this.create(join(this.folder, "messages", `${id}.seen`), "");
  }

  seenMessages(): string[] {
    return this.messageFiles().filter((name) => name.endsWith(".seen")).map((name) => name.slice(0, -".seen".length));
  }

  /** The service does not send these messages any more, so nothing has to be known about them. */
  forgetMessages(known: ReadonlySet<string>): void {
    for (const name of this.messageFiles()) {
      if (/\.(seen|shown)$/.test(name) && !known.has(name.replace(/\.\w+$/, ""))) rmSync(join(this.folder, "messages", name), { force: true });
    }
  }

  private messageFiles(): string[] {
    try {
      return readdirSync(join(this.folder, "messages"));
    } catch (error) {
      if (errorCode(error) === "ENOENT") return [];
      throw error;
    }
  }

  /** Keeps what this window has not sent yet. Null when nothing waits. */
  saveWaiting(text: string | null): void {
    if (text === null) rmSync(this.ownFile, { force: true });
    else this.replace(this.ownFile, text);
  }

  /** For a program without a window: the next window takes it. Not without end, when nobody opens one. */
  leaveBehind(text: string): void {
    mkdirSync(this.activity, { recursive: true });
    if (readdirSync(this.activity).length < MAX_LEFT_BEHIND) this.saveWaiting(text);
  }

  /** Says that this window is still there, so that no other one takes its file. */
  touchWaiting(now: number): void {
    try {
      utimesSync(this.ownFile, new Date(now), new Date(now));
    } catch (error) {
      if (errorCode(error) !== "ENOENT") throw error;
    }
  }

  /** Takes what closed windows could not send. Each file goes to one window; `keep` gets the text before the file is deleted. */
  takeLeftBehind(now: number, keep: (text: string) => void): void {
    let names: string[];
    try {
      names = readdirSync(this.activity);
    } catch (error) {
      if (errorCode(error) === "ENOENT") return;
      throw error;
    }
    for (const name of names) {
      const path = join(this.activity, name);
      if (path === this.ownFile) continue;
      const taken = `${this.ownFile}.${randomUUID()}`;
      let text: string;
      try {
        if (now - statSync(path).mtimeMs < LEFT_BEHIND_MS) continue;
        renameSync(path, taken);
        text = readFileSync(taken, "utf8");
      } catch {
        // Another window was faster.
        continue;
      }
      keep(text);
      rmSync(taken, { force: true });
    }
  }

  private read(path: string): string | undefined {
    try {
      return readFileSync(path, "utf8");
    } catch (error) {
      if (errorCode(error) === "ENOENT") return undefined;
      throw error;
    }
  }

  private json(path: string): Record<string, unknown> | undefined {
    try {
      const raw: unknown = JSON.parse(this.read(path) ?? "null");
      return typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>) : undefined;
    } catch {
      return undefined;
    }
  }

  private temporary(path: string, text: string): string {
    mkdirSync(join(path, ".."), { recursive: true });
    const temporary = `${path}.${randomUUID()}.tmp`;
    writeFileSync(temporary, text, { encoding: "utf8", mode: 0o600 });
    return temporary;
  }

  /** Another window never sees half a file. */
  private replace(path: string, text: string): void {
    const temporary = this.temporary(path, text);
    try {
      renameSync(temporary, path);
    } finally {
      rmSync(temporary, { force: true });
    }
  }

  /** False when the file is there already. */
  private create(path: string, text: string): boolean {
    const temporary = this.temporary(path, text);
    try {
      linkSync(temporary, path);
      return true;
    } catch (error) {
      if (errorCode(error) === "EEXIST") return false;
      // A disk without hard links.
      try {
        writeFileSync(path, text, { encoding: "utf8", mode: 0o600, flag: "wx" });
        return true;
      } catch (second) {
        if (errorCode(second) === "EEXIST") return false;
        throw second;
      }
    } finally {
      rmSync(temporary, { force: true });
    }
  }
}
