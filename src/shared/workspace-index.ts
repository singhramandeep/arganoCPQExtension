// Index of all BML scripts the editor knows about. Pure data structure: the caller feeds it file
// contents (from disk or open editors). Scripts only ever resolve within their own environment root.

import { libraryCalls, usedVariableNames } from "./analysis.ts";
import type { LibraryCall } from "./analysis.ts";
import { knownCommerceAttributesFrom, splitAttributes } from "./attribute-lists.ts";
import type { AttributeListName, KnownCommerceAttributes, NamedAttribute } from "./attribute-lists.ts";
import { attributeRows, LEVEL_LISTS, parseAttributeNotes, processAttributeLists } from "./attribute-notes.ts";
import type { AttributeNotes } from "./attribute-notes.ts";
import { LINE_ONLY_ATTRIBUTES } from "./attributes.ts";
import { parseSystemAttributesJson } from "./system-attributes.ts";
import type { SystemAttribute } from "./system-attributes.ts";
import type { ParsedAttribute, ProcessAttributesFile } from "./attributes.ts";
import { parseDataTablesJson } from "./data-tables.ts";
import type { DataTablesFile, ParsedDataTable, ParsedDataTableColumn } from "./data-tables.ts";
import { parseMeta } from "./meta.ts";
import type { ParsedMeta, ScriptMeta } from "./meta.ts";
import { parse } from "./parser.ts";
import type { ParseResult } from "./parser.ts";
import { classifyScriptFile, environmentRoot, isInsideEnvironment, normalizePath, OPEN_WORKSPACE_FOLDER } from "./pathing.ts";
import type { ScriptKind, ScriptLocation } from "./pathing.ts";
import { mergeRuleSettings, parseRulesFile, RULES_FILE } from "./suppressions.ts";
import type { RuleSettings, RulesFile } from "./suppressions.ts";
import { isLeftOut } from "./left-out-files.ts";
import { isBmlPath } from "./file-kinds.ts";
import { isInUnselectedProcess, isSameProcess } from "./selected-processes.ts";
import { ALL_CODE_INDEX_FILE, parseAllCodeIndex } from "./all-code.ts";
import { CHOSEN_TYPES_FILE, parseChosenTypes, typeKey } from "./script-types.ts";
import type { ChosenTypes, FoundScriptType } from "./script-types.ts";
import { processTitle } from "./cpq-names.ts";
import type { Environment } from "./environments.ts";
import { categoryOfFile, codePathOfOrigin, isOriginPath, parseOrigin, processVarNameOf, workspaceScriptOf } from "./open-workspace.ts";
import { countedServerScripts, isExcludedScript, serverRules } from "./server-scripts.ts";
import { parseConfigAttributesFile, parseConfigAttributeUses, productPathOf, usableAttributes } from "./config-attributes.ts";
import type { ConfigAttributesFile, ConfigAttributeUses, UsableAttributes } from "./config-attributes.ts";
import type { CountedScript } from "./server-scripts.ts";

export interface CommerceAttributeEntry extends NamedAttribute {
  scope: AttributeListName;
  processVarName: string;
  /** Marked as wrong in the Attributes panel: still known, so checks work, but never offered. */
  wrong?: true;
  /** What the user wrote about it in the Attributes panel. */
  userDescription?: string;
}

const NOTES_FILE_RE = /^(.+)\/metadata\/(?:([^/]+)\/)?attribute-notes\.json$/i;
const ATTRIBUTES_FILE_RE = /^(.+)\/metadata\/([^/]+)\/attributes\.json$/i;
const SYSTEM_ATTRIBUTES_FILE_RE = /^(.+)\/metadata\/system-attributes\.json$/i;
const CONFIG_FILE_RE = /^(.+)\/metadata\/configuration-attribute(s|-uses)\.json$/i;
const DATA_TABLES_FILE_RE = /^(.+)\/metadata\/dataTables\.json$/i;

/** True for `<environment>/metadata/<process>/attributes.json`. */
export function isAttributesFilePath(path: string): boolean {
  return ATTRIBUTES_FILE_RE.test(normalizePath(path));
}

