// An Explorer without fetched tasks or deployments, for tests about its other rows.
export const noTasks = { tasksOf: () => undefined, lastDeployment: () => undefined, shownCount: () => 10 } as never;

/** Without a BML Search. */
export const noSearches = { of: () => undefined };
