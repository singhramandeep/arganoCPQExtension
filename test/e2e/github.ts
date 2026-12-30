// A GitHub that knows a newer version of the extension, but whose files cannot be reached. No request leaves the computer.

import { LATEST_RELEASE_URL, releaseUrl } from "../../src/shared/update-check.ts";

/** Returns a function that takes it away again. */
export function offerVersion(version: string): () => void {
  const { fetch } = globalThis;
  globalThis.fetch = async (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    if (url === LATEST_RELEASE_URL) return new Response(null, { status: 302, headers: { location: releaseUrl(version) } });
    if (url.includes("github")) throw new TypeError("fetch failed");
    return fetch(input, init);
  };
  return () => void (globalThis.fetch = fetch);
}