function parseProcessAttributesJson(text: string): ProcessAttributesFile | null {
  try {
    const parsed = JSON.parse(text) as Partial<ProcessAttributesFile>;
    if (typeof parsed.processVarName !== "string" || !Array.isArray(parsed.transaction) || !Array.isArray(parsed.transactionLine)) {
      return null;
    }
    return parsed as ProcessAttributesFile;
  } catch {
    return null;
  }
}

export interface ScriptEntry {
  location: ScriptLocation;
  codePath: string;
  metaPath: string;
  hasCode: boolean;
  meta: ScriptMeta | null;
  metaErrors: string[];
}

export interface CallSite extends LibraryCall {
  path: string;
}

interface Document {
  text: string;
  parsed: ParseResult | undefined;
}

const codePathOf = (path: string): string => path.replace(/-meta\.json$/i, ".bml");
const rootOfIndexFile = (path: string): string => path.split("/").slice(0, -2).join("/").toLowerCase();

const CHOSEN_TYPES_PATH = `/${OPEN_WORKSPACE_FOLDER}/${CHOSEN_TYPES_FILE}`.toLowerCase();

export class WorkspaceIndex {
  private readonly documents = new Map<string, Document>();
  private readonly systemAttributeFiles = new Map<string, { root: string; attributes: SystemAttribute[]; text: string }>();
  private readonly notesFiles = new Map<string, { root: string; process: string | null; notes: AttributeNotes }>();
  private readonly attributeCache = new Map<string, CommerceAttributeEntry[]>();
  private readonly scripts = new Map<string, ScriptEntry>();
  private readonly attributesFiles = new Map<string, { root: string; file: ProcessAttributesFile; text: string }>();
  private readonly dataTablesFiles = new Map<string, { root: string; file: DataTablesFile; text: string }>();
  private readonly ruleFiles = new Map<string, RulesFile>();
  /** The variable names of the commerce processes per environment folder, from the index of All Code. */
  private readonly processNames = new Map<string, ReadonlyMap<string, string>>();
  /** The metadata and the process of the copies in the Open Workspace, by code path. No library lookup finds a copy. */
  private readonly copyMetas = new Map<string, ParsedMeta>();
  private readonly copyProcesses = new Map<string, string>();
  /** The setting: do the scripts of All Code and the Open Workspace count as users of a name? */
  countServerScripts = true;
  private markerDirs = new Set<string>();
  private selections: ReadonlyMap<string, ReadonlySet<string>> = new Map();

  setMarkerDirs(dirs: Iterable<string>): void {
    this.markerDirs = new Set([...dirs].map(normalizePath));
    this.attributeCache.clear();
  }

  /** The Script types the user chose in the Open Workspace, per environment folder. */
  private readonly chosenTypes = new Map<string, ChosenTypes>();
  /** By environment folder. */
  private readonly configFiles = new Map<string, ConfigAttributesFile>();
  private readonly configUses = new Map<string, ConfigAttributeUses>();
  private readonly configCache = new Map<string, UsableAttributes>();
  /** The names that the CPQ version of a copy uses, by the path of the copy. */
  private readonly cpqNames = new Map<string, ReadonlySet<string>>();
  /** The selected processes per environment folder, from `selectionsByRoot`. The other processes stay indexed but are never returned. */
  setSelections(selections: ReadonlyMap<string, ReadonlySet<string>>): void {
    this.selections = selections;
    this.attributeCache.clear();
  }

  /** From `environmentsByRoot`; only for the labels of the processes. */
  private environments: ReadonlyMap<string, Environment> = new Map();
  setEnvironments(environments: ReadonlyMap<string, Environment>): void {
    this.environments = environments;
  }

  /** True for a script of a commerce process that is not selected in its environment. */
  isUnselected(path: string): boolean {
    return this.isUnselectedIn(this.rootOf(path), path);
  }

  /** For metadata files, whose environment folder is known from their path and not from `rootOf`. */
  private isUnselectedIn(root: string, path: string): boolean {
    return isInUnselectedProcess(path, this.selections.get(root.toLowerCase()) ?? null);
  }

