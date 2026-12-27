// Which library of All Code is which downloaded library. All Code knows only the CPQ name and the folders of a download
// only the variable name, so the Meta file, which has both, connects them. This module alone decides it. Pure.

import { diskName } from "./all-code.ts";

export interface NamedCode {
  /** The CPQ name. */
  name: string;
  code: string;
}

export type LibraryState = "same" | "different" | "onlyLocal" | "onlyAllCode" | "notCertain";

export interface LibraryPair<L extends NamedCode, A extends NamedCode> {
  state: LibraryState;
  local: L | null;
  allCode: A | null;
}

/** All Code writes a name as a file name, so both names are compared like that. */
const nameKey = (name: string): string => diskName(name.trim()).toLowerCase();

/** Only the ends of lines and the space around the code are ignored. */
const plain = (code: string): string => code.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").trim();

export const isSameCode = (a: string, b: string): boolean => plain(a) === plain(b);

function byName<T extends NamedCode>(items: readonly T[]): Map<string, T[]> {
  const found = new Map<string, T[]>();
  for (const item of items) found.set(nameKey(item.name), [...(found.get(nameKey(item.name)) ?? []), item]);
  return found;
}

/** The libraries of one place: the Util libraries, or those of one commerce process. Every library is in exactly one pair. */
export function pairLibraries<L extends NamedCode, A extends NamedCode>(local: readonly L[], allCode: readonly A[]): LibraryPair<L, A>[] {
  const here = byName(local);
  const there = byName(allCode);
  const pairs: LibraryPair<L, A>[] = [];
  for (const key of new Set([...here.keys(), ...there.keys()])) {
    const left = [...(here.get(key) ?? [])];
    let right = [...(there.get(key) ?? [])];
    const unpaired: L[] = [];
    for (const one of left) {
      const twin = right.find((other) => isSameCode(one.code, other.code));
      if (twin === undefined) unpaired.push(one);
      else {
        right = right.filter((other) => other !== twin);
        pairs.push({ state: "same", local: one, allCode: twin });
      }
    }
    if (unpaired.length === 1 && right.length === 1) pairs.push({ state: "different", local: unpaired[0], allCode: right[0] });
    else {
      const isUnclear = unpaired.length > 0 && right.length > 0;
      for (const one of unpaired) pairs.push({ state: isUnclear ? "notCertain" : "onlyLocal", local: one, allCode: null });
      for (const other of right) pairs.push({ state: isUnclear ? "notCertain" : "onlyAllCode", local: null, allCode: other });
    }
  }
  return pairs;
}

export const isSameName = (a: string, b: string): boolean => nameKey(a) === nameKey(b);

/** What `pairLibraries` says about one script. `others`: the other scripts of its place with this name. */
export function matchOf<L extends NamedCode>(script: NamedCode, local: readonly L[], others: readonly NamedCode[] = []): { library: L | null; isUncertain: boolean } {
  const named = local.filter((one) => isSameName(one.name, script.name));
  const pair = pairLibraries(named, [script, ...others]).find(({ allCode }) => allCode === script);
  return { library: pair?.local ?? null, isUncertain: pair?.state === "notCertain" };
}
