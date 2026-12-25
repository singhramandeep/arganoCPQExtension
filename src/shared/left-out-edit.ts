// Decides what Leave Out of Checks and Include in Checks do: the new text of the rules files, or why nothing changes.

import { counted } from "./counted.ts";
import { coveringEntries, entriesInside, isEntryOf } from "./left-out-files.ts";
import type { CheckedPath, LeftOutEntry, LeftOutList } from "./left-out-files.ts";
import { normalizePath } from "./pathing.ts";
import { parseRulesFile } from "./suppressions.ts";

export interface RulesFileText {
  /** The folder that holds the rules file. */
  folder: string;
  /** Null when there is no rules file in the folder. */
  text: string | null;
}

export type LeftOutPlan =
  | { kind: "write"; files: { folder: string; text: string }[]; message: string }
  | { kind: "nothing"; message: string }
  /** The rules file in `folder` cannot be read, so it must not be changed. */
  | { kind: "unreadable"; folder: string }
  /** A folder above is left out: ask the user, then plan again with `withFolders`. */
  | { kind: "folder"; message: string };

const nameOf = (path: string): string => normalizePath(path).split("/").at(-1) ?? path;

const isUnreadable = ({ text }: RulesFileText): boolean => text !== null && parseRulesFile(text, { allowEmpty: true }) === null;

const listsOf = (files: readonly RulesFileText[]): LeftOutList[] =>
  files.map(({ folder, text }) => ({ folder, leftOut: (text === null ? null : parseRulesFile(text))?.leftOut ?? [] }));

/** Writes `settings` with the indent and line ends of the text they came from. */
function format(settings: Record<string, unknown>, before: string | null): string {
  const indent = /^([ \t]+)\S/m.exec(before ?? "")?.[1] ?? "  ";
  const text = `${JSON.stringify(settings, null, indent)}\n`;
  return before?.includes("\r\n") ? text.replace(/\n/g, "\r\n") : text;
}

function withEntry(text: string | null, entry: string): string {
  const settings = text === null ? {} : (JSON.parse(text) as Record<string, unknown> & { leftOut?: unknown[] });
  return format({ ...settings, leftOut: [...(settings.leftOut ?? []), entry] }, text);
}

function withoutEntries(text: string, entries: ReadonlySet<unknown>): string {
  const settings = JSON.parse(text) as Record<string, unknown> & { leftOut: unknown[] };
  const kept = settings.leftOut.filter((entry) => !entries.has(entry));
  if (kept.length > 0) return format({ ...settings, leftOut: kept }, text);
  const { leftOut: _, ...others } = settings;
  // A rules file is valid only with `rules` or `leftOut`.
  return format(others.rules === undefined ? { ...others, rules: {} } : others, text);
}

function foldersText(entries: readonly LeftOutEntry[]): string {
  const names = [...new Set(entries.map(({ entry }) => entry))];
  return names.length === 1 ? `its folder ${names[0]}` : `its folders ${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

function insideText(entries: readonly LeftOutEntry[]): string {
  return entries.length === 0 ? "" : ` ${counted(entries.length, "entry inside it is", "entries inside it are")} still left out.`;
}

/** `files` are the rules files above the target; `holder` is the folder above the target whose rules file gets the entry. */
export function planLeaveOut(target: CheckedPath, files: readonly RulesFileText[], holder: string): LeftOutPlan {
  const name = nameOf(target.path);
  const covering = coveringEntries(target, listsOf(files));
  if (covering.length > 0) {
    const how = covering.some((e) => isEntryOf(target, e)) ? "" : `, with ${foldersText(covering)}`;
    return { kind: "nothing", message: `${name} is already left out of the checks${how}.` };
  }
  const base = normalizePath(holder);
  const file = files.find(({ folder }) => normalizePath(folder) === base) ?? { folder: holder, text: null };
  if (isUnreadable(file)) return { kind: "unreadable", folder: holder };
  const entry = `${normalizePath(target.path).slice(base.length + 1)}${target.isFolder ? "/" : ""}`;
  const effect = target.isFolder ? "Its scripts show" : "It shows";
  return { kind: "write", files: [{ folder: holder, text: withEntry(file.text, entry) }], message: `${name} is left out of the checks. ${effect} only syntax errors.` };
}

/** `withFolders` also includes the left-out folders above the target, after the user agreed. */
export function planInclude(target: CheckedPath, files: readonly RulesFileText[], { withFolders = false } = {}): LeftOutPlan {
  const name = nameOf(target.path);
  const lists = listsOf(files);
  const rest = insideText(entriesInside(target, lists));
  const covering = coveringEntries(target, lists);
  if (covering.length === 0) {
    const unreadable = files.find(isUnreadable);
    if (unreadable !== undefined) return { kind: "unreadable", folder: unreadable.folder };
    return { kind: "nothing", message: `${name} is not left out of the checks.${rest}` };
  }
  const folders = covering.filter((e) => !isEntryOf(target, e));
  if (folders.length > 0 && !withFolders) {
    const what = folders.length === 1 ? "the whole folder" : "these folders";
    return { kind: "folder", message: `${name} is left out of the checks with ${foldersText(folders)}. Do you want to include ${what}?` };
  }
  const changed = files.flatMap(({ folder, text }) => {
    const entries = new Set(covering.filter((e) => e.folder === folder).map((e) => e.entry));
    return text === null || entries.size === 0 ? [] : [{ folder, text: withoutEntries(text, entries) }];
  });
  return { kind: "write", files: changed, message: `${name} is included in the checks again.${rest}` };
}
