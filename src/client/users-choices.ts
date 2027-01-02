// What the step Get Users and Groups remembers for each environment: that its notice was read, and which companies were chosen.
// Kept in VS Code's storage on this computer. It holds login names of companies, never of users.

import { environmentKey } from "../shared/environments.ts";
import type { State } from "./steady-state.ts";
import type { UsersPlace } from "./users-store.ts";

const CHOICES_KEY = "argano.bml.usersStep";

export interface UsersChoice {
  isNoticeSeen?: boolean;
  /** The site of `companies`, as `siteIdOf` gives it. */
  site?: string;
  companies?: string[];
}

const keyOf = ({ customer, environment }: UsersPlace): string => environmentKey(customer, environment);

function allChoices(state: State): Record<string, UsersChoice> {
  const stored = state.get<unknown>(CHOICES_KEY);
  return typeof stored === "object" && stored !== null && !Array.isArray(stored) ? (stored as Record<string, UsersChoice>) : {};
}

export const choiceOf = (state: State, place: UsersPlace): UsersChoice => allChoices(state)[keyOf(place)] ?? {};

/** The companies of the last time; null when there are none, or when they were chosen for another site. */
export function chosenCompanies(state: State, place: UsersPlace, site: string): string[] | null {
  const choice = choiceOf(state, place);
  return choice.site === site && Array.isArray(choice.companies) && choice.companies.length > 0 ? choice.companies : null;
}

export async function rememberChoice(state: State, place: UsersPlace, more: UsersChoice): Promise<void> {
  await state.update(CHOICES_KEY, { ...allChoices(state), [keyOf(place)]: { ...choiceOf(state, place), ...more } });
}

export async function forgetChoice(state: State, place: UsersPlace): Promise<void> {
  const { [keyOf(place)]: gone, ...others } = allChoices(state);
  if (gone !== undefined) await state.update(CHOICES_KEY, others);
}
