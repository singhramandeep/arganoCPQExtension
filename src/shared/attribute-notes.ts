// What the user adds to the commerce attributes: User Descriptions, an order and the Wrong mark (ADR 0013).
// Kept in attribute-notes.json, one per process and one for the system attributes. This module alone decides the order
// of attributes and which ones are Wrong, for the Attributes panel, the Markdown files, completion and the AI tools.

import { environmentSystemAttributes, splitAttributes } from "./attribute-lists.ts";
import type { AttributeListName, NamedAttribute } from "./attribute-lists.ts";
import type { ProcessAttributesFile } from "./attributes.ts";
import { isSeparatorRow, splitCells } from "./markdown-table.ts";
import type { SystemAttribute } from "./system-attributes.ts";

export const ATTRIBUTE_NOTES_JSON = "attribute-notes.json";

/** What the warning and the hover say about a Wrong attribute. */
export const WRONG_MARK = "Marked as wrong in the Attributes panel";

export type AttributeLevel = "header" | "line" | "system";
const LEVELS: readonly AttributeLevel[] = ["header", "line", "system"];
export const LEVEL_LISTS: Readonly<Record<AttributeLevel, AttributeListName>> = { header: "mainDocAttributes", line: "subDocAttributes", system: "systemAttributes" };

export interface AttributeNote {
  userDescription?: string;
  wrong?: true;
}

export interface LevelNotes {
  /** The names at the top, in order. Undefined until the user moves a row; then the list starts from `FIRST_ATTRIBUTES`. */
  fixed?: readonly string[];
  /** How many scripts use each name, from the last Analyze Code. Undefined before the first one. */
  uses?: ReadonlyMap<string, number>;
  attributes: ReadonlyMap<string, AttributeNote>;
}

export type AttributeNotes = Partial<Record<AttributeLevel, LevelNotes>>;

/** The attributes of one level, as CPQ returned them. */
export interface AttributeList {
  level: AttributeLevel;
  attributes: readonly NamedAttribute[];
}

export interface AttributeRow {
  entry: NamedAttribute;
  name: string;
  /** Empty when the user wrote nothing. */
  userDescription: string;
  /** CPQ's own text, shown where the user wrote nothing. */
  cpqText: string;
  usedIn: number;
  wrong: boolean;
  /** In the group at the top that the user orders. */
  fixed: boolean;
}

export type Move = "top" | "up" | "down";

const FIRST_ATTRIBUTES: Readonly<Record<AttributeLevel, readonly string[]>> = {
  header: ["bs_id", "transactionID_t"],
  line: ["_document_number", "_parent_doc_number"],
  system: ["_system_buyside_id"],
};

const NO_NOTES: LevelNotes = { attributes: new Map() };

export function processAttributeLists(file: ProcessAttributesFile, system: readonly SystemAttribute[] | null): AttributeList[] {
  const { header, line } = splitAttributes(file, system);
  return [{ level: "header", attributes: header }, { level: "line", attributes: line }];
}

export function systemAttributeLists(system: readonly SystemAttribute[] | null, files: readonly ProcessAttributesFile[]): AttributeList[] {
  return [{ level: "system", attributes: environmentSystemAttributes(system, files).map((attribute) => ({ attribute })) }];
}

// ---------- file ----------

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

function readLevel(raw: unknown): LevelNotes | null {
  if (!isRecord(raw) || !isRecord(raw.attributes)) return null;
  const { fixed, uses } = raw;
  if (fixed !== undefined && !(Array.isArray(fixed) && fixed.every((n) => typeof n === "string"))) return null;
  if (uses !== undefined && !(isRecord(uses) && Object.values(uses).every((n) => typeof n === "number"))) return null;
  const attributes = new Map<string, AttributeNote>();
  for (const [name, note] of Object.entries(raw.attributes)) {
    if (!isRecord(note) || !["string", "undefined"].includes(typeof note.userDescription)) return null;
    attributes.set(name, { ...(note.userDescription === undefined ? {} : { userDescription: note.userDescription as string }), ...(note.wrong === true ? { wrong: true } : {}) });
  }
  return { ...(fixed === undefined ? {} : { fixed: fixed as string[] }), ...(uses === undefined ? {} : { uses: new Map(Object.entries(uses as Record<string, number>)) }), attributes };
}

