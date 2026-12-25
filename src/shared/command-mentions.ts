// Text in a shell command that only mentions a file and cannot read it: a here-document that is written to a file, a commit
// message, a search pattern, or a list of names. The Claude Code hook (claude-hook-policy.ts) removes it before it looks for
// reads of customer code. Only forms that are certainly text are removed; everything else stays, so it is judged as before.

export type ShellTool = "Bash" | "PowerShell";

/** Where the command runs, and whether a folder holds or lies in customer code. */
export interface CommandPlace {
  cwd: string;
  reachesCustomerCode: (dir: string) => boolean;
}

/** Where a command starts: at the beginning, after a separator, or after a word that runs it. */
const START = String.raw`(?<=^[ \t]*|[;&|(][ \t]*|\b(?:git|xargs|do|then)[ \t]+)`;
/** Quoted text without a command substitution. */
const QUOTED = String.raw`(?:'[^']*'|"(?:\\.|(?!\$\()[^"\\${"`"}])*")`;
/** The command ends here and its output goes to the screen or a file, not to another command. */
const NOT_PIPED = String.raw`(?=[ \t]*(?:>{1,2}[ \t]*[^\s|;&<>()]+[ \t]*)?(?:$|;|&&|\|\|))`;

const HEREDOC = /^(.*?)<<(-?)\s*(['"]?)(\w+)\3(.*)$/;
/** `cat > file <<'E'`. */
const WRITING_HEAD = /(^|[;&|]\s*|\s)(cat|tee)\b[^|;&()]*$/;
/** `git commit -m "$(cat <<'E'` or `git commit -F - <<'E'`. */
const MESSAGE_HEAD = /(\s-m|--(message|body|title|notes))[\s=]*"?\$\(\s*cat\s*$|\bgit\s+commit\b[^|;&]*\s(-F|--file)[\s=]*-\s*$/;
/** What `dropHeredocs` leaves of a message: `$(cat <<'E'` and its closing lines. */
const EMPTIED_MESSAGE = /\$\(\s*cat\s*<<-?\s*(['"]?)(\w+)\1[ \t]*\n\s*\2[ \t]*\n?\s*\)/g;

/** Removes the lines of here-documents that are written to a file or are a message. Those of programs, such as `python -`, stay. */
function dropHeredocs(command: string): string {
  const lines = command.split(/\r?\n/);
  const kept: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    kept.push(lines[i]);
    const opening = HEREDOC.exec(lines[i]);
    if (opening === null) continue;
    const [, head, dash, quote, word, tail] = opening;
    const end = lines.findIndex((line, at) => at > i && (dash === "" ? line : line.replace(/^\t+/, "")) === word);
    if (end === -1) continue;
    const body = lines.slice(i + 1, end);
    const piped = /(^|[^|])\|(?!\|)/.test(tail);
    const expands = quote === "" && /\$\(|`/.test(body.join("\n"));
    const isText = MESSAGE_HEAD.test(head) || (WRITING_HEAD.test(head) && !head.includes("$("));
    if (!isText || piped || expands) kept.push(...body);
    kept.push(lines[end]);
    i = end;
  }
  return kept.join("\n");
}

const QUOTED_MESSAGE = new RegExp(String.raw`(\b(?:git[ \t]+(?:commit|tag|merge)|gh[ \t]+(?:issue|pr|release))\b[^|;&\n]{0,300}?[ \t](?:-[a-z]*m|--(?:message|body|title|notes))[ \t=]+)${QUOTED}`, "g");
const POWERSHELL_MESSAGE = /(\bgit\s+commit\b[^|;&\n]*\s-m\s+)@'\r?\n[\s\S]*?\r?\n'@/gi;
const POWERSHELL_WRITTEN = /@'\r?\n[\s\S]*?\r?\n'@(?=\s*\|\s*(set-content|add-content|out-file)\b)/gi;

/** Options of a search that take no separate value, or a number. `-e`, `-f`, `-g` and their long forms change what the next word means, so they stop the match. */
const SEARCH_OPTIONS = String.raw`(?:[ \t]+(?:-[a-zA-Z]*[ABCm][ \t]*\d+|-(?![a-zA-Z]*[efg])[a-zA-Z]+|--(?!regexp|file)[a-z-]+=[^\s"'|;&]+))*`;
const SEARCH_PATTERN = new RegExp(String.raw`(${START}(?:grep|egrep|rg)${SEARCH_OPTIONS}[ \t]+)(?:${QUOTED}|[^\s"'|;&<>()$${"`"}*-][^\s"'|;&<>()$${"`"}*]*)(?=[\s;|&)]|$)`, "gm");
const POWERSHELL_SEARCH_PATTERN = new RegExp(String.raw`(\bselect-string[ \t]+-pattern[ \t]+)${QUOTED}`, "gi");
const PRINTED_TEXT = new RegExp(String.raw`${START}(?:echo|printf)(?:[ \t]+${QUOTED})+${NOT_PIPED}`, "gm");
/** Commands that show, make or stage names without opening the files, unless `opensListed`. */
const NAME_LIST = new RegExp(String.raw`${START}(?:ls|stat|find|mkdir|add|status|ls-files|check-ignore)(?=[ \t])(?:${QUOTED}|[^\s"'|;&<>()#${"`"}]|[ \t])*(?=$|[;|&>])`, "gm");

/** `find -exec` runs a command on each file; `git add -p` and `git status -v` print contents. */
function opensListed(list: string): boolean {
  if (/^find\b/.test(list)) return /\s-(exec|ok)/.test(list);
  return /^(add|status)\b/.test(list) && /\s(-[a-z]*[pvie][a-z]*|--(patch|verbose|interactive|edit))\b/.test(list);
}

/** Commands that open only the files they are given by name, or none. Anything else, such as `xargs`, `awk` or `./run`, may use the text. */
const SAFE_PROGRAMS: Record<ShellTool, RegExp> = {
  Bash: /^(cat|head|tail|tee|grep|egrep|rg|sed|wc|sort|uniq|cut|tr|echo|printf|cd|pwd|ls|file|mkdir|touch|true|git|gh|node|python3?|npm|npx|tsc)$/,
  PowerShell: /^(set-content|add-content|out-file|select-string|select-object|measure-object|write-host|write-output|get-content|gc|git|gh|node|npm|npx|tsc|'')$/i,
};
/** Of those, the ones that take piped names as text. `node` and `python` could open them. */
const SAFE_AFTER_PIPE: Record<ShellTool, RegExp> = {
  Bash: /^(cat|head|tail|tee|grep|egrep|sed|wc|sort|uniq|cut|tr)$/,
  PowerShell: /^(set-content|add-content|out-file|select-object|measure-object)$/i,
};
/** Git and GitHub commands that do not print file contents, with only options that are known not to. */
const SAFE_GIT = /^git( (add|status|ls-files|check-ignore|push|fetch|branch|rev-parse)( [^\s-]\S*| -u| --show-current)*| (commit|log)( [^\s-]\S*| -| -m| -a| -am| -q| -F| -n| -\d+| --(oneline|stat|amend|no-edit|name-only|all|graph|decorate|message)| --(format|pretty|message)=\S*)*)?$/;
/** Only the names and counts of a change. `git show HEAD:file` would print the file. */
const SAFE_GIT_SUMMARY = /^git (diff|show) --(stat|shortstat|name-only|name-status)( [^\s:-][^\s:]*| --| --(cached|staged)| --(format|pretty)=\S*)*$/;
const SAFE_GH = /^gh (issue|pr|release) (create|edit|comment|list|view|close)\b/;

/** Options of a recursive search that take no separate word, except the number after A, B, C or m. In `rg`, `-r` and `-E` take one. */
const PLAIN_GREP_OPTION = /^(-[nilcwvrRhHosFE]*([ABCm]\d*)?|--(?!regexp|file)[a-z-]+=.*)$/;
const PLAIN_RG_OPTION = /^(-[nilcwvHosuF]*([ABCm]\d*)?|--(?!regexp|file)[a-z-]+=.*)$/;
/** `sed` scripts that only replace or print; others can run a command or open a file. */
const PLAIN_SED_SCRIPT = /^(s(.)(?:(?!\2).)*\2(?:(?!\2).)*\2[gIip\d]*|\d+(,(\d+|\$))?p)$/;

const HIDDEN_SPACE = "\u0000";
const HIDDEN_SIGN = "\u0001";
/** Quoted text as one word without separators or wildcards, so that the rest can be split on them. */
function hideQuoted(text: string): string {
  return text.replace(/'([^']*)'|"((?:\\.|[^"\\])*)"/g, (whole, single?: string, double?: string) => {
    const inner = single ?? double ?? "";
    if (inner === "") return whole === "''" ? whole : HIDDEN_SIGN;
    return inner.replace(/["']/g, HIDDEN_SIGN).replace(/\s/g, HIDDEN_SPACE).replace(/[;&|<>(){}[\]*?#]/g, HIDDEN_SIGN);
  });
}

/** The folder after `cd`, or the folder or file a search looks in. Null when it depends on a variable. */
function resolveFolder(cwd: string, target: string): string | null {
  if (/[$~]/.test(target) || target.includes(HIDDEN_SIGN) || target === "-") return null;
  const path = target.replaceAll(HIDDEN_SPACE, " ").replace(/^\/([a-z])(?=\/|$)/i, "$1:");
  return /^([a-z]:|[\\/])/i.test(path) ? path : `${cwd}/${path}`;
}

/** Does a recursive search stay away from customer code? A search kept to other file types, such as `--include=*.ts`, does. */
function searchIsSafe(program: string, options: readonly string[], targets: readonly string[], cwd: string | null, place: CommandPlace): boolean {
  const recursive = program === "rg" || options.some((o) => /^-[a-z]*r/i.test(o) || /^-[a-zA-Z]*d|^--(dereference-)?recursive|recurse/.test(o));
  if (!recursive) return true;
  if (!options.every((o) => (program === "rg" ? PLAIN_RG_OPTION : PLAIN_GREP_OPTION).test(o))) return false;
  const includes = options.filter((o) => o.startsWith("--include="));
  if (includes.length > 0 && includes.every((o) => /\.(?!(bml|json|md)$)[a-z0-9]+$/i.test(o))) return true;
  return (targets.length === 0 ? ["."] : targets).every((target) => {
    const folder = cwd === null ? null : resolveFolder(cwd, target);
    return folder !== null && !/(^|[\\/])\.\.([\\/]|$)/.test(folder) && !place.reachesCustomerCode(folder);
  });
}

/**
 * Is every command that is left known to leave the removed text alone? Otherwise written text could be run and printed names opened,
 * so the command is judged whole. This is a list of what is safe, not of what is dangerous, because a list of dangers always misses some.
 */
function restIsSafe(rest: string, tool: ShellTool, place: CommandPlace): boolean {
  const text = rest
    .replace(EMPTIED_MESSAGE, "")
    .replace(/<<-?\s*(['"]?)(\w+)\1([^\n]*)\n\s*\2(?=\n|$)/g, "$3");
  // A comment can hold a single quote, which would hide the lines after it.
  if (/\$\(|`|\$_(?!\w)|!\$|(^|\s)#/.test(text)) return false;
  const hidden = hideQuoted(text).replace(/\d?>&\d/g, "").replace(/\d?>{1,2}[ \t]*[^\s;&|<>]+/g, "");
  if (/["'<(){}[\]#]/.test(hidden.replace(/(?<!\S)''(?!\S)/g, ""))) return false;
  const wildcards = hidden.split(/[\s;|&]+/).filter((word) => /\*|[^$]\?|^\?/.test(word));
  if (wildcards.some((word) => !/\.(?!(bml|json|md)$)[a-z0-9]+$/i.test(word))) return false;

  let cwd: string | null = place.cwd;
  let separator = "";
  for (const part of hidden.split(/(\|\||&&|[;&|\n])/)) {
    if (/^(\|\||&&|[;&|\n])$/.test(part)) {
      separator = part;
      continue;
    }
    // `NAME=value`, `time` and `timeout 60` in front of a command change nothing about what it opens.
    const command = tool === "Bash" ? part.trim().replace(/^(?:(?:\w+=\S*|time|timeout[ \t]+\d+[smh]?)(?:\s+|$))+/, "") : part.trim();
    const words = command.split(/\s+/).filter((word) => word !== "");
    if (words.length === 0) continue;
    const [program, ...args] = words;
    if (!(separator === "|" ? SAFE_AFTER_PIPE : SAFE_PROGRAMS)[tool].test(program)) return false;
    const options = args.filter((a) => a.startsWith("-"));
    const targets = args.filter((a, i) => !a.startsWith("-") && !(/^\d+$/.test(a) && /^-[a-zA-Z]*[ABCm]$/.test(args[i - 1] ?? "")));
    if (options.some((o) => o.startsWith("--files0-from"))) return false;
    if (program === "git" && !SAFE_GIT.test(words.join(" ")) && !SAFE_GIT_SUMMARY.test(words.join(" "))) return false;
    if (program === "gh" && !SAFE_GH.test(words.join(" "))) return false;
    if (program === "sed" && !(options.every((o) => /^-[nirE]+$/.test(o)) && PLAIN_SED_SCRIPT.test(targets[0] ?? ""))) return false;
    // A program in a file or the tests; not code in the command itself (`-c`, `-e`), which could open the names.
    if (/^(node|python3?)$/i.test(program) && !/^(--test|--no-warnings|[^-].*)$/.test(args[0] ?? "")) return false;
    if (/^(node|python3?)$/i.test(program) && options.some((o) => /^(-[a-z]*[cep]|--(eval|print).*)$/.test(o))) return false;
    if (program === "npm" && !/^(test|run)$/.test(args[0] ?? "")) return false;
    if (program === "npx" && !/^(tsc|eslint|prettier)$/.test(args[0] ?? "")) return false;
    if (program === "cd") cwd = cwd === null ? null : resolveFolder(cwd, targets[0] ?? "~");
    if (/^(grep|egrep|rg)$/.test(program) && !searchIsSafe(program, options, targets, cwd, place)) return false;
  }
  return true;
}

/** Removes every quoted `-m`, `--title` or `--body` of a command that has more than one. */
function dropQuotedMessages(command: string): string {
  const next = command.replace(QUOTED_MESSAGE, "$1");
  return next === command ? next : dropQuotedMessages(next);
}

/** The command without the text that only mentions files, or the whole command when the rest of it could use that text. */
export function withoutMentions(command: string, tool: ShellTool, place: CommandPlace): string {
  const rest = tool === "PowerShell"
    ? dropQuotedMessages(command.replace(POWERSHELL_MESSAGE, "$1")).replace(POWERSHELL_WRITTEN, "''").replace(POWERSHELL_SEARCH_PATTERN, "$1")
    : dropQuotedMessages(dropHeredocs(command))
        .replace(SEARCH_PATTERN, "$1")
        .replace(PRINTED_TEXT, "")
        .replace(NAME_LIST, (list) => (opensListed(list) ? list : ""));
  return restIsSafe(rest, tool, place) ? rest : command;
}
