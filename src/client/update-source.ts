// The only module that calls GitHub, to look for a new version of the extension and to download it (ADR 0018).
// A request holds nothing about the user, a customer or an environment, and is never sent a second time.

import { LATEST_RELEASE_URL, checksumIn, downloadUrl, isDownloadAddress, releaseApiUrl, versionOfRedirect } from "../shared/update-check.ts";
import { readBoundedBytes } from "./cpq-api.ts";

export interface UpdateSource {
  /** The version of the newest release. */
  newestVersion(): Promise<string>;
  /** The SHA-256 of the `.vsix` of a release, or null when GitHub gives none. */
  checksumOf(version: string, signal: AbortSignal): Promise<string | null>;
  /** The `.vsix` of a release. */
  download(version: string, signal: AbortSignal): Promise<Uint8Array>;
}

interface Limit {
  timeoutMs: number;
  /** What the user reads when it is over. */
  tooLong: string;
}

const ANSWER: Limit = { timeoutMs: 15_000, tooLong: "GitHub did not answer within 15 seconds" };
const DOWNLOAD: Limit = { timeoutMs: 5 * 60_000, tooLong: "the download took longer than 5 minutes" };
const MAX_ANSWER_BYTES = 1024 * 1024;
const MAX_FILE_BYTES = 100 * 1024 * 1024;
const MAX_REDIRECTS = 5;

/** Without a version: GitHub does not need to know which one runs here. */
const HEADERS = { "user-agent": "oracle-cpq-bml-workbench" };

type Send = (url: string, init: RequestInit) => Promise<Response>;

const isRedirect = (status: number): boolean => status >= 300 && status < 400;

const release = (response: Response): Promise<void> => response.body?.cancel().catch(() => undefined) ?? Promise.resolve();

/** `send` is replaced only by the tests, which use a server of their own. There is no setting for the address, because it decides which file is installed. */
export function githubReleases(send: Send = (url, init) => fetch(url, init)): UpdateSource {
  async function withTimeLimit<T>({ timeoutMs, tooLong }: Limit, userSignal: AbortSignal | undefined, run: (get: (url: string) => Promise<Response>) => Promise<T>): Promise<T> {
    const timeout = AbortSignal.timeout(timeoutMs);
    const signal = userSignal === undefined ? timeout : AbortSignal.any([userSignal, timeout]);
    try {
      return await run((url) => send(url, { headers: HEADERS, redirect: "manual", credentials: "omit", signal }));
    } catch (error) {
      if (timeout.aborted && userSignal?.aborted !== true) throw new Error(tooLong, { cause: error });
      // `fetch` says only "fetch failed"; what happened is in the cause.
      if (error instanceof TypeError) {
        const code = (error.cause as { code?: unknown } | undefined)?.code;
        throw new Error(`GitHub could not be reached${typeof code === "string" ? ` (${code})` : ""}`, { cause: error });
      }
      throw error;
    }
  }

  return {
    newestVersion: () =>
      withTimeLimit(ANSWER, undefined, async (get) => {
        const response = await get(LATEST_RELEASE_URL);
        await release(response);
        if (!isRedirect(response.status)) throw new Error(`GitHub answered with status ${response.status}`);
        const version = versionOfRedirect(response.headers.get("location"));
        if (version === null) throw new Error("GitHub did not name a release of this extension");
        return version;
      }),

    checksumOf: (version, userSignal) =>
      withTimeLimit(ANSWER, userSignal, async (get) => {
        const response = await get(releaseApiUrl(version));
        if (response.status !== 200) {
          await release(response);
          const isLimit = response.status === 429 || (response.status === 403 && response.headers.get("x-ratelimit-remaining") === "0");
          throw new Error(isLimit ? "GitHub allows no more requests from your network at the moment" : `GitHub answered with status ${response.status}`);
        }
        const text = new TextDecoder().decode(await readBoundedBytes(response, MAX_ANSWER_BYTES, "GitHub"));
        try {
          return checksumIn(JSON.parse(text), version);
        } catch {
          return null;
        }
      }),

    download: (version, userSignal) =>
      withTimeLimit(DOWNLOAD, userSignal, async (get) => {
        let url = downloadUrl(version);
        for (let redirects = 0; redirects <= MAX_REDIRECTS; redirects += 1) {
          if (!isDownloadAddress(url)) throw new Error("GitHub sent the download to an address that is not its own");
          const response = await get(url);
          if (response.status === 200) return await readBoundedBytes(response, MAX_FILE_BYTES, "GitHub");
          await release(response);
          if (!isRedirect(response.status)) throw new Error(`GitHub answered with status ${response.status}`);
          const location = response.headers.get("location") ?? "";
          url = URL.canParse(location, url) ? new URL(location, url).href : "";
        }
        throw new Error("GitHub redirected the download too often");
      }),
  };
}