  rootOf(path: string): string {
    // Get All Code can run before the first download, when the folder has no marker file yet.
    return workspaceScriptOf(path)?.root ?? environmentRoot(path, this.markerDirs);
  }

  upsertFile(rawPath: string, text: string): void {
    const path = normalizePath(rawPath);
    if (path.endsWith(`/${RULES_FILE}`)) {
      const parsed = parseRulesFile(text);
      const dir = path.slice(0, -RULES_FILE.length - 1);
      if (parsed === null) this.ruleFiles.delete(dir);
      else this.ruleFiles.set(dir, parsed);
      return;
    }
    const attrMatch = ATTRIBUTES_FILE_RE.exec(path);
    if (attrMatch !== null) {
      const parsed = parseProcessAttributesJson(text);
      if (parsed !== null) this.attributesFiles.set(path, { root: normalizePath(attrMatch[1]), file: parsed, text });
      this.attributeCache.clear();
      return;
    }
    const notesMatch = NOTES_FILE_RE.exec(path);
    if (notesMatch !== null) {
      const parsed = parseAttributeNotes(text);
      if (parsed !== null) this.notesFiles.set(path, { root: normalizePath(notesMatch[1]), process: notesMatch[2] ?? null, notes: parsed });
      this.attributeCache.clear();
      return;
    }
    const systemMatch = SYSTEM_ATTRIBUTES_FILE_RE.exec(path);
    if (systemMatch !== null) {
      const parsed = parseSystemAttributesJson(text);
      if (parsed !== null) this.systemAttributeFiles.set(path, { root: normalizePath(systemMatch[1]), attributes: parsed, text });
      else this.systemAttributeFiles.delete(path);
      this.attributeCache.clear();
      return;
    }
    const configMatch = CONFIG_FILE_RE.exec(path);
    if (configMatch !== null) {
      const root = normalizePath(configMatch[1]).toLowerCase();
      this.configCache.clear();
      if (configMatch[2] === "-uses") {
        this.configUses.set(root, parseConfigAttributeUses(text));
        return;
      }
      const parsed = parseConfigAttributesFile(text);
      if (parsed === null) this.configFiles.delete(root);
      else this.configFiles.set(root, parsed);
      return;
    }
    const dtMatch = DATA_TABLES_FILE_RE.exec(path);
    if (dtMatch !== null) {
      const parsed = parseDataTablesJson(text);
      if (parsed !== null) this.dataTablesFiles.set(path, { root: normalizePath(dtMatch[1]), file: parsed, text });
      return;
    }
    if (path.endsWith(`/${ALL_CODE_INDEX_FILE}`)) {
      const { files, processes } = parseAllCodeIndex(text);
      this.processNames.set(rootOfIndexFile(path), processes);
      // VS Code reports the deleted folder of an earlier run, not each file that was in it.
      const folder = path.slice(0, -ALL_CODE_INDEX_FILE.length);
      if (files.size > 0) for (const known of this.documents.keys()) if (known.startsWith(folder) && !files.has(known.slice(folder.length))) this.documents.delete(known);
      return;
    }
    if (path.toLowerCase().endsWith(CHOSEN_TYPES_PATH)) {
      this.chosenTypes.set(path.slice(0, -CHOSEN_TYPES_PATH.length).toLowerCase(), parseChosenTypes(text));
      return;
    }
    if (isOriginPath(path)) {
      const origin = parseOrigin(text);
      if (origin !== null && origin.process !== null) this.copyProcesses.set(codePathOfOrigin(path), origin.process);
      if (origin !== null) this.cpqNames.set(codePathOfOrigin(path), usedVariableNames(parse(origin.code).program));
      return;
    }
    if (isBmlPath(path)) this.documents.set(path, { text, parsed: undefined });
    else if (workspaceScriptOf(path)?.area === "openWorkspace") this.copyMetas.set(codePathOf(path), parseMeta(text));
    const classified = workspaceScriptOf(path) === null ? classifyScriptFile(path) : null;
    if (classified === null) return;
    const entry = this.ensureEntry(classified.location);
    if (classified.file === "code") {
      entry.hasCode = true;
    } else {
      const { meta, errors } = parseMeta(text);
      entry.meta = meta;
      entry.metaErrors = errors;
    }
  }

