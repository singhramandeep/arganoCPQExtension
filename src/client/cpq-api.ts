// Explicit, opt-in CPQ REST client. This is the only module in `src/` allowed to make network calls.

export function adminMetaUrl(baseUrl: string): string {
  return `${baseUrl.replace(/\/+$/, "")}/rest/v19/adminMeta`;
}

export function adminMetaValidateUrl(baseUrl: string): string {
  return `${baseUrl.replace(/\/+$/, "")}/rest/v19/adminMeta/actions/validate`;
}

export function basicAuthHeader(username: string, password: string): string {
  return `Basic ${Buffer.from(`${username}:${password}`, "utf8").toString("base64")}`;
}

export async function downloadAdminMeta(
  env: { url: string; username: string },
  password: string,
  signal?: AbortSignal,
): Promise<Uint8Array> {
  const url = adminMetaUrl(env.url);
  const response = await fetch(url, {
    method: "GET",
    headers: {
      Authorization: basicAuthHeader(env.username, password),
      Accept: "application/zip",
    },
    signal,
  });
  if (!response.ok) {
    throw new Error(`CPQ API returned HTTP ${response.status} ${response.statusText} for ${url}`);
  }
  return new Uint8Array(await response.arrayBuffer());
}

export interface PaginatedResponse<T = unknown> {
  items?: T[];
  hasMore?: boolean;
  count?: number;
  limit?: number;
  offset?: number;
}

export function commerceAttributesUrl(
  baseUrl: string,
  processVarName: string,
  docVarName: string,
  offset: number,
  limit: number,
): string {
  const base = baseUrl.replace(/\/+$/, "");
  const proc = encodeURIComponent(processVarName);
  const doc = encodeURIComponent(docVarName);
  return `${base}/rest/v19/commerceProcesses/${proc}/documents/${doc}/attributes?offset=${offset}&limit=${limit}`;
}

export async function fetchAllPages<T>(
  loadPage: (offset: number, limit: number) => Promise<PaginatedResponse<T>>,
  limit = 1000,
): Promise<T[]> {
  const all: T[] = [];
  let offset = 0;
  for (;;) {
    const page = await loadPage(offset, limit);
    const items = Array.isArray(page.items) ? page.items : [];
    all.push(...items);
    if (!page.hasMore || items.length === 0) break;
    offset += items.length;
  }
  return all;
}

export async function fetchCommerceAttributes(
  env: { url: string; username: string },
  password: string,
  processVarName: string,
  docVarName: string,
  signal?: AbortSignal,
): Promise<unknown[]> {
  const headers = { Authorization: basicAuthHeader(env.username, password), Accept: "application/json" };
  return fetchAllPages(async (offset, limit) => {
    const url = commerceAttributesUrl(env.url, processVarName, docVarName, offset, limit);
    const response = await fetch(url, { method: "GET", headers, signal });
    if (!response.ok) {
      throw new Error(`CPQ API returned HTTP ${response.status} ${response.statusText} for ${url}`);
    }
    return (await response.json()) as PaginatedResponse;
  });
}

export async function validateAdminMeta(
  env: { url: string; username: string },
  password: string,
  zipBytes: Uint8Array,
  signal?: AbortSignal,
): Promise<Uint8Array> {
  const url = adminMetaValidateUrl(env.url);
  const form = new FormData();
  const copy = new Uint8Array(zipBytes.byteLength);
  copy.set(zipBytes);
  form.append("file", new Blob([copy], { type: "application/zip" }), "validate.zip");

  const response = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: basicAuthHeader(env.username, password),
      Accept: "application/zip",
    },
    body: form,
    signal,
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(`CPQ validate API returned HTTP ${response.status} ${response.statusText}${detail ? `: ${detail.slice(0, 300)}` : ""}`);
  }
  return new Uint8Array(await response.arrayBuffer());
}
