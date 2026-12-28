// What a BML Search asks CPQ for: the keywords as the user typed them, the requests, and their answers as one list. Pure.

import type { NameTerms, SearchTerms } from "./search-terms.ts";

/** One request for each "any of" keyword. */
export const MAX_ANY = 10;

/** One keyword per line, so a keyword can have spaces. */
export function keywordsOf(text: unknown): string[] {
  if (typeof text !== "string") return [];
  return [...new Set(text.split(/\r?\n/).map((line) => line.trim()).filter((line) => line !== ""))];
}

/** Nearly every script has a space, so this finds them all. */
export const EVERY_SCRIPT = " ";

function namesFrom(raw: Readonly<Record<string, unknown>>): NameTerms | undefined {
  const names = { all: keywordsOf(raw.nameAll), any: keywordsOf(raw.nameAny), none: keywordsOf(raw.nameNone) };
  return names.all.length + names.any.length + names.none.length === 0 ? undefined : names;
}

const wantsName = ({ names }: SearchTerms): boolean => names !== undefined && names.all.length + names.any.length > 0;

/** The conditions from the page, which can send anything. */
export const termsFrom = (raw: Readonly<Record<string, unknown>>): SearchTerms => {
  const names = namesFrom(raw);
  return { ...codeTermsFrom(raw), ...(names === undefined ? {} : { names }) };
};

const codeTermsFrom = (raw: Readonly<Record<string, unknown>>): SearchTerms => ({
  all: keywordsOf(raw.all),
  any: keywordsOf(raw.any),
  none: keywordsOf(raw.none),
  matchCase: raw.matchCase === true,
  wholeWord: raw.wholeWord === true,
  ignoreComments: raw.ignoreComments === true,
});

/** Why the search cannot start, or null. */
export function problemWith(terms: SearchTerms): string | null {
  const { all, any } = terms;
  if (all.length === 0 && any.length === 0) return wantsName(terms) ? null : "Enter a keyword in Contains all of or Contains any of, for the code or for the name.";
  return all.length === 0 && any.length > MAX_ANY ? `Enter at most ${MAX_ANY} keywords in Contains any of. Each one is a search on the CPQ server.` : null;
}

/** The texts to ask CPQ for, which looks only in the code. With "all of" one is enough, and the longest finds the fewest scripts. */
export function requestsFor({ all, any }: SearchTerms): string[] {
  if (all.length === 0 && any.length === 0) return [EVERY_SCRIPT];
  return all.length === 0 ? [...any] : [all.reduce((longest, term) => (term.length > longest.length ? term : longest))];
}

/** The search in one line, for example `tax + rate, not print, name: config, not recommend`. */
export function searchTitle({ names, ...code }: SearchTerms): string {
  return [conditionsText(code), names === undefined ? "" : `name: ${conditionsText(names)}`].filter((text) => text !== "").join(", ");
}

function conditionsText({ all, any, none }: NameTerms): string {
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