  removeFile(rawPath: string): void {
    const path = normalizePath(rawPath);
    this.attributesFiles.delete(path);
    this.systemAttributeFiles.delete(path);
    this.notesFiles.delete(path);
    this.attributeCache.clear();
    this.dataTablesFiles.delete(path);
    this.documents.delete(path);
    // The Open Workspace or a folder in it that is deleted is one event for the folder, not one for each file in it.
    if (`${path}/`.toLowerCase().includes(`/${OPEN_WORKSPACE_FOLDER}/`)) for (const known of this.documents.keys()) if (known.startsWith(`${path}/`)) this.documents.delete(known);
    if (path.endsWith(`/${ALL_CODE_INDEX_FILE}`)) this.processNames.delete(rootOfIndexFile(path));
    if (path.toLowerCase().endsWith(CHOSEN_TYPES_PATH)) this.chosenTypes.delete(path.slice(0, -CHOSEN_TYPES_PATH.length).toLowerCase());
    if (isOriginPath(path)) {
      this.copyProcesses.delete(codePathOfOrigin(path));
      this.cpqNames.delete(codePathOfOrigin(path));
    }
    const configMatch = CONFIG_FILE_RE.exec(path);
    if (configMatch !== null) {
      this.configCache.clear();
      (configMatch[2] === "-uses" ? this.configUses : this.configFiles).delete(normalizePath(configMatch[1]).toLowerCase());
    }
    if (!isBmlPath(path)) this.copyMetas.delete(codePathOf(path));
    if (path.endsWith(`/${RULES_FILE}`)) this.ruleFiles.delete(path.slice(0, -RULES_FILE.length - 1));
    const classified = classifyScriptFile(path);
    if (classified === null) return;
    const entry = this.scripts.get(classified.location.dir);
    if (entry === undefined) return;
    if (classified.file === "code") entry.hasCode = false;
    else {
      entry.meta = null;
      entry.metaErrors = [];
    }
    if (!entry.hasCode && entry.meta === null && entry.metaErrors.length === 0) this.scripts.delete(classified.location.dir);
  }

  private ensureEntry(location: ScriptLocation): ScriptEntry {
    let entry = this.scripts.get(location.dir);
    if (entry === undefined) {
      entry = {
        location,
        codePath: `${location.dir}/${location.varName}.bml`,
        metaPath: `${location.dir}/${location.varName}-meta.json`,
        hasCode: false,
        meta: null,
        metaErrors: [],
      };
      this.scripts.set(location.dir, entry);
    }
    return entry;
  }

  private processNamesOf(root: string): ReadonlyMap<string, string> {
    return this.processNames.get(root.toLowerCase()) ?? new Map();
  }

  /** A commerce process as the user reads it: with its CPQ name from All Code, else with its label in the settings. */
  processTitle(fromPath: string, processVarName: string): string {
    const root = this.rootOf(fromPath);
    const label = this.environments.get(root.toLowerCase())?.commerceProcesses?.find((p) => p.processVarName === processVarName)?.label;
    return processTitle(processVarName, [...this.processNamesOf(root)], label);
  }

  /** The variable name of the commerce process of a script, also in All Code and the Open Workspace; null when it has none or it is not known. */
  processOf(rawPath: string): string | null {
    const script = workspaceScriptOf(rawPath);
    if (script === null) return classifyScriptFile(rawPath)?.location.process ?? null;
    return this.copyProcesses.get(normalizePath(rawPath)) ?? processVarNameOf(categoryOfFile(script.segments).process, this.processNamesOf(script.root));
  }

