// Which scripts meet the conditions of a BML Search, and where the keywords are in the code. `search-request.ts` decides what
// CPQ is asked for, which can only be one text without looking at capital letters. Pure.

import { lex } from "./lexer.ts";
import { requestsFor } from "./search-request.ts";

/** What this computer looks at and CPQ does not. */
export interface SearchOptions {
  matchCase?: boolean;
  wholeWord?: boolean;
  /** A keyword in a comment does not count, also for `none`. */
  ignoreComments?: boolean;
}

/** Conditions for the name CPQ gives a script, with the Rule group before it. Capital letters never count. */
export interface NameTerms {
  all: readonly string[];
  any: readonly string[];
  none: readonly string[];
}

export interface SearchTerms extends SearchOptions {
  /** Left out when no name was asked for. */
  names?: NameTerms;
  /** The script has every one of these. */
  all: readonly string[];
  /** The script has at least one of these. */
  any: readonly string[];
  /** The script has none of these. */
  none: readonly string[];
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

export function isNameMatch(name: string, names: NameTerms | undefined): boolean {
  if (names === undefined) return true;
  const lower = name.toLowerCase();
  const has = (text: string): boolean => lower.includes(text.toLowerCase());
  return names.all.every(has) && (names.any.length === 0 || names.any.some(has)) && !names.none.some(has);
}

/** Finds every place of a text, as the options of the search say. */
export function patternOf(term: string, { matchCase, wholeWord }: SearchOptions): RegExp {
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
  const needsMoreThanCpq = terms.matchCase === true || terms.wholeWord === true || terms.ignoreComments === true;
  const sentToCpq = new Set(requestsFor(terms));
  const searchable = (code: string): string => (terms.ignoreComments === true ? withoutComments(code) : code);
  const has = (code: string, pattern: RegExp): boolean => {
    pattern.lastIndex = 0;
    return pattern.test(code);
  };
  const hasTerm = (code: string, term: string): boolean => wanted.some((w) => w.term === term && has(code, w.pattern));
  const findsIn = (source: string): { term: string; finds: [start: number, end: number][] }[] => {
    const text = searchable(source);
    return wanted.map(({ term, pattern }) => {
      // `matchAll` starts where an earlier `test` stopped.
      pattern.lastIndex = 0;
      return { term, finds: [...text.matchAll(pattern)].map((match) => [match.index, match.index + match[0].length]) };
    });
  };
  return {
    isMatch(source, isFromCpq) {
      const text = searchable(source);
      // What CPQ found is right by itself, unless the user asks for more than CPQ looks at.
      const isTrusted = isFromCpq && !needsMoreThanCpq;
      const hasAll = all.every((term) => (isTrusted && sentToCpq.has(term)) || hasTerm(text, term));
      const hasAny = any.length === 0 || (isTrusted && all.length === 0) || any.some((term) => hasTerm(text, term));
      return hasAll && hasAny && !unwanted.some((pattern) => has(text, pattern));
    },
    counts(source) {
      return findsIn(source).map(({ term, finds }) => ({ term, count: finds.length }));
    },
    ranges(source) {
      const found = findsIn(source).flatMap(({ finds }) => finds);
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
