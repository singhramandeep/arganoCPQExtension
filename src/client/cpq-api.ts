// Explicit, opt-in CPQ REST client. This is the only module in `src/` allowed to make network calls.

export function adminMetaUrl(baseUrl: string): string {
  return `${baseUrl.replace(/\/+$/, "")}/rest/v19/adminMeta`;
}

/** The adminMeta actions that take a zip upload and return a zip of log files. */
export type AdminMetaAction = "validate" | "forceSave" | "forceDeploy";

export function adminMetaActionUrl(baseUrl: string, action: AdminMetaAction): string {
  return `${baseUrl.replace(/\/+$/, "")}/rest/v19/adminMeta/actions/${action}`;
}

export function adminMetaValidateUrl(baseUrl: string): string {
  return adminMetaActionUrl(baseUrl, "validate");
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

export function commerceAttributeMenuItemsUrl(
  baseUrl: string,
  processVarName: string,
  docVarName: string,
  attributeVarName: string,
  offset: number,
  limit: number,
): string {
  const base = baseUrl.replace(/\/+$/, "");
  const proc = encodeURIComponent(processVarName);
  const doc = encodeURIComponent(docVarName);
  const attr = encodeURIComponent(attributeVarName);
  return `${base}/rest/v19/commerceProcesses/${proc}/documents/${doc}/attributes/${attr}/menuItems?offset=${offset}&limit=${limit}`;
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

export async function fetchCommerceAttributeMenuItems(
  env: { url: string; username: string },
  password: string,
  processVarName: string,
  docVarName: string,
  attributeVarName: string,
  signal?: AbortSignal,
): Promise<unknown[]> {
  const headers = { Authorization: basicAuthHeader(env.username, password), Accept: "application/json" };
  return fetchAllPages(async (offset, limit) => {
    const url = commerceAttributeMenuItemsUrl(env.url, processVarName, docVarName, attributeVarName, offset, limit);
    const response = await fetch(url, { method: "GET", headers, signal });
    if (!response.ok) {
      throw new Error(`CPQ API returned HTTP ${response.status} ${response.statusText} for ${url}`);
    }
    return (await response.json()) as PaginatedResponse;
  });
}

export function dataTablesUrl(baseUrl: string, offset: number, limit: number): string {
  return `${baseUrl.replace(/\/+$/, "")}/rest/v19/datatables?offset=${offset}&limit=${limit}`;
}

export function dataTableFieldsUrl(baseUrl: string, tableName: string, offset: number, limit: number): string {
  const base = baseUrl.replace(/\/+$/, "");
  return `${base}/rest/v19/datatables/${encodeURIComponent(tableName)}/fields?offset=${offset}&limit=${limit}`;
}

async function fetchJsonPage(
  url: string,
  headers: Record<string, string>,
  signal?: AbortSignal,
): Promise<PaginatedResponse> {
  const response = await fetch(url, { method: "GET", headers, signal });
  if (!response.ok) {
    throw new Error(`CPQ API returned HTTP ${response.status} ${response.statusText} for ${url}`);
  }
  return (await response.json()) as PaginatedResponse;
}

export async function fetchDataTables(
  env: { url: string; username: string },
  password: string,
  signal?: AbortSignal,
): Promise<unknown[]> {
  const headers = { Authorization: basicAuthHeader(env.username, password), Accept: "application/json" };
  return fetchAllPages((offset, limit) => fetchJsonPage(dataTablesUrl(env.url, offset, limit), headers, signal));
}

export async function fetchDataTableFields(
  env: { url: string; username: string },
  password: string,
  tableName: string,
  signal?: AbortSignal,
): Promise<unknown[]> {
  const headers = { Authorization: basicAuthHeader(env.username, password), Accept: "application/json" };
  return fetchAllPages((offset, limit) => fetchJsonPage(dataTableFieldsUrl(env.url, tableName, offset, limit), headers, signal));
}

/** Row-count probe: one row from adminCustom{TableName} with totalResults. */
export function dataTableRowCountUrl(baseUrl: string, tableName: string): string {
  const base = baseUrl.replace(/\/+$/, "");
  return `${base}/rest/v19/adminCustom${encodeURIComponent(tableName)}?limit=1&totalResults=true`;
}

export function parseDataTableRowCount(raw: unknown): number | null {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const total = (raw as { totalResults?: unknown }).totalResults;
  return typeof total === "number" && Number.isFinite(total) ? total : null;
}

export async function fetchDataTableRowCount(
  env: { url: string; username: string },
  password: string,
  tableName: string,
  signal?: AbortSignal,
): Promise<number> {
  const url = dataTableRowCountUrl(env.url, tableName);
  const response = await fetch(url, {
    method: "GET",
    headers: { Authorization: basicAuthHeader(env.username, password), Accept: "application/json" },
    signal,
  });
  if (!response.ok) {
    throw new Error(`CPQ API returned HTTP ${response.status} ${response.statusText} for ${url}`);
  }
  const count = parseDataTableRowCount(await response.json());
  if (count === null) throw new Error(`CPQ API response for ${url} did not include a numeric totalResults`);
  return count;
}

/** Posts a zip of BML/meta files to an adminMeta action and returns the zip of log files the server sends back. */
export async function postAdminMetaAction(
  action: AdminMetaAction,
  env: { url: string; username: string },
  password: string,
  zipBytes: Uint8Array,
  signal?: AbortSignal,
): Promise<Uint8Array> {
  const url = adminMetaActionUrl(env.url, action);
  const form = new FormData();
  const copy = new Uint8Array(zipBytes.byteLength);
  copy.set(zipBytes);
  form.append("file", new Blob([copy], { type: "application/zip" }), `${action}.zip`);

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
    throw new Error(`CPQ ${action} API returned HTTP ${response.status} ${response.statusText}${detail ? `: ${detail.slice(0, 300)}` : ""}`);
  }
  return new Uint8Array(await response.arrayBuffer());
}

