// Explicit, opt-in CPQ REST client. This is the only module in `src/` allowed to make network calls.

import { isSecureCpqUrl, sameOriginUrl } from "../shared/environments.ts";
import { extractZip } from "../shared/zip.ts";

export const MAX_PAGINATED_PAGES = 1_000;
export const MAX_PAGINATED_ITEMS = 500_000;
export const MAX_ZIP_RESPONSE_BYTES = 200 * 1024 * 1024;
/** JSON pages (attributes, menu items, data tables) are small; anything bigger is refused. */
export const MAX_JSON_RESPONSE_BYTES = 50 * 1024 * 1024;
/** Time allowed for one JSON page, including reading the body. */
export const JSON_TIMEOUT_MS = 60_000;
/** Time allowed for a zip download or an adminMeta action (validate, save, deploy), including reading the body. */
export const ZIP_TIMEOUT_MS = 10 * 60_000;

/**
 * Sends one CPQ request and reads its body, with a time limit (REVIEW.md B10).
 * Every request carries Basic auth, so anything but https (or http to localhost) is refused first (REVIEW.md B7).
 * The caller's signal (the Cancel button) still works; a timeout reports a clear message instead of an abort error.
 */
export async function cpqRequest<T>(url: string, init: RequestInit, timeoutMs: number, read: (response: Response) => Promise<T>): Promise<T> {
  if (!isSecureCpqUrl(url)) {
    throw new Error(`Refusing to send CPQ credentials to ${url}: the environment URL must use https://. Fix it in BML: Manage Customer Environments.`);
  }
  const timeout = AbortSignal.timeout(timeoutMs);
  const userSignal = init.signal ?? undefined;
  const signal = userSignal === undefined ? timeout : AbortSignal.any([userSignal, timeout]);
  try {
    const response = await fetch(url, { ...init, signal });
    return await read(response);
  } catch (error) {
    if (timeout.aborted && userSignal?.aborted !== true) {
      throw new Error(`CPQ server did not answer within ${Math.round(timeoutMs / 1000)} seconds: ${url}`);
    }
    throw error;
  }
}

async function failOnHttpError(response: Response, url: string): Promise<void> {
  if (response.ok) return;
  await response.body?.cancel().catch(() => undefined);
  throw new Error(`CPQ API returned HTTP ${response.status} ${response.statusText} for ${url}`);
}

/** Parses a JSON body read under the size cap, so a huge or endless response cannot exhaust memory. */
export async function readBoundedJson(response: Response, maxBytes = MAX_JSON_RESPONSE_BYTES): Promise<unknown> {
  const bytes = await readBoundedBytes(response, maxBytes);
  return JSON.parse(new TextDecoder().decode(bytes));
}

async function getJson(url: string, headers: Record<string, string>, signal?: AbortSignal): Promise<unknown> {
  return cpqRequest(url, { method: "GET", headers, signal }, JSON_TIMEOUT_MS, async (response) => {
    await failOnHttpError(response, url);
    return readBoundedJson(response);
  });
}

export function adminMetaUrl(baseUrl: string): string {
  return `${baseUrl.replace(/\/+$/, "")}/rest/v19/adminMeta`;
}

/**
 * The adminMeta actions that take a zip upload and return a zip of log files.
 * `deploy` validates, saves, runs the BML unit tests (BMLT) and deploys only if they pass (`cpq-toolkit push -d`).
 * `forceDeploy` skips the unit tests; the extension no longer uses it for Deploy.
 */
export type AdminMetaAction = "validate" | "forceSave" | "deploy" | "forceDeploy";

export function adminMetaActionUrl(baseUrl: string, action: AdminMetaAction): string {
  return `${baseUrl.replace(/\/+$/, "")}/rest/v19/adminMeta/actions/${action}`;
}

export function adminMetaValidateUrl(baseUrl: string): string {
  return adminMetaActionUrl(baseUrl, "validate");
}

