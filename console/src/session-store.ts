// Keeps a super admin signed in on this computer, so that the password and the code are needed once in 7 days. Only what
// renews the sign-in is kept, never the password. Signing out deletes it.

export const KEEP_MS = 7 * 24 * 60 * 60_000;

export interface SavedSession {
  /** The service that it belongs to. */
  url: string;
  refreshToken: string;
  /** Milliseconds. Counted from the code of the authenticator, and never moved. */
  until: number;
}

export interface SessionStore {
  read(): SavedSession | null;
  write(session: SavedSession | null): void;
  /** Each renewal ends the one before, so two tabs must not renew at the same time. */
  alone<T>(work: () => Promise<T>): Promise<T>;
}

const SESSION = "access-console-session";

export const browserStore: SessionStore = {
  read() {
    try {
      const raw = JSON.parse(localStorage.getItem(SESSION) ?? "null") as Partial<SavedSession> | null;
      return typeof raw?.url === "string" && typeof raw.refreshToken === "string" && typeof raw.until === "number" ? { url: raw.url, refreshToken: raw.refreshToken, until: raw.until } : null;
    } catch {
      return null;
    }
  },
  write(session) {
    if (session === null) localStorage.removeItem(SESSION);
    else localStorage.setItem(SESSION, JSON.stringify(session));
  },
  alone: async (work) => navigator.locks.request(SESSION, work),
};