  /** The attributes a configuration script can use; null for other scripts, and when they are not fetched. */
  configAttributes(rawPath: string): UsableAttributes | null {
    const script = workspaceScriptOf(normalizePath(rawPath));
    const path = script === null ? null : productPathOf(script.segments);
    if (script === null || path === null) return null;
    const root = script.root.toLowerCase();
    const file = this.configFiles.get(root);
    if (file === undefined) return null;
    const key = [root, ...path].join("/").toLowerCase();
    const known = this.configCache.get(key) ?? usableAttributes(file, path, this.configUses.get(root) ?? {});
    this.configCache.set(key, known);
    return known;
  }

  /** Names that the CPQ version of a copy uses. They are right, also when no list has them. */
  namesOfCpqVersion(rawPath: string): ReadonlySet<string> {
    return this.cpqNames.get(normalizePath(rawPath)) ?? new Set();
  }

  /** The Script type of a script in the Open Workspace; null for a library and for every other file. */
  scriptTypeOf(rawPath: string): FoundScriptType | null {
    const script = workspaceScriptOf(rawPath);
    if (script?.area !== "openWorkspace") return null;
    return categoryOfFile(script.segments, this.chosenTypes.get(script.root.toLowerCase())?.get(typeKey(script.segments))).scriptType;
  }

  /** A copy in the Open Workspace as a script with metadata. Configuration has none: its attributes are not known. */
  private copyEntry(path: string): ScriptEntry | undefined {
    const script = workspaceScriptOf(path);
    if (script?.area !== "openWorkspace") return undefined;
    const { category } = categoryOfFile(script.segments);
    if (category !== "Commerce" && category !== "Util") return undefined;
    const codePath = codePathOf(path);
    const parsed = this.copyMetas.get(codePath);
    const varName = script.segments[script.segments.length - 1].replace(/\.bml$/i, "");
    return {
      location: { kind: category === "Util" ? "util" : "commerce", varName, process: this.processOf(codePath), level: null, dir: codePath.slice(0, codePath.lastIndexOf("/")) },
      codePath,
      metaPath: codePath.replace(/\.bml$/i, "-meta.json"),
      hasCode: this.documents.has(codePath),
      meta: parsed?.meta ?? null,
      metaErrors: parsed?.errors ?? [],
    };
  }

  /** The script a code or meta file belongs to. */
  entry(rawPath: string): ScriptEntry | undefined {
    const copy = this.copyEntry(normalizePath(rawPath));
    if (copy !== undefined) return copy;
    const classified = classifyScriptFile(rawPath);
    return classified === null ? undefined : this.scripts.get(classified.location.dir);
  }

  entries(root?: string): ScriptEntry[] {
    const all = [...this.scripts.values()].filter((e) => !this.isUnselected(e.codePath));
    return root === undefined ? all : all.filter((e) => this.rootOf(e.codePath) === normalizePath(root));
  }

  roots(): string[] {
    const roots = new Set<string>();
    for (const path of this.documents.keys()) roots.add(this.rootOf(path));
    for (const entry of this.scripts.values()) roots.add(this.rootOf(entry.codePath));
    return [...roots].sort();
  }

  text(rawPath: string): string | undefined {
    return this.documents.get(normalizePath(rawPath))?.text;
  }

  parseOf(rawPath: string): ParseResult | undefined {
    const document = this.documents.get(normalizePath(rawPath));
    if (document === undefined) return undefined;
    document.parsed ??= parse(document.text);
    return document.parsed;
  }

  /** Merged `.bmlrules.json` settings from every folder above `fromPath`; the nearest folder wins. */
  ruleSettings(fromPath: string): RuleSettings {
    const path = normalizePath(fromPath);
    const applicable = [...this.ruleFiles.entries()]
      .filter(([dir]) => path.startsWith(`${dir}/`))
      .sort(([a], [b]) => a.length - b.length)
      .map(([, file]) => file.rules);
    return mergeRuleSettings(applicable);
  }

  /** Every rules file that can be read, by its folder. */
  allRuleFiles(): (RulesFile & { folder: string })[] {
    return [...this.ruleFiles].map(([folder, file]) => ({ folder, ...file }));
  }

