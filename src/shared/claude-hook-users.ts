// The part of the Claude Code hook that keeps the AI out of `<environment>/users-and-groups/`: the CPQ users of a site, with
// names, logins and emails. Unlike a script, no file there can be allowed by naming it. Pure: `holdsUsers` looks on the disk.

import { withoutMentions } from "./command-mentions.ts";
import type { CommandPlace, ShellTool } from "./command-mentions.ts";
import { globToRegExp } from "./glob-match.ts";
import { normalizePath, USERS_FOLDER } from "./pathing.ts";

/** Is there a folder with stored users in this folder, or below it? */
export type HoldsUsers = (dir: string) => boolean;

const USERS_DENY_REASON =
  `Blocked by the Oracle CPQ BML Workbench extension: ${USERS_FOLDER} holds the CPQ users of a site with their names, logins and emails. That is personal data, so it is never read or searched, also when the user names a file there. ` +
  "When you search the folder of an environment, search its metadata folder, or give a glob that skips JSON files (for example `*.md`). If you need something about a user or a group, ask the user.";

/** The name as a whole, also in its short form of Windows. A source file such as `users-and-groups.ts` is something else. */
const NAME = String.raw`(?:${USERS_FOLDER}(?!\.(?!json)\w|[\w-])|users-~\d)`;
const NAMED = new RegExp(String.raw`(?<![\w-])${NAME}`, "i");
/** In a shell command: a part of a path, or the folder to go to. */
const NAMED_AS_PATH = new RegExp(String.raw`[\\/]${NAME}|(?<![\w-])${NAME}[\\/]|\b(?:cd|pushd|sl|Set-Location)\s+["']?${NAME}`, "i");
const FILES = [`${USERS_FOLDER}.json`, "changes.json"];

const resolve = (cwd: string, path: string): string => {
  const windows = path.replace(/^\/([a-z])(?=\/|$)/i, "$1:");
  return normalizePath(/^([a-z]:|[\\/])/i.test(windows) ? windows : `${cwd}/${windows}`);
};