export function basicAuthHeader(username: string, password: string): string {
  return `Basic ${Buffer.from(`${username}:${password}`, "utf8").toString("base64")}`;
}

export async function readBoundedBytes(response: Response, maxBytes = MAX_ZIP_RESPONSE_BYTES): Promise<Uint8Array> {
  const declared = Number(response.headers.get("content-length") ?? "");
  if (Number.isFinite(declared) && declared > maxBytes) {
    await response.body?.cancel().catch(() => undefined);
    throw new Error(`CPQ API response exceeds maximum allowed size (${maxBytes} bytes).`);
  }
  if (response.body === null) {
    const buf = new Uint8Array(await response.arrayBuffer());
    if (buf.byteLength > maxBytes) throw new Error(`CPQ API response exceeds maximum allowed size (${maxBytes} bytes).`);
    return buf;
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined);
        throw new Error(`CPQ API response exceeds maximum allowed size (${maxBytes} bytes).`);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

export async function downloadAdminMeta(
  env: { url: string; username: string },
  password: string,
  signal?: AbortSignal,
): Promise<Uint8Array> {
  const url = adminMetaUrl(env.url);
  const init = { method: "GET", headers: { Authorization: basicAuthHeader(env.username, password), Accept: "application/zip" }, signal };
  return cpqRequest(url, init, ZIP_TIMEOUT_MS, async (response) => {
    await failOnHttpError(response, url);
    return readBoundedBytes(response);
  });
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
  maxPages = MAX_PAGINATED_PAGES,
  maxItems = MAX_PAGINATED_ITEMS,
): Promise<T[]> {
  const all: T[] = [];
  let offset = 0;
  for (let pageCount = 0; pageCount < maxPages; pageCount++) {
    const page = await loadPage(offset, limit);
    const items = Array.isArray(page.items) ? page.items : [];
    if (all.length + items.length > maxItems) {
      throw new Error(`CPQ API pagination exceeded maximum item limit (${maxItems}).`);
    }
    all.push(...items);
    if (!page.hasMore || items.length === 0) return all;
    offset += items.length;
  }
  throw new Error(`CPQ API pagination exceeded maximum page limit (${maxPages}).`);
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
    return (await getJson(url, headers, signal)) as PaginatedResponse;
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
    return (await getJson(url, headers, signal)) as PaginatedResponse;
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
  return (await getJson(url, headers, signal)) as PaginatedResponse;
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
  const headers = { Authorization: basicAuthHeader(env.username, password), Accept: "application/json" };
  const count = parseDataTableRowCount(await getJson(url, headers, signal));
  if (count === null) throw new Error(`CPQ API response for ${url} did not include a numeric totalResults`);
  return count;
}

export function dataTableExportUrl(baseUrl: string): string {
  return `${baseUrl.replace(/\/+$/, "")}/rest/v19/datatables/actions/export`;
}

function taskStatusUrl(baseUrl: string, taskId: number): string {
  return `${baseUrl.replace(/\/+$/, "")}/rest/v19/tasks/${taskId}`;
}

function taskFilesUrl(baseUrl: string, taskId: number): string {
  return `${baseUrl.replace(/\/+$/, "")}/rest/v19/tasks/${taskId}/files`;
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) { reject(new Error("Export cancelled")); return; }
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => { clearTimeout(timer); reject(new Error("Export cancelled")); }, { once: true });
  });
}

