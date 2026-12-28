// An Explorer without fetched tasks or deployments, for tests about its other rows.
export const noTasks = { listOf: () => undefined, recordsOf: () => [], lastDeployment: () => undefined } as never;

/** Without a BML Search. */
export const noSearches = { of: () => undefined };