  /** True for a Left-out file: only its syntax errors are reported. */
  isLeftOut(path: string): boolean {
    return isLeftOut(path, [...this.ruleFiles].map(([folder, { leftOut }]) => ({ folder, leftOut })));
  }

  /** Finds the script `util.<name>` / `commerce.<name>` refers to for code in `fromPath`, within its environment. */
  resolve(fromPath: string, kind: ScriptKind, name: string): ScriptEntry | undefined {
    const root = this.rootOf(fromPath);
    const fromProcess = this.processOf(fromPath);
    const candidates = this.entries().filter(
      (e) =>
        e.location.kind === kind &&
        this.rootOf(e.codePath) === root &&
        (kind !== "commerce" || fromProcess === null || e.location.process === fromProcess),
    );
    return (
      candidates.find((e) => e.location.varName === name) ??
      candidates.find((e) => e.location.varName.toLowerCase() === name.toLowerCase())
    );
  }

  /** The fetched System attributes of `fromPath`'s environment; undefined when they are not fetched. */
  systemAttributes(fromPath: string): SystemAttribute[] | undefined {
    const root = this.rootOf(fromPath);
    return [...this.systemAttributeFiles.values()].find((f) => f.root === root)?.attributes;
  }

  allSystemAttributeFiles(): { path: string; root: string; attributes: SystemAttribute[]; text: string }[] {
    return [...this.systemAttributeFiles].map(([path, file]) => ({ path, ...file }));
  }

  /** The attribute lists of a commerce script's process; undefined when its attributes are not fetched. */
  knownAttributes(fromPath: string): KnownCommerceAttributes | undefined {
    const root = this.rootOf(fromPath);
    const process = this.processOf(fromPath);
    if (process === null) return undefined;
    const match = this.allAttributeFiles().find((f) => f.root === root && isSameProcess(f.file.processVarName, process));
    return match === undefined ? undefined : knownCommerceAttributesFrom(match.file, this.systemAttributes(fromPath));
  }

  /** The notes of a process together with those of the environment's System attributes. */
  private attributeNotes(root: string, process: string): AttributeNotes {
    const own = [...this.notesFiles.values()].filter((f) => f.root === root && (f.process === null || isSameProcess(f.process, process)));
    return Object.assign({}, ...own.map((f) => f.notes));
  }

  /**
   * The commerce attributes `fromPath` can use, under their BML names: header, line and system, each in the order of the Attributes panel. A script that belongs to
   * no process gets only the system attributes when the environment has several, because their attributes must not be mixed.
   */
  commerceAttributes(fromPath: string): CommerceAttributeEntry[] {
    const root = this.rootOf(fromPath);
    const process = this.processOf(fromPath);
    const key = `${root}|${process?.toLowerCase() ?? ""}`;
    const cached = this.attributeCache.get(key);
    if (cached !== undefined) return cached;
    const result: CommerceAttributeEntry[] = [];
    const system = this.systemAttributes(fromPath);
    const files = this.allAttributeFiles().filter((f) => f.root === root && (process === null || isSameProcess(f.file.processVarName, process)));
    const isAmbiguous = process === null && files.length > 1;
    for (const { file } of files) {
      const { processVarName } = file;
      const notes = this.attributeNotes(root, processVarName);
      const lists = [...processAttributeLists(file, system ?? null), { level: "system" as const, attributes: splitAttributes(file, system).system.map((attribute) => ({ attribute })) }];
      const entries = lists.flatMap((list) =>
        attributeRows(list, notes).map((row): CommerceAttributeEntry => ({ ...row.entry, scope: LEVEL_LISTS[list.level], processVarName, ...(row.wrong ? { wrong: true } : {}), ...(row.userDescription === "" ? {} : { userDescription: row.userDescription }) })),
      );
      if (isAmbiguous) {
        const isNew = (name: string): boolean => !result.some((e) => e.attribute.variableName === name);
        result.push(...entries.filter((e) => e.scope === "systemAttributes" && isNew(e.attribute.variableName)));
        continue;
      }
      result.push(...entries);
    }
    this.attributeCache.set(key, result);
    return result;
  }