/** Null when any part cannot be read, so the caller never writes over text it did not understand. */
export function parseAttributeNotes(json: string): AttributeNotes | null {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return null;
  }
  if (!isRecord(raw)) return null;
  const notes: AttributeNotes = {};
  for (const level of LEVELS) {
    if (raw[level] === undefined) continue;
    const read = readLevel(raw[level]);
    if (read === null) return null;
    notes[level] = read;
  }
  return notes;
}

export function serializeAttributeNotes(notes: AttributeNotes): string {
  const byName = <T>(map: ReadonlyMap<string, T>): Record<string, T> => Object.fromEntries([...map].sort(([a], [b]) => a.localeCompare(b)));
  const levels = LEVELS.flatMap((level) => {
    const own = notes[level];
    return own === undefined ? [] : [[level, { fixed: own.fixed, attributes: byName(own.attributes), uses: own.uses === undefined ? undefined : byName(own.uses) }]];
  });
  return `${JSON.stringify(Object.fromEntries(levels), null, 2)}\n`;
}

// ---------- the Markdown files of 0.1.103 and earlier ----------

interface TableRow {
  level: AttributeLevel;
  name: string;
  cells: string[];
}

function tableRows(markdown: string): TableRow[] {
  const rows: TableRow[] = [];
  let level: AttributeLevel | null = null;
  for (const raw of markdown.split(/\r?\n/)) {
    const line = raw.trim();
    const heading = /^##\s+(Header|Line|System)\b/i.exec(line);
    if (heading !== null) level = heading[1].toLowerCase() as AttributeLevel;
    if (level === null || !line.startsWith("|") || isSeparatorRow(line)) continue;
    const cells = splitCells(line);
    const name = cells[0].replace(/^`|`$/g, "");
    if (cells.length >= 6 && name !== "" && name.toLowerCase() !== "variable name") rows.push({ level, name, cells });
  }
  return rows;
}

const words = (text: string): string => text.replace(/\s+/g, " ").trim();

/** Takes over the User Descriptions and use counts of a Markdown file. A text that CPQ gave counts as not written. */
export function importAttributeNotes(markdown: string, lists: readonly AttributeList[]): AttributeNotes {
  const rows = tableRows(markdown);
  const notes: AttributeNotes = {};
  for (const { level, attributes } of lists) {
    // Older files have the names of attributes.json, before the main document prefix was added.
    const bmlNames = new Map(attributes.flatMap((a) => (a.dataName === undefined ? [] : [[a.dataName, a.attribute.variableName]])));
    const known = new Map(attributes.map((a) => [a.attribute.variableName, a.attribute]));
    const own = new Map<string, AttributeNote>();
    const uses = new Map<string, number>();
    const levelRows = rows.filter((r) => r.level === level);
    for (const { name: written, cells } of levelRows) {
      const name = known.has(written) ? written : (bmlNames.get(written) ?? written);
      const attribute = known.get(name);
      const usedIn = Number.parseInt(cells[cells.length - 1], 10);
      if (usedIn > 0) uses.set(name, usedIn);
      const fromCpq = [cells[1], cells[3], attribute?.label ?? "", attribute?.description ?? ""].map(words);
      if (words(cells[4]) !== "" && !fromCpq.includes(words(cells[4]))) own.set(name, { userDescription: cells[4] });
    }
    if (levelRows.length > 0) notes[level] = { attributes: own, uses };
  }
  return notes;
}

// ---------- order ----------

/** The fixed group of a list: only names this environment has. */
function fixedNames(list: AttributeList, notes: LevelNotes): string[] {
  const present = new Set(list.attributes.map((a) => a.attribute.variableName));
  return [...new Set(notes.fixed ?? FIRST_ATTRIBUTES[list.level])].filter((name) => present.has(name));
}

/** Every attribute of the list in the panel's order: the fixed group, then the most used, then by name. */
export function attributeRows(list: AttributeList, notes: AttributeNotes): AttributeRow[] {
  const own = notes[list.level] ?? NO_NOTES;
  const place = new Map(fixedNames(list, own).map((name, i) => [name, i]));
  const placeOf = (row: AttributeRow): number => place.get(row.name) ?? place.size;
  return list.attributes
    .map((entry): AttributeRow => {
      const { variableName: name, description, label } = entry.attribute;
      const note = own.attributes.get(name);
      return { entry, name, userDescription: note?.userDescription ?? "", cpqText: description.trim() === "" ? label : description, usedIn: own.uses?.get(name) ?? 0, wrong: note?.wrong === true, fixed: place.has(name) };
    })
    .sort((a, b) => placeOf(a) - placeOf(b) || b.usedIn - a.usedIn || a.name.localeCompare(b.name));
}

