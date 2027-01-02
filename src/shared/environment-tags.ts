// The environment tag: which of a fixed list of environments (DEV, TEST, PROD...) an environment of a customer is. The
// name stays free text and is the folder and the key of the password; the tag only says what the environment is.

import type { Customer, Environment, EnvironmentPlace, EnvironmentType } from "./environments.ts";

const numbered = (name: string): string[] => [name, `${name}1`, `${name}2`, `${name}3`];

/** In the order of the dropdown. */
export const ENVIRONMENT_TAGS: readonly string[] = [...["DEV", "SIT", "TEST", "UAT", "QA", "STAGE", "TRAIN", "PRODFIX"].flatMap(numbered), "PROD"];

type Tagged = Pick<Environment, "name" | "tag">;

export const isEnvironmentTag = (value: unknown): value is string => typeof value === "string" && ENVIRONMENT_TAGS.includes(value);

/** The chosen tag, or the one that the name itself says, whatever its capitals. Undefined when the user must choose. */
export function tagOf({ name, tag }: Tagged): string | undefined {
  if (isEnvironmentTag(tag)) return tag;
  const fromName = name.trim().toUpperCase();
  return isEnvironmentTag(fromName) ? fromName : undefined;
}

/** A PRODFIX site is normally a copy of production, so it is protected in the same way. */
export const typeOfTag = (tag: string): EnvironmentType => (tag.startsWith("PROD") ? "prod" : "non-prod");

/** What the user sees: "DEV", or "DEV-FIX (DEV)" when the name says something else. Never use it as a key or a folder of the workspace. */
export function environmentTitle(environment: Tagged): string {
  const tag = tagOf(environment);
  if (tag === undefined) return environment.name;
  return environment.name.trim().toUpperCase() === tag ? tag : `${environment.name} (${tag})`;
}

/** Each tag that another environment of the customer has, with the title of that environment. */
export function usedTags(environments: readonly Tagged[], own: string | null): ReadonlyMap<string, string> {
  const used = new Map<string, string>();
  for (const environment of environments) {
    const tag = tagOf(environment);
    if (tag !== undefined && environment.name.toLowerCase() !== own?.toLowerCase() && !used.has(tag)) used.set(tag, environmentTitle(environment));
  }
  return used;
}

/** Why a connection cannot be saved with this tag; null when it can. */
export function tagProblem(customer: Customer, own: string | null, tag: unknown): string | null {
  if (!isEnvironmentTag(tag)) return "Choose which environment this is, for example DEV or TEST.";
  const user = usedTags(customer.environments, own).get(tag);
  return user === undefined ? null : `${customer.name} already has a ${tag} environment: ${user}. Choose another one.`;
}

export function placeFor(customer: string, environment: Environment): EnvironmentPlace {
  return { customer, environment: environment.name, title: environmentTitle(environment), type: environment.type, ...(environment.mode === undefined ? {} : { mode: environment.mode }) };
}

/** Would the band of a page show the same? */
export const samePlace = (a: EnvironmentPlace, b: EnvironmentPlace): boolean =>
  a.customer === b.customer && a.environment === b.environment && a.title === b.title && a.type === b.type && a.mode === b.mode;

/** The title of the environment of a place. */
export const placeTitle = (place: Pick<EnvironmentPlace, "environment" | "title">): string => place.title ?? place.environment;

/** Marks production in words, once: "LIVE (PROD)" stays as it is. */
export const withProdMark = (title: string, isProd: boolean): string => (isProd && !title.endsWith("(PROD)") ? `${title} (PROD)` : title);

/** "Acme / DEV-FIX (DEV)", for titles and messages. */
export const environmentLabel = (customer: string, environment: Tagged): string => `${customer} / ${environmentTitle(environment)}`;

export const placeLabel = (place: EnvironmentPlace): string => `${place.customer} / ${placeTitle(place)}`;
