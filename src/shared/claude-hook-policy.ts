// The Claude Code PreToolUse hook's decision (dist/claude-hook.cjs): stop the AI from reading existing customer BML
// (`.bml` and `-meta.json` inside a CPQ environment) to copy names or patterns. Pure: the caller reads stdin and transcripts.
//
// A script may be read only when the conversation names it: the user mentioned it or opened it in the editor
// (`<ide_opened_file>`), the main agent named it in a subagent's task, or the AI created or edited it itself.
// Its own `-meta.json` follows the script. Everything else in the CPQ layout is denied, with the reason sent back to the AI.

import { withoutMentions } from "./command-mentions.ts";
import { ALL_CODE_PATHS_FILE } from "./all-code.ts";
import { isOriginPath, workspaceScriptOf } from "./open-workspace.ts";
import { ALL_CODE_FOLDER, DOCUMENT_FOLDER, OPEN_WORKSPACE_FOLDER, TASK_CACHE_FOLDER, VERSIONS_FOLDER } from "./pathing.ts";

const CPQ_SEGMENTS = /[\\/](commercedocuments|commerceanddocuments|developertools|configuration|processdefinition)[\\/]/i;
const BML_FILE = /\.bml$/i;
const META_FILE = /-meta\.json$/i;

export interface HookInput {
  tool_name?: unknown;
  tool_input?: Record<string, unknown>;
  cwd?: unknown;
}

const slash = (p: string): string => p.replace(/\\/g, "/");

/** The script name a `.bml` or `-meta.json` path belongs to (`.../sendHold_c/sendHold_c.bml` → `sendhold_c`). */
export function scriptName(path: string): string {
  const base = slash(path).split("/").pop() ?? "";
  return base.replace(/-cpq\.json$/i, "").replace(META_FILE, "").replace(BML_FILE, "").replace(/\.md$/i, "").toLowerCase();
}

/** Developer documents repeat a script's whole code (`<environment>/bml-developer-docs/`), so they follow the same rule as the script. */
const IN_DOCUMENTS = new RegExp(`/${DOCUMENT_FOLDER}(/|$)`, "i");
/** The words of a shell command that name the folder. */
const DOCUMENT_WORDS = new RegExp(`[^\\s"'\`|;&<>]*${DOCUMENT_FOLDER}[^\\s"'\`|;&<>]*`, "gi");

const DOCUMENT_DENY_REASON =
  `Blocked by the Oracle CPQ BML Workbench extension: ${DOCUMENT_FOLDER} holds developer documents with the full code of customer scripts, and this would read them. ` +
  "Search the metadata folder instead (for example path `<environment>/metadata` with glob `*.md`). Only the document of a script the user named or opened may be read.";

/** Is this a customer script, its metadata or its developer document inside a downloaded CPQ environment? */
export function isCustomerCode(path: string): boolean {
  return ((BML_FILE.test(path) || META_FILE.test(path)) && (CPQ_SEGMENTS.test(slash(`/${path}`)) || workspaceScriptOf(`/x/${path}`) !== null)) || isOriginPath(`/${path}`) || IN_DOCUMENTS.test(slash(`/${path}`));
}

const DENY_REASON =
  "Blocked by the Oracle CPQ BML Workbench extension: do not read existing customer BML for names or patterns. " +
  "Names come from the argano-bml tools (find_attribute, find_library, find_data_table); a library's call signature comes from find_library. " +
  "Patterns come from search_docs, lookup_function and the BML rules. Only a script the user named, opened or asked you to change may be read. " +
  "If you need something you cannot find that way, ask the user.";

const REVIEW_DENY_REASON =
  "Blocked by the Oracle CPQ BML Workbench extension: metadata/script-reviews.json holds the saved reviews of customer scripts, including rewritten customer code, so it is never read. " +
  "When you search the metadata folder, give a glob that skips it (for example `*.md`, or a named file such as `attributes.json`). Names come from the argano-bml tools. " +
  "If you need something from a review, ask the user.";

const VERSIONS_DENY_REASON =
  `Blocked by the Oracle CPQ BML Workbench extension: ${VERSIONS_FOLDER} holds earlier versions of customer scripts, so it is never read. ` +
  "If you need an earlier version of a script, ask the user to open it with Compare with Last Fetched or Restore My Version.";

const TASKS_DENY_REASON =
  `Blocked by the Argano BML extension: ${TASK_CACHE_FOLDER} holds logs and exports of CPQ tasks, which can have customer data, so it is never read. ` +
  "If you need something from a task, ask the user to open it on the CPQ Tasks page.";

