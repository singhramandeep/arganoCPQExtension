// Where BML code names a user group or a CPQ user, and how certain that is. This module alone decides it, from the strings
// of the parsed script. A name that is only built while the script runs cannot be found, so an empty list means "no
// reference found", never "not used". The result holds no code, but its keys are people: never write or log it. Pure.

import { usedVariableNames, walk } from "./analysis.ts";
import { addressesOf, groupedBy, groupKey, userKey } from "./cpq-users.ts";
import type { UsersAndGroups } from "./cpq-users.ts";
import { buildLineStarts, lineOf } from "./lines.ts";
import { parse } from "./parser.ts";

/** Used: the script also reads the groups or the login of the user, or has a full email. Possible: only the name is there. */
export type ReferenceLevel = "used" | "possible";

export interface ScriptReference {
  path: string;
  /** From 1. */
  line: number;
  level: ReferenceLevel;
  /** Another company has a group with this name, so the script can mean that one. Always false for a user. */
  sameNameInOtherCompany: boolean;
}

/** Each list is in the order of script and line, with one reference for a line. A key without a reference is not there. */
export interface UserReferences {
  /** By `groupKey`. */
  groups: ReadonlyMap<string, readonly ScriptReference[]>;
  /** By `userKey`. */
  users: ReadonlyMap<string, readonly ScriptReference[]>;
}

export interface SearchedScript {
  path: string;
  code: string;
}

type KeysByName = ReadonlyMap<string, readonly string[]>;
type References = Map<string, ScriptReference[]>;

interface SearchedNames {
  groups: KeysByName;
  logins: KeysByName;
  /** In small letters. */
  emails: KeysByName;
}

function keysByName<T>(rows: readonly T[], namesOf: (row: T) => readonly string[], keyOf: (row: T) => string): KeysByName {
  return new Map([...groupedBy(rows, namesOf)].map(([name, same]) => [name, [...new Set(same.map(keyOf))]]));
}

/** A `+` before the `@` belongs to the email; one after its domain separates. */
const EMAILS = /[^@+,;|~][^@,;|~]*@[^@+,;|~]+/g;

/** The whole text and its parts. An email is one part, also with a `+` in it. */
function namesIn(text: string): Set<string> {
  const withoutEmails = text.replace(EMAILS, "@");
  const parts = [text, ...text.split(/[,;|~]/), ...(text.match(EMAILS) ?? []), ...withoutEmails.split(/[+,;|~]/)];
  return new Set(parts.map((part) => part.trim()).filter((part) => part !== ""));
}

/** Two matches in one line are one reference, with what is more certain of both. */
function add(found: References, key: string, reference: ScriptReference): void {
  const list = found.get(key) ?? [];
  found.set(key, list);
  const same = list.find(({ path, line }) => path === reference.path && line === reference.line);
  if (same === undefined) return void list.push(reference);
  if (reference.level === "used") same.level = "used";
  same.sameNameInOtherCompany &&= reference.sameNameInOtherCompany;
}

function searchScript({ path, code }: SearchedScript, names: SearchedNames, groups: References, users: References): void {
  const { program } = parse(code);
  const read = usedVariableNames(program);
  const levelWith = (variable: string): ReferenceLevel => (read.has(variable) ? "used" : "possible");
  const groupLevel = levelWith("_system_user_groups");
  const loginLevel = levelWith("_system_user_login");
  const starts = buildLineStarts(code);
  walk(program, (node) => {
    if (node.kind !== "String") return;
    const line = lineOf(starts, node.start) + 1;
    const addAll = (found: References, keys: readonly string[] = [], level: ReferenceLevel, sameNameInOtherCompany: boolean): void => {
      for (const key of keys) add(found, key, { path, line, level, sameNameInOtherCompany });
    };
    for (const name of namesIn(node.value)) {
      const [sameGroup, sameLogin] = [names.groups.get(name), names.logins.get(name)];
      addAll(groups, sameGroup, groupLevel, (sameGroup?.length ?? 0) > 1);
      addAll(users, sameLogin, loginLevel, false);
      addAll(users, names.emails.get(name.toLowerCase()), "used", false);
    }
  });
}

function inOrder(found: References): References {
  for (const list of found.values()) list.sort((a, b) => a.path.localeCompare(b.path) || a.line - b.line);
  return found;
}

/** In steps, one before each script, for `withPauses`. Give each script once. */
export function* userReferencesWork(data: Pick<UsersAndGroups, "groups" | "users">, scripts: Iterable<SearchedScript>): Generator<undefined, UserReferences> {
  const names: SearchedNames = {
    groups: keysByName(data.groups, ({ variableName }) => [variableName], groupKey),
    logins: keysByName(data.users, ({ login }) => [login], userKey),
    emails: keysByName(data.users, ({ email }) => addressesOf(email), userKey),
  };
  const groups: References = new Map();
  const users: References = new Map();
  for (const script of scripts) {
    yield;
    searchScript(script, names, groups, users);
  }
  return { groups: inOrder(groups), users: inOrder(users) };
}