  /** The saved attributes.json that an entry of `commerceAttributes(fromPath)` comes from. */
  attributesFilePath(fromPath: string, processVarName: string): string | undefined {
    const root = this.rootOf(fromPath);
    return this.allAttributeFiles().find((f) => f.root === root && f.file.processVarName === processVarName)?.path;
  }

  /**
   * The line version (`_l`) of a header attribute (`_t`), or the other way round: in the same process and, apart from the
   * ending, with exactly the same BML name.
   */
  matchingAttribute(fromPath: string, entry: CommerceAttributeEntry): CommerceAttributeEntry | undefined {
    if (entry.scope === "systemAttributes") return undefined;
    const isHeader = entry.scope === "mainDocAttributes";
    const [ending, otherEnding] = isHeader ? ["_t", "_l"] : ["_l", "_t"];
    const name = entry.attribute.variableName;
    if (!name.endsWith(ending)) return undefined;
    const otherName = name.slice(0, -ending.length) + otherEnding;
    const otherScope = isHeader ? "subDocAttributes" : "mainDocAttributes";
    return this.commerceAttributes(fromPath).find((e) => e.scope === otherScope && e.processVarName === entry.processVarName && e.attribute.variableName === otherName);
  }

  lookupCommerceAttribute(
    fromPath: string,
    name: string,
    scope?: CommerceAttributeEntry["scope"],
  ): CommerceAttributeEntry | undefined {
    const all = this.commerceAttributes(fromPath);
    const list = scope === undefined ? all : all.filter((e) => e.scope === scope);
    return list.find((e) => e.attribute.variableName === name) ?? list.find((e) => e.attribute.variableName.toLowerCase() === name.toLowerCase());
  }

  /** Attributes a return string can set in `scope`. Return strings use the attributes.json spelling (`dataName`), not the BML name. */
  returnStringAttributes(fromPath: string, scope: CommerceAttributeEntry["scope"]): CommerceAttributeEntry[] {
    return this.commerceAttributes(fromPath).filter((e) => e.scope === scope && !(e.dataName !== undefined && LINE_ONLY_ATTRIBUTES.has(e.dataName)));
  }

  lookupReturnStringAttribute(fromPath: string, name: string, scope: CommerceAttributeEntry["scope"]): CommerceAttributeEntry | undefined {
    const lower = name.toLowerCase();
    const list = this.returnStringAttributes(fromPath, scope);
    return list.find((e) => (e.dataName ?? e.attribute.variableName).toLowerCase() === lower) ?? list.find((e) => e.attribute.variableName.toLowerCase() === lower);
  }

  /** Every loaded `attributes.json` of a selected process, in every environment, with the text it was parsed from. */
  allAttributeFiles(): { path: string; root: string; file: ProcessAttributesFile; text: string }[] {
    return [...this.attributesFiles.entries()].filter(([path, e]) => !this.isUnselectedIn(e.root, path)).map(([path, e]) => ({ path, root: e.root, file: e.file, text: e.text }));
  }

  /** Every loaded `dataTables.json`, in every environment, with the text it was parsed from. */
  allDataTableFiles(): { path: string; root: string; file: DataTablesFile; text: string }[] {
    return [...this.dataTablesFiles.entries()].map(([path, e]) => ({ path, root: e.root, file: e.file, text: e.text }));
  }

  /** Path and text of `metadata/dataTables.json` for `fromPath`'s environment. A loose scratch file borrows the only fetched file. */
  dataTablesSource(fromPath: string): { path: string; text: string } | undefined {
    const root = this.rootOf(fromPath);
    const entries = [...this.dataTablesFiles.entries()];
    const match = entries.find(([, e]) => e.root === root) ?? (entries.length === 1 && !isInsideEnvironment(fromPath, this.markerDirs) ? entries[0] : undefined);
    return match === undefined ? undefined : { path: match[0], text: match[1].text };
  }

  dataTablesFile(fromPath: string): DataTablesFile | undefined {
    const source = this.dataTablesSource(fromPath);
    return source === undefined ? undefined : this.dataTablesFiles.get(source.path)?.file;
  }

