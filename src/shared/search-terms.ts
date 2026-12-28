// The conditions of a BML Search. CPQ can only find scripts that contain one text, without looking at capital letters.
// This module decides which texts CPQ is asked for, and which of the scripts it sends meet the other conditions. Pure.

import { lex } from "./lexer.ts";

export interface SearchTerms {
  /** The script has every one of these. */
  all: readonly string[];
  /** The script has at least one of these. */
  any: readonly string[];
  /** The script has none of these. */
  none: readonly string[];
  matchCase?: boolean;
  wholeWord?: boolean;
  /** A keyword in a comment does not count, also for `none`. */
  ignoreComments?: boolean;
}

/** One request for each "any of" keyword. */
export const MAX_ANY = 10;

/** One keyword per line, so a keyword can have spaces. */
export function keywordsOf(text: unknown): string[] {
  if (typeof text !== "string") return [];
  return [...new Set(text.split(/\r?\n/).map((line) => line.trim()).filter((line) => line !== ""))];
}

/** Why the search cannot start, or null. */
export function problemWith({ all, any }: SearchTerms): string | null {
  if (all.length === 0 && any.length === 0) return "Enter a keyword in Contains all of or Contains any of. CPQ needs a text to look for.";
  return all.length === 0 && any.length > MAX_ANY ? `Enter at most ${MAX_ANY} keywords in Contains any of. Each one is a search on the CPQ server.` : null;
}

/** The texts to ask CPQ for. With "all of" one is enough, and the longest finds the fewest scripts. */
export function requestsFor({ all, any }: SearchTerms): string[] {
  return all.length === 0 ? [...any] : [all.reduce((longest, term) => (term.length > longest.length ? term : longest))];
}

/** The search in one line, for example `tax + rate, not print`. */
export function searchTitle({ all, any, none }: SearchTerms): string {
  const wanted = [...(all.length === 0 ? [] : [all.join(" + ")]), ...(any.length === 0 ? [] : [any.join(" or ")])];
  return [...wanted, ...(none.length === 0 ? [] : [`not ${none.join(", not ")}`])].join(", ");
}

/** The answers of several requests as one list: a script that two of them found is there once. */
export function mergeAnswers(answers: readonly (readonly unknown[])[], newestFirst: boolean): unknown[] {
  if (answers.length === 1) return [...answers[0]];
  const merged = new Map<string, unknown[]>();
  for (const answer of answers) {
    const here = new Map<string, unknown[]>();
    for (const item of answer) {
      const key = JSON.stringify(item);
      here.set(key, [...(here.get(key) ?? []), item]);
    }
    // CPQ can have two scripts that are the same in everything it sends: those stay two.
    for (const [key, items] of here) if (items.length > (merged.get(key)?.length ?? 0)) merged.set(key, items);
  }
  const added = (item: unknown): number => Date.parse(String((item as { dateAdded?: unknown } | null)?.dateAdded ?? ""));
  const items = [...merged.values()].flat();
  // Without a date that can be read, the order of the requests stays.
  return items.some((item) => Number.isNaN(added(item))) ? items : items.sort((a, b) => (newestFirst ? added(b) - added(a) : added(a) - added(b)));
}

export interface TermCount {
  term: string;
  count: number;
}

export interface SearchMatcher {
  /** `isFromCpq`: CPQ found it, so it has the text that was asked for. */
  isMatch(code: string, isFromCpq: boolean): boolean;
  /** How often each wanted keyword is in the code. */
  counts(code: string): TermCount[];
  /** Where the wanted keywords are, in order and without overlap. */
  ranges(code: string): [start: number, end: number][];
}

function patternOf(term: string, { matchCase, wholeWord }: SearchTerms): RegExp {
  const text = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const isWord = (char: string): boolean => /\w/.test(char);
  // Only at an end that is part of a word: `(tax` has no word before it.
  const before = wholeWord === true && isWord(term[0]) ? "(?<!\\w)" : "";
  const after = wholeWord === true && isWord(term[term.length - 1]) ? "(?!\\w)" : "";
  return new RegExp(`${before}${text}${after}`, matchCase === true ? "g" : "gi");
}

/** The code with every comment as spaces, so that each position stays the same. */
function withoutComments(code: string): string {
  let text = "";
  let at = 0;
  for (const { start, end } of lex(code).comments) {
    text += code.slice(at, start) + " ".repeat(end - start);
    at = end;
  }
  return text + code.slice(at);
}

export function matcherOf(terms: SearchTerms): SearchMatcher {
  const { all, any, none } = terms;
  const wanted = [...new Set([...all, ...any])].map((term) => ({ term, pattern: patternOf(term, terms) }));
  const unwanted = none.map((term) => patternOf(term, terms));
  // CPQ looks at none of these three.
  const isStrict = terms.matchCase === true || terms.wholeWord === true || terms.ignoreComments === true;
  const asked = new Set(requestsFor(terms));
  const read = (code: string): string => (terms.ignoreComments === true ? withoutComments(code) : code);
  const has = (code: string, pattern: RegExp): boolean => {
    pattern.lastIndex = 0;
    return pattern.test(code);
  };
  const hasTerm = (code: string, term: string): boolean => wanted.some((w) => w.term === term && has(code, w.pattern));
  return {
    isMatch(source, isFromCpq) {
      const code = read(source);
      // What CPQ found is right by itself, unless the user asks for more than CPQ looks at.
      const isTrusted = isFromCpq && !isStrict;
      const hasAll = all.every((term) => (isTrusted && asked.has(term)) || hasTerm(code, term));
      const hasAny = any.length === 0 || (isTrusted && all.length === 0) || any.some((term) => hasTerm(code, term));
      return hasAll && hasAny && !unwanted.some((pattern) => has(code, pattern));
    },
    counts(source) {
      const code = read(source);
      return wanted.map(({ term, pattern }) => ({ term, count: code.match(pattern)?.length ?? 0 }));
    },
    ranges(source) {
      const code = read(source);
      const found = wanted.flatMap(({ pattern }) => [...code.matchAll(pattern)].map((match): [number, number] => [match.index, match.index + match[0].length]));
      const merged: [number, number][] = [];
      for (const [start, end] of found.sort((a, b) => a[0] - b[0] || a[1] - b[1])) {
        const last = merged[merged.length - 1];
        if (last !== undefined && start <= last[1]) last[1] = Math.max(last[1], end);
        else merged.push([start, end]);
      }
      return merged;
    },
  };
}