/** The folders in VS Code's storage: the fetched versions, conflicts and backups, and the Task cache. */
const STORED = [[VERSIONS_FOLDER, VERSIONS_DENY_REASON], [TASK_CACHE_FOLDER, TASKS_DENY_REASON]].map(([folder, reason]) => ({
  reason,
  name: new RegExp(`(^|[^\\w-])${folder}($|[^\\w-])`, "i"),
  /** In a shell command: as part of a path, or as the folder to go to. The word alone is no read. */
  inCommand: new RegExp(`[\\\\/]${folder}($|[^\\w-])|(^|[^\\w-])${folder}[\\\\/]|\\b(cd|pushd|sl|Set-Location)\\s+["']?${folder}($|[^\\w-])`, "i"),
}));

/** Why a path or glob may not be read, or undefined. */
const storedReason = (...texts: string[]): string | undefined => STORED.find(({ name }) => texts.some((text) => name.test(text)))?.reason;

/** The file where each environment keeps its saved Script reviews (`<environment>/metadata/script-reviews.json`). */
export function isReviewStore(path: string): boolean {
  return /[\\/]metadata[\\/]script-reviews\.json$/i.test(path);
}

/** A small glob matcher (`*`, `**`, `?`, `{a,b}`, `[a-z]`), enough to tell whether a search glob can reach one file name. */
function globToRegExp(glob: string): RegExp {
  let source = "";
  let depth = 0;
  const g = glob.replace(/\\/g, "/");
  for (let i = 0; i < g.length; i++) {
    const c = g[i];
    if (c === "*" && g[i + 1] === "*") {
      i++;
      if (g[i + 1] === "/") {
        i++;
        source += "(?:.*/)?";
      } else source += ".*";
    } else if (c === "*") source += "[^/]*";
    else if (c === "?") source += "[^/]";
    else if (c === "{") {
      depth++;
      source += "(?:";
    } else if (c === "}" && depth > 0) {
      depth--;
      source += ")";
    } else if (c === "," && depth > 0) source += "|";
    else if (c === "[" && /^\[!?[\w-]+\]/.test(g.slice(i))) {
      const close = g.indexOf("]", i);
      source += g.slice(i, close + 1).replace("[!", "[^").replace(/-(?=\])/, "\\-");
      i = close;
    }
    else source += c.replace(/[.+^$()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${source}$`, "i");
}

/** True when a search with this glob (or none) would open `metadata/script-reviews.json`. */
export function globReachesReviewStore(glob: string): boolean {
  if (glob.trim() === "") return true;
  const pattern = globToRegExp(glob.trim());
  return pattern.test("script-reviews.json") || pattern.test("metadata/script-reviews.json");
}

/** The documents (paths relative to the searched folder) that a glob or file name opens. One without a slash matches in every subfolder. */
function documentsReached(glob: string, documents: readonly string[]): string[] {
  const cleaned = slash(glob.trim()).replace(/^\.?\//, "");
  if (cleaned === "") return [];
  const pattern = globToRegExp(cleaned);
  return documents.filter((path) => pattern.test(path) || (!cleaned.includes("/") && pattern.test(path.split("/").pop() ?? "")));
}

const IN_METADATA_FOLDER = /[\\/]metadata[\\/]?$/i;

/** A script, or a file beside its copy in the Open Workspace. */
const COPY_FILE = /(\.bml|-(meta|cpq)\.json)$/i;
/** All Code and the copies made from it: both hold customer code under names with spaces. */
const CODE_FOLDERS = `(?:${ALL_CODE_FOLDER}|${OPEN_WORKSPACE_FOLDER})`;
const ALL_CODE_WORD = new RegExp(`(^|[\\\\/=])${CODE_FOLDERS}([\\\\/]|$)`, "i");
// Options that keep a search out of All Code: "--exclude-dir=all-code", or "--glob" with "!" and the folder.
const ALL_CODE_LEFT_OUT = new RegExp(`--exclude-dir[= ]["']?${CODE_FOLDERS}["']?(?=\\s|$)|(?:-g|--glob)[= ]["']?![^\\s"']*${CODE_FOLDERS}[^\\s"']*["']?`, "gi");

/**
 * Judges the All Code paths of a command that reads: null when one may not be read, else the command without them, so
 * the other rules still judge the rest. Folder names in All Code have spaces, so a quoted path is taken whole.
 */
function withoutAllowedAllCode(command: string, inAllCode: boolean, counts: (path: string) => boolean, isNamed: (path: string) => boolean): string | null {
  let rest = command.replace(ALL_CODE_LEFT_OUT, " ");
  for (const word of rest.match(/"[^"]*"|'[^']*'|(?:\\ |[^\s"'`|;&<>])+/g) ?? []) {
    const path = word.replace(/^["']|["']$/g, "").replace(/\\ /g, " ");
    if (!(ALL_CODE_WORD.test(path) && counts(path)) && !(inAllCode && (COPY_FILE.test(path) || /[*?]/.test(path)))) continue;
    const isList = slash(path).endsWith(`${ALL_CODE_FOLDER}/${ALL_CODE_PATHS_FILE}`);
    if (!isList && !(COPY_FILE.test(path) && !/[*?]/.test(path) && isNamed(path))) return null;
    rest = rest.replace(word, () => " ");
  }
  return inAllCode && /(\.bml|-(meta|cpq)\.json)\b/i.test(rest) ? null : rest;
}

/** Script names the conversation allows: words of user text, subagent prompts, and files the AI wrote or edited. */
export function allowedScripts(transcriptLines: readonly string[]): Set<string> {
  return conversation(transcriptLines).allowed;
}

/** `name` in `text`, not as a part of longer words. */
function holdsWhole(text: string, name: string): boolean {
  const isWord = (char: string | undefined): boolean => char !== undefined && /[a-z0-9_]/.test(char);
  for (let at = text.indexOf(name); at !== -1; at = text.indexOf(name, at + 1)) {
    if (!(isWord(text[at - 1]) && isWord(name[0])) && !(isWord(text[at + name.length]) && isWord(name[name.length - 1]))) return true;
  }
  return false;
}

/** True when the conversation names this script. A name in All Code can have several words, so it must appear whole. */
function isNamedIn(transcriptLines: readonly string[], name: string): boolean {
  const { allowed, texts } = conversation(transcriptLines);
  return allowed.has(name) || (/[^a-z0-9_]/.test(name) && texts.some((text) => holdsWhole(text, name)));
}

function conversation(transcriptLines: readonly string[]): { allowed: Set<string>; texts: string[] } {
  const allowed = new Set<string>();
  const texts: string[] = [];
  const addWords = (text: string): void => {
    texts.push(text.toLowerCase());
    for (const word of text.toLowerCase().match(/[a-z0-9_]+/g) ?? []) allowed.add(word);
  };
  for (const line of transcriptLines) {
    let entry: { type?: string; message?: { role?: string; content?: unknown } };
    try {
      entry = JSON.parse(line);
    } catch {
      continue;
    }
    const message = entry.message;
    if (message === undefined) continue;
    const parts = typeof message.content === "string" ? [{ type: "text", text: message.content }] : Array.isArray(message.content) ? (message.content as Record<string, unknown>[]) : [];
    for (const part of parts) {
      if (message.role === "user" && part.type === "text" && typeof part.text === "string") addWords(part.text);
      if (message.role === "assistant" && part.type === "tool_use") {
        const input = (part.input ?? {}) as Record<string, unknown>;
        if ((part.name === "Write" || part.name === "Edit" || part.name === "MultiEdit") && typeof input.file_path === "string") allowed.add(scriptName(input.file_path));
        if ((part.name === "Agent" || part.name === "Task") && typeof input.prompt === "string") addWords(input.prompt);
      }
    }
  }
  return { allowed, texts };
}

const READ_COMMAND = /\b(cat|type|head|tail|less|more|sed|awk|grep|egrep|rg|findstr|select-string|get-content|gc|strings|xxd|od)\b/i;

/** True when the glob keeps a search away from `.bml` and `-meta.json` (for example `*.md`, or `*.json` inside metadata/). */
export function globAvoidsCode(glob: string, path: string): boolean {
  if (glob.trim() === "" || /bml/i.test(glob)) return false;
  const braces = /\.\{([^}]*)\}$/.exec(glob);
  const exts = braces ? braces[1].split(",").map((e) => e.trim().toLowerCase()) : [...glob.matchAll(/\.([A-Za-z0-9]+)$/g)].map((m) => m[1].toLowerCase());
  if (exts.length === 0) return false;
  return exts.every((e) => e !== "json" || (/[\\/]metadata([\\/]|$)/i.test(path) && !globReachesReviewStore(glob)));
}

