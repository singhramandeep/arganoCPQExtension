// Show All Details: asks CPQ for everything about one user. The answer is only given back and never stored, and no message or
// log line here says who it is about.

import * as vscode from "vscode";
import { isSameSite, siteIdOf } from "../shared/cpq-users.ts";
import type { CpqUser, UserDetails, UsersAndGroups } from "../shared/cpq-users.ts";
import { resolvePassword } from "./choose-environment.ts";
import { fetchUserDetails } from "./cpq-api.ts";
import { showErrorMessage } from "./dialogs.ts";
import type { EnvironmentService } from "./environment-service.ts";
import { log } from "./files.ts";
import { OTHER_SITE } from "./group-access.ts";
import { withElapsed } from "./progress.ts";
import { httpStatusWords } from "./safe-error-words.ts";
import type { UsersPlace } from "./users-store.ts";

export interface UserDetailsDeps {
  service: EnvironmentService;
  output: vscode.OutputChannel;
}

export interface UserDetailsQuestion {
  place: UsersPlace;
  user: CpqUser;
  /** The fetch that the page shows at this moment. */
  shown: () => UsersAndGroups | undefined;
  /** The page is closed. */
  closed: AbortSignal;
}

/** Null when there is nothing to show: with a message after an error, without one after Cancel or when the page shows another fetch by now. */
export async function readAllDetails({ service, output }: UserDetailsDeps, { place, user, shown, closed }: UserDetailsQuestion): Promise<UserDetails | null> {
  const now = service.findEnvironment(place.customer, place.environment);
  if (now === null) return null;
  if (!isSameSite(shown() ?? null, { site: siteIdOf(now.environment.url) })) {
    void showErrorMessage(OTHER_SITE);
    return null;
  }
  const password = await resolvePassword(service, now);
  if (password === null) return null;
  const fetchedAt = shown()?.fetchedAt;
  const cancelled = new AbortController();
  const signal = AbortSignal.any([cancelled.signal, closed]);
  try {
    const details = await withElapsed({ location: vscode.ProgressLocation.Notification, title: "Reading all details of the user...", cancellable: true }, (_progress, token) => {
      token.onCancellationRequested(() => cancelled.abort());
      return fetchUserDetails(now.environment, password, user, signal);
    });
    // A newer fetch came in between: the details would stand beside other data.
    return signal.aborted || shown()?.fetchedAt !== fetchedAt ? null : details;
  } catch (error) {
    if (signal.aborted) return null;
    const status = httpStatusWords(error);
    log(output, `All details of a user of ${service.labelOf(place.customer, place.environment)} could not be read${status}`);
    void showErrorMessage(`The details could not be read from CPQ${status}. The user can be gone: select Fetch Again to see.`);
    return null;
  }
}