  dataTables(fromPath: string): ParsedDataTable[] {
    return this.dataTablesFile(fromPath)?.tables ?? [];
  }

  /** Paths of the `.bml` documents in one environment root. */
  documentPaths(root: string): string[] {
    return [...this.documents.keys()].filter((path) => this.rootOf(path) === root && !this.isUnselected(path) && workspaceScriptOf(path) === null);
  }

  /** The scripts of All Code and the Open Workspace that count as users of a name, each script once. */
  serverScripts(root: string): CountedScript[] {
    if (!this.countServerScripts) return [];
    const paths = [...this.documents.keys()].filter((path) => workspaceScriptOf(path)?.root === root);
    return countedServerScripts(paths, this.processNamesOf(root), this.selections.get(root.toLowerCase()) ?? null);
  }

  /** Every script that can call a library of the environment, each once, with whether its process is not selected. */
  possibleCallers(root: string): { path: string; segments: string[] | null; isHidden: boolean }[] {
    const paths = [...this.documents.keys()].filter((path) => this.rootOf(path) === root);
    const downloaded = paths.filter((path) => workspaceScriptOf(path) === null).map((path) => ({ path, segments: null, isHidden: this.isUnselected(path) }));
    if (!this.countServerScripts) return downloaded;
    const isHidden = (segments: readonly string[]): boolean => isExcludedScript(segments, this.processNamesOf(root), this.selections.get(root.toLowerCase()) ?? null);
    return [...downloaded, ...serverRules(paths).map((rule) => ({ ...rule, isHidden: isHidden(rule.segments) }))];
  }

  /** False until Get All Code ran, so no rule is known. */
  hasAllCode(root: string): boolean {
    return [...this.documents.keys()].some((path) => {
      const script = workspaceScriptOf(path);
      return script?.area === "allCode" && script.root === root;
    });
  }

  /**
   * Paths of the `.bml` documents in the folder of one environment, Loose scripts included, without the processes that are
   * not selected. Unlike `documentPaths`, it finds Loose scripts also when the folder has no marker file.
   */
  documentPathsBelow(folder: string): string[] {
    const isBelow = (path: string, dir: string): boolean => path.toLowerCase().startsWith(`${dir.toLowerCase()}/`);
    const root = normalizePath(folder);
    const otherEnvironments = [...this.markerDirs].filter((dir) => isBelow(dir, root));
    return [...this.documents.keys()].filter((path) => isBelow(path, root) && !otherEnvironments.some((dir) => isBelow(path, dir)) && !this.isUnselected(path) && workspaceScriptOf(path) === null);
  }

  lookupDataTable(fromPath: string, name: string): ParsedDataTable | undefined {
    const tables = this.dataTables(fromPath);
    return tables.find((t) => t.name === name) ?? tables.find((t) => t.name.toLowerCase() === name.toLowerCase());
  }

  lookupDataTableColumn(fromPath: string, tableName: string, colName: string): ParsedDataTableColumn | undefined {
    const table = this.lookupDataTable(fromPath, tableName);
    if (table === undefined) return undefined;
    return table.columns.find((c) => c.name === colName) ?? table.columns.find((c) => c.name.toLowerCase() === colName.toLowerCase());
  }

  /** All call sites of `target` in its own environment. */
  referencesTo(target: ScriptEntry): CallSite[] {
    const root = this.rootOf(target.codePath);
    const sites: CallSite[] = [];
    for (const path of this.documents.keys()) {
      // Rename edits every place found here, and a copy or a file of All Code is not the script on the server.
      if (this.rootOf(path) !== root || this.isUnselected(path) || workspaceScriptOf(path) !== null) continue;
      const parsed = this.parseOf(path);
      if (parsed === undefined) continue;
      for (const call of libraryCalls(parsed.program)) {
        if (call.kind === target.location.kind && this.resolve(path, call.kind, call.name) === target) sites.push({ ...call, path });
      }
    }
    return sites;
  }
}
