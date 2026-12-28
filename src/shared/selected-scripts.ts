// The rows that the user selected in the Explorer, to compare them or to put them in a zip: which are different, how each is
// called beside the others, and where each lies in the zip. Pure.

import { diskName } from "./all-code.ts";
import { counted } from "./counted.ts";
import { isSameCode } from "./library-match.ts";
import { returnTextOf } from "./return-text.ts";
import { copyOf } from "./script-types.ts";

/** More comparisons than this in one tab say nothing any more. */
export const MAX_COMPARE = 10;

export interface SelectedScript {
  /** The full name, as in CPQ, without `.bml`. */
  name: string;
  /** For example `Acme / DEV`. */
  environment: string;
  /** For example "All Code". */
  area: string;
  /** The folders of the script in the Explorer, without the environment and the area. */
  folders: readonly string[];
  code: string;
  /** "Script 2", for a script that has the name of others in the folder of its rule. */
  number?: string;
}

/** The name of each script, or what it returns when it is one of several with that name, with what tells it apart from the others behind it: the environment, the area or its last folder. */
export function titlesOf(scripts: readonly SelectedScript[]): string[] {
  const parts = scripts.map(({ environment, area, folders }) => [environment, area, folders[folders.length - 1] ?? ""]);
  const differs = [0, 1, 2].filter((at) => new Set(parts.map((of) => of[at])).size > 1);
  // Beside a script of another rule, the name of the rule says more than what the script returns.
  const isOneRule = new Set(scripts.map(({ name }) => copyOf(name).name)).size === 1;
  return scripts.map(({ name, number, code }, i) => {
    const result = isOneRule && number !== undefined ? returnTextOf(code) : null;
    const about = [result === null ? undefined : number, ...differs.map((at) => parts[i][at])].filter((part) => part !== undefined && part !== "").join(", ");
    return `${result?.label ?? name}${about === "" ? "" : ` (${about})`}`;
  });
}

export interface ComparePlan<S> {
  /** The base first; each other script is compared with it. */
  base: S;
  different: S[];
  /** The same code as the base. */
  same: S[];
}

export function comparePlan<S extends { code: string }>([base, ...others]: readonly [S, ...S[]]): ComparePlan<S> {
  return { base, different: others.filter(({ code }) => !isSameCode(base.code, code)), same: others.filter(({ code }) => isSameCode(base.code, code)) };
}

/** What the user reads about the scripts that are not in the comparison, or null when all are different. */
export function sameCodeMessage(base: string, same: readonly string[], different: number): string | null {
  if (same.length === 0) return null;
  const rest = different === 0 ? "There is nothing to compare." : `The comparison shows the other ${counted(different, "script")}.`;
  return `Same code as ${base}: ${same.join("; ")}. ${rest}`;
}

/** The names of rules can be long, and Windows opens no path of more than 260 characters. */
const MAX_FOLDER = 40;

/** Where each script lies in the zip, in the same order. The environment is a folder only when there are several. */
export function zipPathsOf(scripts: readonly SelectedScript[]): string[] {
  const hasSeveral = new Set(scripts.map(({ environment }) => environment)).size > 1;
  const taken = new Set<string>();
  return scripts.map(({ name, environment, area, folders }) => {
    // The Script type stays whole, because only its end tells two types apart.
    const short = folders.map((folder, i) => diskName(i === folders.length - 1 ? folder : diskName(folder).slice(0, MAX_FOLDER)));
    const path = [...(hasSeveral ? [diskName(environment)] : []), diskName(area), ...short, diskName(name)].join("/");
    let free = path;
    for (let count = 2; taken.has(free.toLowerCase()); count++) free = `${path} (${count})`;
    taken.add(free.toLowerCase());
    return `${free}.bml`;
  });
}