// ---------- changes ----------

function changeLevel(notes: AttributeNotes, level: AttributeLevel, change: Partial<LevelNotes>): AttributeNotes {
  return { ...notes, [level]: { ...(notes[level] ?? NO_NOTES), ...change } };
}

function changeNote(notes: AttributeNotes, level: AttributeLevel, name: string, change: { userDescription?: string; wrong?: true }): AttributeNotes {
  const attributes = new Map(notes[level]?.attributes);
  const { userDescription, wrong } = { ...attributes.get(name), ...change };
  if (userDescription === undefined && wrong === undefined) attributes.delete(name);
  else attributes.set(name, { ...(userDescription === undefined ? {} : { userDescription }), ...(wrong === undefined ? {} : { wrong }) });
  return changeLevel(notes, level, { attributes });
}

/** An empty text removes the User Description. */
export function describeAttribute(notes: AttributeNotes, level: AttributeLevel, name: string, text: string): AttributeNotes {
  return changeNote(notes, level, name, { userDescription: words(text) === "" ? undefined : words(text) });
}

export function markAttribute(notes: AttributeNotes, level: AttributeLevel, name: string, wrong: boolean): AttributeNotes {
  return changeNote(notes, level, name, { wrong: wrong ? true : undefined });
}

/** The first Up puts a row at the end of the fixed group; Down on the last fixed row takes it out. */
export function moveAttribute(notes: AttributeNotes, list: AttributeList, name: string, move: Move): AttributeNotes {
  if (!list.attributes.some((a) => a.attribute.variableName === name)) return notes;
  const own = notes[list.level] ?? NO_NOTES;
  const fixed = fixedNames(list, own);
  const at = fixed.indexOf(name);
  const others = fixed.filter((n) => n !== name);
  if (move === "top") others.unshift(name);
  else if (move === "up") others.splice(at === -1 ? others.length : Math.max(at - 1, 0), 0, name);
  else if (at === -1) return notes;
  else if (at < fixed.length - 1) others.splice(at + 1, 0, name);
  // Names CPQ does not return now keep a place, for when they come back.
  const absent = (own.fixed ?? []).filter((n) => n !== name && !fixed.includes(n));
  return changeLevel(notes, list.level, { fixed: [...others, ...absent] });
}

export function countUses(notes: AttributeNotes, level: AttributeLevel, uses: ReadonlyMap<string, number>): AttributeNotes {
  return changeLevel(notes, level, { uses });
}

export interface CopiedNotes {
  notes: AttributeNotes;
  descriptions: number;
  marks: number;
  /** Lists that take over the other environment's order. */
  orders: number;
}

/** Adds the notes of another environment where this one has none, for attributes that exist here. Never replaces anything. */
export function copyAttributeNotes(notes: AttributeNotes, from: AttributeNotes, lists: readonly AttributeList[]): CopiedNotes {
  const copied: CopiedNotes = { notes, descriptions: 0, marks: 0, orders: 0 };
  for (const { level, attributes } of lists) {
    const source = from[level];
    if (source === undefined) continue;
    for (const { attribute } of attributes) {
      const name = attribute.variableName;
      const theirs = source.attributes.get(name);
      const mine = copied.notes[level]?.attributes.get(name);
      if (theirs?.userDescription !== undefined && mine?.userDescription === undefined) {
        copied.notes = changeNote(copied.notes, level, name, { userDescription: theirs.userDescription });
        copied.descriptions++;
      }
      if (theirs?.wrong && !mine?.wrong) {
        copied.notes = changeNote(copied.notes, level, name, { wrong: true });
        copied.marks++;
      }
    }
    if (source.fixed !== undefined && copied.notes[level]?.fixed === undefined) {
      copied.notes = changeLevel(copied.notes, level, { fixed: source.fixed });
      copied.orders++;
    }
  }
  return copied;
}