/** Returns a deny reason, or null to let the tool run. `holdsCustomerCode(dir)` checks the disk for a CPQ environment; `documentsBelow(dir)` lists the developer documents in it, relative to it with `/`. */
export function decide(input: HookInput, transcriptLines: () => readonly string[], holdsCustomerCode: (dir: string) => boolean, documentsBelow: (dir: string) => readonly string[]): string | null {
  const tool = String(input.tool_name ?? "");
  const args = input.tool_input ?? {};
  const cwd = String(input.cwd ?? "");
  const reachesCustomerCode = (dir: string): boolean => isCustomerCode(`${dir}/x.bml`) || /[\\/]metadata([\\/]|$)/i.test(dir) || holdsCustomerCode(dir);
  const isNamed = (path: string): boolean => isNamedIn(transcriptLines(), scriptName(path));
  const allowedPath = (path: string): boolean => !isCustomerCode(path) || isNamed(path);
  const opensDocument = (glob: string, dir: string): boolean => !documentsReached(glob, documentsBelow(dir)).every(isNamed);

  if (tool === "Read" || tool === "NotebookRead") {
    const path = typeof args.file_path === "string" ? args.file_path : "";
    if (isReviewStore(path)) return REVIEW_DENY_REASON;
    const stored = storedReason(path);
    if (stored !== undefined) return stored;
    return allowedPath(path) ? null : DENY_REASON;
  }
  if (tool === "Grep") {
    const path = typeof args.path === "string" && args.path !== "" ? args.path : cwd;
    const glob = typeof args.glob === "string" ? args.glob : "";
    if (isReviewStore(path) || (IN_METADATA_FOLDER.test(path) && globReachesReviewStore(glob))) return REVIEW_DENY_REASON;
    const stored = storedReason(path, glob);
    if (stored !== undefined) return stored;
    if (BML_FILE.test(path) || META_FILE.test(path) || isOriginPath(path)) return allowedPath(path) ? null : DENY_REASON;
    if (IN_DOCUMENTS.test(slash(path))) return /\.md$/i.test(path) && allowedPath(path) ? null : DOCUMENT_DENY_REASON;
    if (/md|[*?{[]/i.test(glob) && opensDocument(glob, path)) return DOCUMENT_DENY_REASON;
    // Another single file. A folder of All Code can have a dot in its name.
    if (/\.[a-z0-9]+$/i.test(path) && (workspaceScriptOf(`${path}/x.bml`) === null || /\.(txt|json|md)$/i.test(path))) return null;
    if (globAvoidsCode(typeof args.glob === "string" ? args.glob : "", path)) return null;
    if (/[\\/]metadata([\\/]|$)/i.test(path) && !/bml/i.test(String(args.glob ?? ""))) return null;
    return isCustomerCode(`${path}/x.bml`) || holdsCustomerCode(path) ? DENY_REASON : null;
  }
  if (tool === "Bash" || tool === "PowerShell") {
    let command = typeof args.command === "string" ? withoutMentions(args.command, tool, { cwd, reachesCustomerCode }) : "";
    if (READ_COMMAND.test(command) && (/script-reviews\.json/i.test(command) || /metadata[\\/]+\*/i.test(command))) return REVIEW_DENY_REASON;
    const stored = STORED.find(({ inCommand }) => inCommand.test(command));
    if (READ_COMMAND.test(command) && stored !== undefined) return stored.reason;
    if (READ_COMMAND.test(command)) {
      // The folder's name alone is not a read: it counts as a full path, or where the folder is really there.
      const named = (command.match(DOCUMENT_WORDS) ?? []).filter((p) => /^([a-z]:|[\\/~$])/i.test(p) || documentsBelow(cwd).length > 0);
      if (!named.every((p) => /\.md$/i.test(p) && !/[*?]/.test(p) && allowedPath(p))) return DOCUMENT_DENY_REASON;
      // `grep -r --include=*.md`, `find -name '*.md' | xargs cat`, or a bare name inside the folder. A search of metadata/ is fine.
      const files = (command.match(/[^\s"'`|;&<>=]+\.md\b/gi) ?? []).filter((p) => !IN_DOCUMENTS.test(slash(`/${p}`)));
      if (!/metadata([\\/\s"']|$)/i.test(command) && files.some((p) => opensDocument(p, cwd))) return DOCUMENT_DENY_REASON;
    }
    if (READ_COMMAND.test(command)) {
      // The folder's name alone is not a read: it counts as a full path, or where the folder can really be.
      const rest = withoutAllowedAllCode(command, workspaceScriptOf(`/x/${cwd}/x.bml`) !== null, (p) => /^([a-z]:|[\\/~$])/i.test(p) || holdsCustomerCode(cwd), isNamed);
      if (rest === null) return DENY_REASON;
      command = rest;
    }
    // Reading is judged again on what is left of the command.
    if (!READ_COMMAND.test(command) || !/\.bml\b|-(meta|cpq)\.json/i.test(command)) return null;
    const paths = command.match(/[^\s"'`|;&<>]+(\.bml|-(?:meta|cpq)\.json)\b/gi) ?? [];
    // A wildcard read (`grep -r --include=*.bml`, `cat **/*.bml`) counts only where the folder holds a CPQ environment.
    if (paths.some((p) => /[*?]/.test(p))) return holdsCustomerCode(cwd) ? DENY_REASON : null;
    // Text that merely mentions "-meta.json" or a guide name is not a read of customer code: only paths inside an environment
    // are, or a bare script name run from a folder that holds one.
    const customer = paths.filter((p) => isCustomerCode(p) || (!/[\\/]/.test(p) && /\.bml$/i.test(p) && holdsCustomerCode(cwd)));
    if (customer.length === 0) return null;
    return customer.every((p) => allowedScripts(transcriptLines()).has(scriptName(p))) ? null : DENY_REASON;
  }
  return null;
}