/** The folder in front of the first wildcard, and the rest. */
function splitGlob(path: string): { dir: string; rest: string } {
  const parts = path.split("/");
  const at = parts.findIndex((part) => /[*?[{]/.test(part));
  return at < 0 ? { dir: path, rest: "" } : { dir: parts.slice(0, at).join("/") || "/", rest: parts.slice(at).join("/") };
}

/** Can one of these globs, used somewhere above the folder, open a file in it? In doubt yes. */
export function globReachesUsers(globs: string): boolean {
  const reaches = (glob: string): boolean => {
    const parts = glob.replace(/\\/g, "/").split("/");
    // `metadata/..` is the folder above it again.
    if (glob.startsWith("!") || parts.includes("..") || /\{[^}]*\//.test(glob)) return true;
    // The folder is never inside metadata.
    if (parts.includes("metadata")) return false;
    const [folder, file] = [parts.at(-2), parts.at(-1) ?? ""];
    return FILES.some((name) => globToRegExp(file).test(name)) && (folder === undefined || globToRegExp(folder).test(USERS_FOLDER));
  };
  const each = globs.split(/\s+|,(?![^{]*\})/).filter((glob) => glob !== "");
  return each.length === 0 || each.some(reaches);
}

interface Segment {
  program: string;
  args: string[];
  isPiped: boolean;
}

const TOKEN = /(?:"[^"]*"|'[^']*'|\\ |[^\s"'`|;&()<>])+|\|\||&&|[`|;&()<>\n]/g;

/** The single commands of a command line, with their words without quotes. */
function segmentsOf(command: string): Segment[] {
  const segments: Segment[] = [];
  let words: string[] = [];
  let isPiped = false;
  for (const token of [...(command.match(TOKEN) ?? []), ";"]) {
    if (!/^(?:\|\||&&|[`|;&()<>\n])$/.test(token)) {
      words.push(token.replace(/["']/g, "").replace(/\\ /g, " "));
      continue;
    }
    while (/^(\w+=.*|xargs|sudo|time|do|then)$/.test(words[0] ?? "")) words.shift();
    if (words.length > 0) segments.push({ program: words[0].toLowerCase(), args: words.slice(1), isPiped });
    words = [];
    isPiped = token === "|";
  }
  return segments;
}

const SEARCH = /^(grep|egrep|rg|findstr)$/;
const LISTING = /^(find|get-childitem|gci|dir|ls)$/;
/** These show or stage names; they open no file. */
const ONLY_NAMES = /^(git|echo|printf|mkdir|stat)$/;

function isRecursive({ program, args, isPiped }: Segment, tool: ShellTool): boolean {
  if (program === "find") return true;
  if (program === "rg") return !isPiped;
  if (program === "findstr") return args.some((arg) => /^\/\w*s/i.test(arg));
  if (SEARCH.test(program)) return args.some((arg) => /^-[a-zA-Z]*[rR]|^--(dereference-)?recursive|^-d$/.test(arg));
  return LISTING.test(program) && tool === "PowerShell" && args.some((arg) => /^-r/i.test(arg));
}

const FILTER = /^(?:--include|-g|--i?glob|-i?name|-i?path|-filter|-include)$/i;
const TYPE = /^(?:-t|--type)$/;
/** Other options whose next word is their value. */
const WITH_VALUE = /^(?:-[ABCmMjdDE]|--(?:color|colors|encoding|sort|sortr|max-depth|max-count|context|exclude|exclude-dir|replace|type-not))$/;
const PATTERN = /^(?:-[a-zA-Z]*[ef]|--regexp|--file)$/;

/** What a recursive command looks for (`filters`) and the words that can be folders. */
function partsOf({ program, args }: Segment): { filters: string[]; targets: string[] } {
  const filters: string[] = [];
  const words: string[] = [];
  let hasPattern = !SEARCH.test(program);
  for (let i = 0; i < args.length; i++) {
    const [, name, value] = /^(--[\w-]+)=(.*)$/.exec(args[i]) ?? [null, args[i], undefined];
    const next = (): string => value ?? args[++i] ?? "";
    if (FILTER.test(name)) filters.push(next());
    else if (TYPE.test(name)) filters.push(`*.${next()}`);
    else if (program !== "find" && PATTERN.test(name)) {
      next();
      hasPattern = true;
    } else if (WITH_VALUE.test(name)) next();
    else if (!/^-|^\/\w{1,2}$/.test(name)) words.push(name);
  }
  // `find . -not -name x` finds everything else.
  const isInverted = args.some((arg) => /^(!|-not|-o|-or)$/.test(arg));
  return { filters: isInverted ? [] : filters.filter((filter) => !filter.startsWith("!")), targets: hasPattern ? words : words.slice(1) };
}

const LEFT_OUT = new RegExp(String.raw`^(?:--exclude-dir=|--i?glob=)?!?[*/]*${USERS_FOLDER}[*/]*$`);
const isLeftOut = ({ args }: Segment): boolean =>
  args.some((arg, i) => LEFT_OUT.test(arg) && (arg.startsWith("--exclude-dir=") || arg.includes("!") || args[i - 1] === "--exclude-dir"));

/** Does this command open files of the folder without naming it: with a wildcard, or by a search from above? */
function segmentReaches(segment: Segment, cwd: string, tool: ShellTool, holdsUsers: HoldsUsers): boolean {
  if (isRecursive(segment, tool)) {
    const { filters, targets } = partsOf(segment);
    if (isLeftOut(segment) || (filters.length > 0 && !filters.some(globReachesUsers))) return false;
    return (targets.length === 0 ? ["."] : targets).some((target) => {
      const { dir, rest } = splitGlob(resolve(cwd, target));
      return holdsUsers(dir) && (!/\.[^/]+$/.test(rest) || globReachesUsers(rest));
    });
  }
  if (LISTING.test(segment.program) || ONLY_NAMES.test(segment.program)) return false;
  return segment.args.some((arg) => {
    const { dir, rest } = splitGlob(resolve(cwd, arg));
    return rest.includes("/") && holdsUsers(dir) && globReachesUsers(rest);
  });
}

/** The commands that reach the folder; `cd` counts for those after it. */
function commandReaches(command: string, cwd: string, tool: ShellTool, holdsUsers: HoldsUsers, counts: (program: string) => boolean): boolean {
  let folder = cwd;
  return segmentsOf(command).some((segment) => {
    if (/^(cd|pushd|sl|set-location)$/.test(segment.program)) folder = resolve(folder, segment.args.at(-1) ?? ".");
    return counts(segment.program) && segmentReaches(segment, folder, tool, holdsUsers);
  });
}

function shellReason(original: string, tool: ShellTool, place: CommandPlace, reads: RegExp, holdsUsers: HoldsUsers): string | null {
  const reachesCustomerCode = (dir: string): boolean => place.reachesCustomerCode(dir) || holdsUsers(dir);
  const command = withoutMentions(original, tool, { ...place, reachesCustomerCode });
  // The option that leaves the folder out names it, and is no read.
  const rest = command.replace(new RegExp(String.raw`(?:--exclude-dir[= ]|(?:-g|--i?glob)[= ](?=["']?!))["']?[!*/]*${USERS_FOLDER}[*/]*["']?`, "g"), " ");
  const { cwd } = place;
  if (NAMED_AS_PATH.test(rest) || (NAMED.test(rest) && holdsUsers(cwd)) || (NAMED.test(cwd) && reads.test(rest))) return USERS_DENY_REASON;
  if (!reads.test(original)) return null;
  // A search pattern is removed as a mention, and then the folder that is searched cannot be told from it.
  const reaches = commandReaches(original, cwd, tool, holdsUsers, (program) => SEARCH.test(program)) || commandReaches(command, cwd, tool, holdsUsers, (program) => !SEARCH.test(program));
  return reaches ? USERS_DENY_REASON : null;
}

const textOf = (value: unknown): string => (typeof value === "string" ? value : "");

/** Why a tool call may not run because of the stored users, or null. `reads`: the shell commands that show a file. */
export function usersReason(tool: string, args: Record<string, unknown>, place: CommandPlace, reads: RegExp, holdsUsers: HoldsUsers): string | null {
  const { cwd } = place;
  if (tool === "Read" || tool === "NotebookRead") return NAMED.test(resolve(cwd, textOf(args.file_path))) ? USERS_DENY_REASON : null;
  if (tool === "Grep") {
    const [path, glob] = [resolve(cwd, textOf(args.path)), textOf(args.glob)];
    return NAMED.test(path) || NAMED.test(glob) || (globReachesUsers(glob) && holdsUsers(path)) ? USERS_DENY_REASON : null;
  }
  if (tool === "Glob") {
    const full = resolve(resolve(cwd, textOf(args.path)), textOf(args.pattern));
    const { dir, rest } = splitGlob(full);
    return NAMED.test(full) || (/\/|\*\*/.test(rest) && globReachesUsers(rest) && holdsUsers(dir)) ? USERS_DENY_REASON : null;
  }
  return tool === "Bash" || tool === "PowerShell" ? shellReason(textOf(args.command), tool, place, reads, holdsUsers) : null;
}