/** Exports one CPQ data table via POST /rest/v19/datatables/actions/export, polls the task, downloads the ZIP, and extracts the CSV text. */
export async function exportDataTableCsv(
  env: { url: string; username: string },
  password: string,
  tableName: string,
  onProgress?: (msg: string) => void,
  signal?: AbortSignal,
): Promise<string> {
  const auth = basicAuthHeader(env.username, password);
  const jsonHeaders = { Authorization: auth, Accept: "application/json", "Content-Type": "application/json" };

  onProgress?.(`Starting export for ${tableName}...`);
  const startResp = await cpqRequest(
    dataTableExportUrl(env.url),
    { method: "POST", headers: jsonHeaders, body: JSON.stringify({ selections: [tableName] }), signal },
    JSON_TIMEOUT_MS,
    async (response) => {
      if (!response.ok) {
        const detail = new TextDecoder().decode(await readBoundedBytes(response, 64 * 1024).catch(() => new Uint8Array()));
        throw new Error(`CPQ export API returned HTTP ${response.status} ${response.statusText}${detail ? `: ${detail.slice(0, 300)}` : ""}`);
      }
      return JSON.parse(new TextDecoder().decode(await readBoundedBytes(response, MAX_JSON_RESPONSE_BYTES))) as { taskId?: number };
    },
  );
  if (typeof startResp.taskId !== "number") throw new Error("CPQ export API did not return a numeric taskId");
  const taskId = startResp.taskId;

  const deadline = Date.now() + ZIP_TIMEOUT_MS;
  let completed = false;
  while (Date.now() < deadline) {
    await sleep(1500, signal);
    const task = (await getJson(taskStatusUrl(env.url, taskId), { Authorization: auth, Accept: "application/json" }, signal)) as { status?: string; result?: string };
    const status = (task.status ?? "").toLowerCase();
    onProgress?.(`Export task #${taskId}: ${task.status ?? "Running"}...`);
    if (status === "completed") { completed = true; break; }
    if (status === "failed" || status === "aborted" || status === "cancelled" || status === "error") {
      throw new Error(`CPQ export task #${taskId} ${task.status}${task.result ? `: ${task.result}` : ""}`);
    }
  }
  if (!completed) throw new Error(`CPQ export task #${taskId} did not complete within ${Math.round(ZIP_TIMEOUT_MS / 1000)} seconds`);

  const filesResp = (await getJson(taskFilesUrl(env.url, taskId), { Authorization: auth, Accept: "application/json" }, signal)) as {
    items?: { name?: string; links?: { rel?: string; href?: string }[] }[];
  };
  const firstFile = filesResp.items?.[0];
  const fileHref = firstFile?.links?.find((l) => l.href)?.href
    ?? (firstFile?.name ? `${taskFilesUrl(env.url, taskId)}/${encodeURIComponent(firstFile.name)}` : undefined);
  if (!fileHref) throw new Error(`Export task #${taskId} completed without downloadable files`);
  // The password goes with this request, so a link the server sends for another host is refused.
  const downloadUrl = sameOriginUrl(env.url, fileHref);
  if (downloadUrl === null) throw new Error(`Export task #${taskId} gave a download link on a different host than ${env.url}; it was not followed`);

  onProgress?.(`Downloading exported archive for ${tableName}...`);
  const zipBytes = await cpqRequest(
    downloadUrl,
    { method: "GET", headers: { Authorization: auth, Accept: "application/zip, application/octet-stream" }, signal },
    ZIP_TIMEOUT_MS,
    async (response) => {
      if (!response.ok) throw new Error(`Downloading export file failed: HTTP ${response.status} ${response.statusText}`);
      return readBoundedBytes(response);
    },
  );

  const entries = extractZip(zipBytes);
  const csvEntry = entries.find((e) => e.path.toLowerCase().endsWith(".csv"));
  if (csvEntry === undefined) throw new Error(`Export archive for ${tableName} did not contain a .csv file`);
  return new TextDecoder("utf-8").decode(csvEntry.data);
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

  const init = { method: "POST", headers: { Authorization: basicAuthHeader(env.username, password), Accept: "application/zip" }, body: form, signal };
  return cpqRequest(url, init, ZIP_TIMEOUT_MS, async (response) => {
    if (!response.ok) {
      const detailBytes = await readBoundedBytes(response, 64 * 1024).catch(() => new Uint8Array());
      const detail = new TextDecoder().decode(detailBytes);
      throw new Error(`CPQ ${action} API returned HTTP ${response.status} ${response.statusText}${detail ? `: ${detail.slice(0, 300)}` : ""}`);
    }
    return readBoundedBytes(response);
  });
}

