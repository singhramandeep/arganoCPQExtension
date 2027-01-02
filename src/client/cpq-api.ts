// Explicit, opt-in CPQ REST client. This is the only module in `src/` allowed to make network calls.

import { requestProblem } from "../shared/activity.ts";
import { commerceProcessesFromMigrationResources, parseProcessDocuments } from "../shared/commerce-process-options.ts";
import type { CommerceProcessOption, ProcessDocuments } from "../shared/commerce-process-options.ts";
import { isAllowedIn, isWriteCall } from "../shared/cpq-calls.ts";
import type { CpqCall, CpqWriteCall } from "../shared/cpq-calls.ts";
import {
  companiesOf, companiesUrl, groupSegmentsUrl, groupsUrl, groupUsersUrl, hostCompanyUrl, linkGroups, readCompany, readGroup, readGroupRef, readLogin, readRows,
  readSegments, readUser, readUserDetails, readWholePermissions, USER_EXPANSIONS, userGroupsUrl, userKey, userPermissionsUrl, usersUrl, userUrl, withGroupMembers, withoutNames,
} from "../shared/cpq-users.ts";
import type { AccessPermission, AccessSegment, AddressedGroup, CpqCompany, CpqGroup, CpqUser, GroupMembers, GroupRef, ListedCompany, UserDetails, UserId } from "../shared/cpq-users.ts";
import { explanationOf, userToChangeUrl } from "../shared/cpq-user-writes.ts";
import type { UserWrite } from "../shared/cpq-user-writes.ts";
import { cpqRestBase, environmentPlatform, isSecureCpqUrl, REST_VERSIONS_TO_TRY, sameOriginUrl } from "../shared/environments.ts";
import type { RestSite } from "../shared/environments.ts";
import { notSentMessage } from "../shared/read-only.ts";
import { formatDurationMs } from "../shared/step-run.ts";
import { parseMigrationTask, parseTask, parseTaskFiles, parseTaskPage, TASK_CATEGORIES, taskIdOf } from "../shared/cpq-tasks.ts";
import type { CpqTask, CpqTaskFile } from "../shared/cpq-tasks.ts";
import { EVERY_SCRIPT } from "../shared/search-request.ts";
import { systemAttributesPage } from "../shared/system-attributes.ts";
import type { PermissionId } from "../shared/service-contract.ts";
import { extractZip } from "../shared/zip.ts";
import { accessRefusal, AccessRefusedError } from "./access-gate.ts";
import { neededInScope, noteRefused, noteRequest, noteRequestFailed } from "./action-scope.ts";

export type CpqRequestLogger = (line: string) => void;
let requestLogger: CpqRequestLogger | undefined;

/** Sets the optional logger for CPQ requests (method + URL on start, status + duration on finish). Never logs credentials, or the company, group and login in an address. */
export function setCpqRequestLogger(logger: CpqRequestLogger | undefined): void {
  requestLogger = logger;
}

export interface CpqEnvRef extends RestSite {
  username: string;
  oauthTokenUrl?: string;
  oauthClientId?: string;
  oauthScope?: string;
}

const TOKEN_SAFETY_MARGIN_MS = 60_000;
const oauthTokenCache = new Map<string, { token: string; expiresAt: number }>();

/** Clears the in-memory OAuth token cache (used on 401 refresh and in tests). */
export function clearOAuthTokenCache(): void {
  oauthTokenCache.clear();
}

export const MAX_PAGINATED_PAGES = 1_000;
export const MAX_PAGINATED_ITEMS = 500_000;
export const MAX_ZIP_RESPONSE_BYTES = 200 * 1024 * 1024;
/** JSON pages (attributes, menu items, data tables) are small; anything bigger is refused. */
export const MAX_JSON_RESPONSE_BYTES = 50 * 1024 * 1024;
/** Time allowed for one JSON page, including reading the body. */
export const JSON_TIMEOUT_MS = 60_000;
/** Time allowed for a zip download or an adminMeta action (validate, save, deploy), including reading the body. */
export const ZIP_TIMEOUT_MS = 10 * 60_000;

/** What a request does, and on which environment. */
export interface CallTarget {
  call: CpqCall;
  env: Pick<RestSite, "url" | "mode">;
}

/** The environment is read-only in this extension, so nothing was sent. */
export class ReadOnlyEnvironmentError extends Error {
  constructor(url: string) {
    super(notSentMessage(url));
    this.name = "ReadOnlyEnvironmentError";
  }
}

const WRITE_NEEDS: Readonly<Record<CpqWriteCall, PermissionId>> = {
  forceSave: "save",
  deploy: "deploy",
  forceDeploy: "deploy",
  startCommerceOperation: "commerceOperations",
  cancelTask: "cancelDeleteTasks",
  deleteTasks: "cancelDeleteTasks",
  patchUser: "manageCpqUsers",
  createUser: "manageCpqUsers",
  patchGroupUsers: "manageCpqUsers",
  putUserAccessPermissions: "manageCpqUsers",
};

/** The safety net behind the check of each command. Runs before a login token is asked for. */
function refuseWhatIsNotAllowed({ call, env }: CallTarget): void {
  if (!isAllowedIn(env, call)) {
    noteRefused("environmentReadOnly");
    throw new ReadOnlyEnvironmentError(env.url);
  }
  const needs = [...(isWriteCall(call) ? [WRITE_NEEDS[call]] : []), ...neededInScope()];
  const refusal = accessRefusal({ needs, does: isWriteCall(call) ? "write" : "read", url: env.url });
  if (refusal === null) return;
  noteRefused(refusal.reason);
  throw new AccessRefusedError(refusal);
}

function refuseInsecure(url: string): void {
  if (isSecureCpqUrl(url)) return;
  throw new Error(`Refusing to send CPQ credentials to ${withoutNames(url)}: the environment URL must use https://. Fix it in BML: Manage Customer Environments.`);
}

/**
 * Sends one CPQ request and reads its body, with a time limit (REVIEW.md B10).
 * Every request carries Basic auth, so anything but https (or http to localhost) is refused first (REVIEW.md B7).
 * The caller's signal (the Cancel button) still works; a timeout reports a clear message instead of an abort error.
 */
export async function cpqRequest<T>(target: CallTarget, url: string, init: RequestInit, timeoutMs: number, read: (response: Response) => Promise<T>): Promise<T> {
  noteRequest(target.env.url);
  refuseWhatIsNotAllowed(target);
  const shownUrl = withoutNames(url);
  refuseInsecure(url);
  const method = (init.method ?? "GET").toUpperCase();
  requestLogger?.(`${method} ${shownUrl}`);
  const started = Date.now();
  const timeout = AbortSignal.timeout(timeoutMs);
  const userSignal = init.signal ?? undefined;
  const signal = userSignal === undefined ? timeout : AbortSignal.any([userSignal, timeout]);
  try {
    const response = await fetch(url, { ...init, signal });
    requestLogger?.(`← ${response.status} in ${formatDurationMs(Date.now() - started)}`);
    return await read(response);
  } catch (error) {
    requestLogger?.(`← failed in ${formatDurationMs(Date.now() - started)}`);
    const isTooLate = timeout.aborted && userSignal?.aborted !== true;
    if (userSignal?.aborted !== true) noteRequestFailed(isTooLate ? "timeout" : requestProblem(error));
    if (isTooLate) {
      throw new Error(`CPQ server did not answer within ${Math.round(timeoutMs / 1000)} seconds: ${shownUrl}`);
    }
    throw error;
  }
}

/** An answer of CPQ that is not a success. */
export class CpqHttpError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(status === 404 ? `${message}. If this happens for every request, use Refresh list in Manage Customer Environments.` : message);
    this.name = "CpqHttpError";
    this.status = status;
  }
}

async function failOnHttpError(response: Response, url: string): Promise<void> {
  if (response.ok) return;
  await response.body?.cancel().catch(() => undefined);
  throw new CpqHttpError(`CPQ API returned HTTP ${response.status} ${response.statusText} for ${url}`, response.status);
}

/** Like `failOnHttpError`, with the start of the server's own explanation. */
async function failWithDetail(response: Response, what: string): Promise<void> {
  if (response.ok) return;
  const detail = new TextDecoder().decode(await readBoundedBytes(response, 64 * 1024).catch(() => new Uint8Array()));
  throw new CpqHttpError(`${what} returned HTTP ${response.status} ${response.statusText}${detail ? `: ${detail.slice(0, 300)}` : ""}`, response.status);
}

/** Parses a JSON body read under the size cap, so a huge or endless response cannot exhaust memory. */
export async function readBoundedJson(response: Response, maxBytes = MAX_JSON_RESPONSE_BYTES): Promise<unknown> {
  const bytes = await readBoundedBytes(response, maxBytes);
  return JSON.parse(new TextDecoder().decode(bytes));
}

async function getJson(target: CallTarget, url: string, headers: Record<string, string>, signal?: AbortSignal): Promise<unknown> {
  return cpqRequest(target, url, { method: "GET", headers, signal }, JSON_TIMEOUT_MS, async (response) => {
    await failOnHttpError(response, url);
    return readBoundedJson(response);
  });
}

interface AuthedRequest<T> {
  call: CpqCall;
  url: string;
  accept: string;
  /** Sent as JSON with POST, or with `method`; without it the request is a GET. */
  body?: unknown;
  method?: "POST" | "PATCH";
  timeoutMs: number;
  read: (response: Response) => Promise<T>;
  signal?: AbortSignal;
}

/** One request with environment auth. A GET refreshes a Fusion Bearer token once on HTTP 401; an action gets a new one at once, so that it is never sent twice. */
async function requestAuthed<T>(env: CpqEnvRef, secret: string, { call, url, accept, body, method = "POST", timeoutMs, read, signal }: AuthedRequest<T>): Promise<T> {
  refuseWhatIsNotAllowed({ call, env });
  const run = async (forceRefresh: boolean): Promise<T> => {
    const headers = { Authorization: await cpqAuthHeader(env, secret, signal, forceRefresh), Accept: accept, ...(body === undefined ? {} : { "Content-Type": "application/json" }) };
    const init = { method: body === undefined ? "GET" : method, headers, signal, ...(body === undefined ? {} : { body: JSON.stringify(body) }) };
    return cpqRequest({ call, env }, url, init, timeoutMs, async (response) => {
      if (response.status === 401 && !forceRefresh && environmentPlatform(env) === "fusion") {
        await response.body?.cancel().catch(() => undefined);
        return run(true);
      }
      return read(response);
    });
  };
  return run(body !== undefined);
}

/** GET JSON with environment auth. */
async function getJsonAuthed(call: CpqCall, env: CpqEnvRef, secret: string, url: string, signal?: AbortSignal): Promise<unknown> {
  const read = async (response: Response): Promise<unknown> => {
    await failOnHttpError(response, url);
    return readBoundedJson(response);
  };
  return requestAuthed(env, secret, { call, url, accept: "application/json", timeoutMs: JSON_TIMEOUT_MS, read, signal });
}

export function adminMetaUrl(site: RestSite): string {
  return `${cpqRestBase(site)}/adminMeta`;
}

/**
 * The adminMeta actions that take a zip upload and return a zip of log files.
 * `deploy` validates, saves, runs the BML unit tests (BMLT) and deploys only if they pass (`cpq-toolkit push -d`).
 * `forceDeploy` skips the unit tests; the extension no longer uses it for Deploy.
 */
export type AdminMetaAction = "validate" | "forceSave" | "deploy" | "forceDeploy";

export function adminMetaActionUrl(site: RestSite, action: AdminMetaAction): string {
  return `${cpqRestBase(site)}/adminMeta/actions/${action}`;
}

export function adminMetaValidateUrl(site: RestSite): string {
  return adminMetaActionUrl(site, "validate");
}

export function basicAuthHeader(username: string, password: string): string {
  return `Basic ${Buffer.from(`${username}:${password}`, "utf8").toString("base64")}`;
}

/** Exchanges Fusion OAuth 2.0 client credentials for a Bearer token (cached in memory until 60s before expiry). */
export async function fetchOAuthBearerToken(
  env: CpqEnvRef,
  clientSecret: string,
  signal?: AbortSignal,
  forceRefresh = false,
): Promise<string> {
  const tokenUrl = env.oauthTokenUrl?.trim() ?? "";
  const clientId = env.oauthClientId?.trim() ?? "";
  const scope = env.oauthScope?.trim() ?? "";
  if (tokenUrl === "" || clientId === "" || scope === "") {
    throw new Error("Fusion CPQ environment is missing OAuth Token URL, Client ID, or Scope. Fix it in BML: Manage Customer Environments.");
  }
  const cacheKey = `${tokenUrl}|${clientId}|${scope}`;
  if (!forceRefresh) {
    const cached = oauthTokenCache.get(cacheKey);
    if (cached !== undefined && cached.expiresAt > Date.now() + TOKEN_SAFETY_MARGIN_MS) return cached.token;
  }
  const body = new URLSearchParams({ grant_type: "client_credentials", scope }).toString();
  const init: RequestInit = {
    method: "POST",
    headers: { Authorization: basicAuthHeader(clientId, clientSecret), "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body,
    signal,
  };
  const payload = await cpqRequest({ call: "fetchOAuthBearerToken", env }, tokenUrl, init, JSON_TIMEOUT_MS, async (response) => {
    await failOnHttpError(response, tokenUrl);
    return readBoundedJson(response);
  });
  const parsed = payload as { access_token?: unknown; expires_in?: unknown };
  if (typeof parsed?.access_token !== "string" || parsed.access_token === "") {
    throw new Error(`OAuth token endpoint ${tokenUrl} did not return an access_token.`);
  }
  const expiresInSec = typeof parsed.expires_in === "number" && Number.isFinite(parsed.expires_in) ? parsed.expires_in : 3600;
  oauthTokenCache.set(cacheKey, { token: parsed.access_token, expiresAt: Date.now() + expiresInSec * 1000 });
  return parsed.access_token;
}

/** Builds the Authorization header for an environment: Basic for Standalone CPQ, Bearer for Fusion CPQ. */
export async function cpqAuthHeader(env: CpqEnvRef, secret: string, signal?: AbortSignal, forceRefresh = false): Promise<string> {
  if (environmentPlatform(env) === "fusion") {
    return `Bearer ${await fetchOAuthBearerToken(env, secret, signal, forceRefresh)}`;
  }
  return basicAuthHeader(env.username, secret);
}

/** `source` names who answered, for the message when the answer is too large. */
export async function readBoundedBytes(response: Response, maxBytes = MAX_ZIP_RESPONSE_BYTES, source = "CPQ API"): Promise<Uint8Array> {
  const declared = Number(response.headers.get("content-length") ?? "");
  if (Number.isFinite(declared) && declared > maxBytes) {
    await response.body?.cancel().catch(() => undefined);
    throw new Error(`${source} response exceeds maximum allowed size (${maxBytes} bytes).`);
  }
  if (response.body === null) {
    const buf = new Uint8Array(await response.arrayBuffer());
    if (buf.byteLength > maxBytes) throw new Error(`${source} response exceeds maximum allowed size (${maxBytes} bytes).`);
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
        throw new Error(`${source} response exceeds maximum allowed size (${maxBytes} bytes).`);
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
  env: CpqEnvRef,
  password: string,
  signal?: AbortSignal,
): Promise<Uint8Array> {
  const url = adminMetaUrl(env);
  const run = async (forceRefresh: boolean): Promise<Uint8Array> => {
    const auth = await cpqAuthHeader(env, password, signal, forceRefresh);
    const init = { method: "GET", headers: { Authorization: auth, Accept: "application/zip" }, signal };
    return cpqRequest({ call: "downloadAdminMeta", env }, url, init, ZIP_TIMEOUT_MS, async (response) => {
      if (response.status === 401 && !forceRefresh && environmentPlatform(env) === "fusion") {
        await response.body?.cancel().catch(() => undefined);
        return run(true);
      }
      await failOnHttpError(response, url);
      return readBoundedBytes(response);
    });
  };
  return run(false);
}

export interface PaginatedResponse<T = unknown> {
  items?: T[];
  hasMore?: boolean;
  count?: number;
  limit?: number;
  offset?: number;
}

export interface ScriptSearch {
  text: string;
  ignoreCase?: boolean;
  newestFirst?: boolean;
}

/** BML Global Search. The option and the sort order are written as in Oracle's example. */
export function scriptSearchUrl(site: RestSite, { text, ignoreCase = false, newestFirst = false }: ScriptSearch, offset: number, limit: number): string {
  const quoted = text.replace(/[\\']/g, "\\$&");
  const query = encodeURIComponent(`{'scriptText':{$contains:'${quoted}'${ignoreCase ? ', $options:"I"' : ""}}}`);
  return `${cpqRestBase(site)}/bml/scripts?q=${query}&orderby=dateAdded${newestFirst ? ":DESC" : ""},dateModified&offset=${offset}&limit=${limit}`;
}

/** One Util library as CPQ has it now, also when it is saved and not deployed. The answer is not a Meta file. */
export const fetchUtilLibrary = (env: CpqEnvRef, password: string, variableName: string, signal?: AbortSignal): Promise<unknown> =>
  getJsonAuthed("fetchUtilLibrary", env, password, `${cpqRestBase(env)}/bml/library/functions/${encodeURIComponent(variableName)}`, signal);

/** Whole scripts are large, so a page is smaller than for other lists. */
const SCRIPTS_PER_PAGE = 200;

/** A search for a space finds every normal script: the API needs a text to search for. */
export const fetchAllScripts = (env: CpqEnvRef, password: string, signal?: AbortSignal, onProgress?: (count: number) => void): Promise<unknown[]> =>
  searchScripts(env, password, { text: EVERY_SCRIPT }, signal, onProgress);

export async function searchScripts(env: CpqEnvRef, password: string, search: ScriptSearch, signal?: AbortSignal, onProgress?: (count: number) => void): Promise<unknown[]> {
  return fetchAllPages(async (offset, limit) => {
    const page = (await getJsonAuthed("searchScripts", env, password, scriptSearchUrl(env, search, offset, limit), signal)) as PaginatedResponse;
    // Without this check a broken page would look like the end of the list.
    if (!Array.isArray(page.items) || (page.hasMore === true && page.items.length === 0)) throw new Error("CPQ sent an incomplete page of scripts.");
    onProgress?.(offset + page.items.length);
    return page;
  }, SCRIPTS_PER_PAGE);
}

export function commerceAttributesUrl(
  site: RestSite,
  processVarName: string,
  docVarName: string,
  offset: number,
  limit: number,
): string {
  const proc = encodeURIComponent(processVarName);
  const doc = encodeURIComponent(docVarName);
  return `${cpqRestBase(site)}/commerceProcesses/${proc}/documents/${doc}/attributes?offset=${offset}&limit=${limit}`;
}

export function commerceAttributeMenuItemsUrl(
  site: RestSite,
  processVarName: string,
  docVarName: string,
  attributeVarName: string,
  offset: number,
  limit: number,
): string {
  const proc = encodeURIComponent(processVarName);
  const doc = encodeURIComponent(docVarName);
  const attr = encodeURIComponent(attributeVarName);
  return `${cpqRestBase(site)}/commerceProcesses/${proc}/documents/${doc}/attributes/${attr}/menuItems?offset=${offset}&limit=${limit}`;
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
  env: CpqEnvRef,
  password: string,
  processVarName: string,
  docVarName: string,
  signal?: AbortSignal,
): Promise<unknown[]> {
  return fetchAllPages(async (offset, limit) => {
    const url = commerceAttributesUrl(env, processVarName, docVarName, offset, limit);
    return (await getJsonAuthed("fetchCommerceAttributes", env, password, url, signal)) as PaginatedResponse;
  });
}

export function migrationResourcesUrl(site: RestSite): string {
  return `${cpqRestBase(site)}/migrationResources`;
}

/** The commerce processes of a site and the REST version that returned them. */
export interface SiteProcesses {
  restVersion: number;
  processes: CommerceProcessOption[];
}

/** Answers that say something about the login or the site, not about the version. After one of these no other version is tried. */
const STOP_STATUSES: ReadonlySet<number> = new Set([401, 403, 407, 429, 502, 503, 504]);

/** Reads the COMMERCE category of every migration resource; Oracle documents no filter and no paging. Null when this version does not work on the site; throws when trying another version makes no sense. */
async function processesOfVersion(env: CpqEnvRef, password: string, signal?: AbortSignal): Promise<CommerceProcessOption[] | null> {
  try {
    return commerceProcessesFromMigrationResources(await getJsonAuthed("fetchCommerceProcesses", env, password, migrationResourcesUrl(env), signal));
  } catch (error) {
    if (error instanceof SyntaxError) return null; // A web page instead of JSON.
    if (!(error instanceof CpqHttpError) || STOP_STATUSES.has(error.status)) throw error;
    return null;
  }
}

/**
 * Loads the site's commerce processes, and finds the REST version that works on the way: a version counts only when it
 * returns a readable list. It stops at the first refused login, so that repeated tries cannot lock the account.
 */
export async function fetchCommerceProcesses(env: CpqEnvRef, password: string, signal?: AbortSignal): Promise<SiteProcesses> {
  for (const restVersion of REST_VERSIONS_TO_TRY) {
    try {
      const processes = await processesOfVersion({ ...env, restVersion }, password, signal);
      if (processes !== null) return { restVersion, processes };
    } catch (error) {
      if (!(error instanceof CpqHttpError) || error.status !== 401) throw error;
      const login = environmentPlatform(env) === "fusion" ? "OAuth client ID, client secret and scope" : "user name and password";
      throw new Error(`The login failed (HTTP 401). Check the ${login}.`);
    }
  }
  const versions = `v${Math.min(...REST_VERSIONS_TO_TRY)} to v${Math.max(...REST_VERSIONS_TO_TRY)}`;
  throw new Error(`No REST version from ${versions} works on ${env.url}. Check the platform and the URL of this environment.`);
}

export function commerceDocumentsUrl(site: RestSite, processVarName: string): string {
  return `${cpqRestBase(site)}/commerceProcesses/${encodeURIComponent(processVarName)}/documents`;
}

export async function fetchProcessDocuments(env: CpqEnvRef, password: string, processVarName: string, signal?: AbortSignal): Promise<ProcessDocuments> {
  return parseProcessDocuments(await getJsonAuthed("fetchProcessDocuments", env, password, commerceDocumentsUrl(env, processVarName), signal));
}

export function systemAttributesUrl(site: RestSite): string {
  return `${cpqRestBase(site)}/commerceProcessSetups/systemAttributes`;
}

/** The site's system attributes. Oracle documents no paging, so `offset` is sent only when the server says there is more. */
export async function fetchSystemAttributes(env: CpqEnvRef, password: string, signal?: AbortSignal): Promise<unknown[]> {
  const url = systemAttributesUrl(env);
  return fetchAllPages(async (offset) => {
    const page = systemAttributesPage(await getJsonAuthed("fetchSystemAttributes", env, password, offset === 0 ? url : `${url}?offset=${offset}`, signal));
    if (page === null) throw new Error(`Unexpected response from ${url}: expected a list of system attributes.`);
    return page;
  });
}

export async function fetchCommerceAttributeMenuItems(
  env: CpqEnvRef,
  password: string,
  processVarName: string,
  docVarName: string,
  attributeVarName: string,
  signal?: AbortSignal,
): Promise<unknown[]> {
  return fetchAllPages(async (offset, limit) => {
    const url = commerceAttributeMenuItemsUrl(env, processVarName, docVarName, attributeVarName, offset, limit);
    return (await getJsonAuthed("fetchCommerceAttributeMenuItems", env, password, url, signal)) as PaginatedResponse;
  });
}

export function dataTablesUrl(site: RestSite, offset: number, limit: number): string {
  return `${cpqRestBase(site)}/datatables?offset=${offset}&limit=${limit}`;
}

export function dataTableFieldsUrl(site: RestSite, tableName: string, offset: number, limit: number): string {
  return `${cpqRestBase(site)}/datatables/${encodeURIComponent(tableName)}/fields?offset=${offset}&limit=${limit}`;
}

export async function fetchDataTables(
  env: CpqEnvRef,
  password: string,
  signal?: AbortSignal,
): Promise<unknown[]> {
  return fetchAllPages(async (offset, limit) => (await getJsonAuthed("fetchDataTables", env, password, dataTablesUrl(env, offset, limit), signal)) as PaginatedResponse);
}

export async function fetchDataTableFields(
  env: CpqEnvRef,
  password: string,
  tableName: string,
  signal?: AbortSignal,
): Promise<unknown[]> {
  return fetchAllPages(async (offset, limit) => (await getJsonAuthed("fetchDataTableFields", env, password, dataTableFieldsUrl(env, tableName, offset, limit), signal)) as PaginatedResponse);
}

/** Row-count probe: one row from adminCustom{TableName} with totalResults. */
export function dataTableRowCountUrl(site: RestSite, tableName: string): string {
  return `${cpqRestBase(site)}/adminCustom${encodeURIComponent(tableName)}?limit=1&totalResults=true`;
}

export function parseDataTableRowCount(raw: unknown): number | null {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const total = (raw as { totalResults?: unknown }).totalResults;
  return typeof total === "number" && Number.isFinite(total) ? total : null;
}

export async function fetchDataTableRowCount(
  env: CpqEnvRef,
  password: string,
  tableName: string,
  signal?: AbortSignal,
): Promise<number> {
  const url = dataTableRowCountUrl(env, tableName);
  const count = parseDataTableRowCount(await getJsonAuthed("fetchDataTableRowCount", env, password, url, signal));
  if (count === null) throw new Error(`CPQ API response for ${url} did not include a numeric totalResults`);
  return count;
}

export function dataTableExportUrl(site: RestSite): string {
  return `${cpqRestBase(site)}/datatables/actions/export`;
}

function taskStatusUrl(site: RestSite, taskId: number): string {
  return `${cpqRestBase(site)}/tasks/${taskId}`;
}

function taskFilesUrl(site: RestSite, taskId: number): string {
  return `${cpqRestBase(site)}/tasks/${taskId}/files`;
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
  env: CpqEnvRef,
  password: string,
  tableName: string,
  onProgress?: (msg: string) => void,
  signal?: AbortSignal,
): Promise<string> {
  const target: CallTarget = { call: "exportDataTableCsv", env };
  const auth = await cpqAuthHeader(env, password, signal);
  const jsonHeaders = { Authorization: auth, Accept: "application/json", "Content-Type": "application/json" };

  onProgress?.(`Starting export for ${tableName}...`);
  const startResp = await cpqRequest(
    target,
    dataTableExportUrl(env),
    { method: "POST", headers: jsonHeaders, body: JSON.stringify({ selections: [tableName] }), signal },
    JSON_TIMEOUT_MS,
    async (response) => {
      await failWithDetail(response, "CPQ export API");
      return JSON.parse(new TextDecoder().decode(await readBoundedBytes(response, MAX_JSON_RESPONSE_BYTES))) as { taskId?: number };
    },
  );
  if (typeof startResp.taskId !== "number") throw new Error("CPQ export API did not return a numeric taskId");
  const taskId = startResp.taskId;

  const deadline = Date.now() + ZIP_TIMEOUT_MS;
  let completed = false;
  while (Date.now() < deadline) {
    await sleep(1500, signal);
    const task = (await getJson(target, taskStatusUrl(env, taskId), { Authorization: auth, Accept: "application/json" }, signal)) as { status?: string; result?: string };
    const status = (task.status ?? "").toLowerCase();
    onProgress?.(`Export task #${taskId}: ${task.status ?? "Running"}...`);
    if (status === "completed") { completed = true; break; }
    if (status === "failed" || status === "aborted" || status === "cancelled" || status === "error") {
      throw new Error(`CPQ export task #${taskId} ${task.status}${task.result ? `: ${task.result}` : ""}`);
    }
  }
  if (!completed) throw new Error(`CPQ export task #${taskId} did not complete within ${Math.round(ZIP_TIMEOUT_MS / 1000)} seconds`);

  const filesResp = (await getJson(target, taskFilesUrl(env, taskId), { Authorization: auth, Accept: "application/json" }, signal)) as {
    items?: { name?: string; links?: { rel?: string; href?: string }[] }[];
  };
  const firstFile = filesResp.items?.[0];
  const fileHref = firstFile?.links?.find((l) => l.href)?.href
    ?? (firstFile?.name ? `${taskFilesUrl(env, taskId)}/${encodeURIComponent(firstFile.name)}` : undefined);
  if (!fileHref) throw new Error(`Export task #${taskId} completed without downloadable files`);
  // The password goes with this request, so a link the server sends for another host is refused.
  const downloadUrl = sameOriginUrl(env.url, fileHref);
  if (downloadUrl === null) throw new Error(`Export task #${taskId} gave a download link on a different host than ${env.url}; it was not followed`);

  onProgress?.(`Downloading exported archive for ${tableName}...`);
  const zipBytes = await cpqRequest(
    target,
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
  env: CpqEnvRef,
  password: string,
  zipBytes: Uint8Array,
  signal?: AbortSignal,
): Promise<Uint8Array> {
  refuseWhatIsNotAllowed({ call: action, env });
  const url = adminMetaActionUrl(env, action);
  const run = async (forceRefresh: boolean): Promise<Uint8Array> => {
    const form = new FormData();
    const copy = new Uint8Array(zipBytes.byteLength);
    copy.set(zipBytes);
    form.append("file", new Blob([copy], { type: "application/zip" }), `${action}.zip`);

    const auth = await cpqAuthHeader(env, password, signal, forceRefresh);
    const init = { method: "POST", headers: { Authorization: auth, Accept: "application/zip" }, body: form, signal };
    return cpqRequest({ call: action, env }, url, init, ZIP_TIMEOUT_MS, async (response) => {
      if (response.status === 401 && !forceRefresh && environmentPlatform(env) === "fusion") {
        await response.body?.cancel().catch(() => undefined);
        return run(true);
      }
      await failWithDetail(response, `CPQ ${action} API`);
      return readBoundedBytes(response);
    });
  };
  return run(false);
}

/** Oracle requires the filter on categories, and documents no other one. */
export function tasksUrl(site: RestSite, categories: readonly number[] = TASK_CATEGORIES): string {
  return `${cpqRestBase(site)}/tasks?q=${encodeURIComponent(`{category:{$in:[${categories.join(",")}]}}`)}`;
}

export function migrationTasksUrl(site: RestSite, offset: number, limit: number): string {
  return `${cpqRestBase(site)}/migrationTasks?expand=categories&offset=${offset}&limit=${limit}`;
}

export function taskFileUrl(site: RestSite, taskId: number, fileName: string): string {
  return `${taskFilesUrl(site, taskId)}/${encodeURIComponent(fileName)}`;
}

export function commerceOperationUrl(site: RestSite, processVarName: string): string {
  return `${cpqRestBase(site)}/commerceProcessSetups/${encodeURIComponent(processVarName)}/deploymentCenter/actions`;
}

function taskPage(raw: unknown, url: string, parse: (item: unknown) => CpqTask | null): PaginatedResponse<CpqTask> {
  const items = parseTaskPage(raw, parse);
  if (items === null) throw new Error(`Unexpected response from ${url}: expected a list of tasks.`);
  return { items, hasMore: (raw as PaginatedResponse).hasMore === true };
}

/** The tasks this user can see. Oracle documents no paging, so `offset` is sent only when the server says there is more. */
export async function fetchTasks(env: CpqEnvRef, password: string, signal?: AbortSignal, categories?: readonly number[]): Promise<CpqTask[]> {
  const url = tasksUrl(env, categories);
  return fetchAllPages(async (offset) => taskPage(await getJsonAuthed("fetchTasks", env, password, offset === 0 ? url : `${url}&offset=${offset}`, signal), url, parseTask));
}

export async function fetchMigrationTasks(env: CpqEnvRef, password: string, signal?: AbortSignal): Promise<CpqTask[]> {
  return fetchAllPages(async (offset, limit) => {
    const url = migrationTasksUrl(env, offset, limit);
    return taskPage(await getJsonAuthed("fetchMigrationTasks", env, password, url, signal), url, parseMigrationTask);
  }, 200);
}

export async function fetchTask(env: CpqEnvRef, password: string, taskId: number, signal?: AbortSignal): Promise<CpqTask> {
  const url = taskStatusUrl(env, taskId);
  const task = parseTask(await getJsonAuthed("fetchTask", env, password, url, signal));
  if (task === null) throw new Error(`Unexpected response from ${url}: expected a task.`);
  return task;
}

export async function downloadTaskFile(env: CpqEnvRef, password: string, taskId: number, fileName: string, signal?: AbortSignal): Promise<{ contentType: string; data: Uint8Array }> {
  const url = taskFileUrl(env, taskId, fileName);
  const read = async (response: Response): Promise<{ contentType: string; data: Uint8Array }> => {
    await failOnHttpError(response, url);
    return { contentType: response.headers.get("content-type") ?? "", data: await readBoundedBytes(response) };
  };
  return requestAuthed(env, password, { call: "downloadTaskFile", url, accept: "text/plain, application/zip, application/octet-stream", timeoutMs: ZIP_TIMEOUT_MS, read, signal });
}

export async function fetchMigrationTask(env: CpqEnvRef, password: string, taskId: number, signal?: AbortSignal): Promise<CpqTask> {
  const url = `${cpqRestBase(env)}/migrationTasks/${taskId}?expand=categories`;
  const task = parseMigrationTask(await getJsonAuthed("fetchMigrationTask", env, password, url, signal));
  if (task === null) throw new Error(`Unexpected response from ${url}: expected a migration task.`);
  return task;
}

/** The files that a task has now. */
export async function fetchTaskFiles(env: CpqEnvRef, password: string, taskId: number, signal?: AbortSignal): Promise<CpqTaskFile[]> {
  const url = taskFilesUrl(env, taskId);
  const files = parseTaskFiles(await getJsonAuthed("fetchTaskFiles", env, password, url, signal));
  if (files === null) throw new Error(`Unexpected response from ${url}: expected a list of files.`);
  return files;
}

/** Asks CPQ to stop a task. CPQ can take a while, and refuses it for a task that has ended (409). */
export async function cancelTask(env: CpqEnvRef, password: string, taskId: number): Promise<void> {
  const read = (response: Response): Promise<void> => failWithDetail(response, "CPQ Cancel Task API");
  await requestAuthed(env, password, { call: "cancelTask", url: taskStatusUrl(env, taskId), accept: "application/json", method: "PATCH", body: { status: "Cancellation Requested" }, timeoutMs: JSON_TIMEOUT_MS, read });
}

export async function deleteTasks(env: CpqEnvRef, password: string, taskIds: readonly number[]): Promise<void> {
  const read = (response: Response): Promise<void> => failWithDetail(response, "CPQ Delete Tasks API");
  await requestAuthed(env, password, { call: "deleteTasks", url: `${cpqRestBase(env)}/tasks/actions/deleteTasks`, accept: "application/json", body: { selections: taskIds }, timeoutMs: JSON_TIMEOUT_MS, read });
}

/** Starts an action of CPQ's Deployment Center now, without an email. Returns the number of its task, or null when CPQ gives none. */
export async function startCommerceOperation(env: CpqEnvRef, password: string, processVarName: string, category: string): Promise<number | null> {
  const read = async (response: Response): Promise<number | null> => {
    await failWithDetail(response, "CPQ Deployment Center API");
    return taskIdOf(new TextDecoder().decode(await readBoundedBytes(response, 64 * 1024)));
  };
  return requestAuthed(env, password, { call: "startCommerceOperation", url: commerceOperationUrl(env, processVarName), accept: "application/json", body: { category, sendEmail: false }, timeoutMs: JSON_TIMEOUT_MS, read });
}

const PRODUCT_COLLECTIONS = ["productFamilies", "productLines", "models"] as const;

/** `path` has the variable names of family, line and model; `/productFamilies/f/productLines/l` for two of them. */
function productUrl(site: RestSite, path: readonly string[]): string {
  return cpqRestBase(site) + path.map((name, i) => `/${PRODUCT_COLLECTIONS[i]}/${encodeURIComponent(name)}`).join("");
}

/** What is one level below `path`: the families, the lines of a family or the models of a line. */
export function productsUrl(site: RestSite, path: readonly string[]): string {
  return `${productUrl(site, path)}/${PRODUCT_COLLECTIONS[path.length]}`;
}

/** Oracle documents no paging for these lists, so an offset is sent only after an answer that says there is more. */
async function fetchConfigList(call: CpqCall, env: CpqEnvRef, password: string, url: string, signal?: AbortSignal): Promise<{ items: unknown[]; first: unknown }> {
  let first: unknown;
  const items = await fetchAllPages(async (offset) => {
    const page = await getJsonAuthed(call, env, password, offset === 0 ? url : `${url}${url.includes("?") ? "&" : "?"}offset=${offset}`, signal);
    first ??= page;
    if (!Array.isArray((page as PaginatedResponse | null)?.items)) throw new Error("CPQ sent an answer without a list.");
    return page as PaginatedResponse;
  });
  return { items, first };
}

/** `first` is the whole first answer, because its links can point to the attributes of All Products. */
export async function fetchProducts(env: CpqEnvRef, password: string, path: readonly string[], signal?: AbortSignal): Promise<{ items: unknown[]; first: unknown }> {
  return fetchConfigList("fetchProducts", env, password, productsUrl(env, path), signal);
}

export async function fetchConfigAttributes(env: CpqEnvRef, password: string, path: readonly string[], withParents: boolean, signal?: AbortSignal): Promise<unknown[]> {
  return (await fetchConfigList("fetchConfigAttributes", env, password, `${productUrl(env, path)}/attributes${withParents ? "?showParentAttrs=true" : ""}`, signal)).items;
}

/** Follows a link that CPQ sent, only on the same site. */
export async function fetchLinkedConfigAttributes(env: CpqEnvRef, password: string, href: string, signal?: AbortSignal): Promise<unknown[]> {
  const url = sameOriginUrl(env.url, href);
  if (url === null) throw new Error("CPQ sent a link to another site.");
  return (await fetchConfigList("fetchLinkedConfigAttributes", env, password, url, signal)).items;
}

export async function fetchArraySets(env: CpqEnvRef, password: string, path: readonly string[], signal?: AbortSignal): Promise<unknown[]> {
  return (await fetchConfigList("fetchArraySets", env, password, `${productUrl(env, path)}/arraySets`, signal)).items;
}

export async function fetchArraySetAttributes(env: CpqEnvRef, password: string, path: readonly string[], arraySet: string, signal?: AbortSignal): Promise<unknown[]> {
  return (await fetchConfigList("fetchArraySetAttributes", env, password, `${productUrl(env, path)}/arraySets/${encodeURIComponent(arraySet)}/attributes`, signal)).items;
}

/** The options of one menu attribute, read only when the user asks. */
export async function fetchConfigMenuItems(env: CpqEnvRef, password: string, path: readonly string[], attribute: { variableName: string; arraySet: string | null }, signal?: AbortSignal): Promise<unknown[]> {
  const inSet = attribute.arraySet === null ? "" : `/arraySets/${encodeURIComponent(attribute.arraySet)}`;
  return (await fetchConfigList("fetchConfigMenuItems", env, password, `${productUrl(env, path)}${inSet}/attributes/${encodeURIComponent(attribute.variableName)}/menuItems`, signal)).items;
}

/** Like `getJsonAuthed`, for answers about people: no error has the address, CPQ's own words or a piece of the answer. */
async function getPeopleJson(call: CpqCall, env: CpqEnvRef, password: string, url: string, signal?: AbortSignal): Promise<unknown> {
  const read = async (response: Response): Promise<unknown> => {
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      throw new CpqHttpError(`CPQ API returned HTTP ${response.status} for ${withoutNames(url)}`, response.status);
    }
    const bytes = await readBoundedBytes(response, MAX_JSON_RESPONSE_BYTES);
    try {
      return JSON.parse(new TextDecoder().decode(bytes));
    } catch {
      // The error of JSON.parse quotes the text, so it is not passed on.
      throw new Error(`CPQ sent an answer that is not JSON for ${withoutNames(url)}`);
    }
  };
  return requestAuthed(env, password, { call, url, accept: "application/json", timeoutMs: JSON_TIMEOUT_MS, read, signal });
}

interface PeopleList<T> {
  call: CpqCall;
  /** For the message, such as "users". */
  what: string;
  url: (offset: number, limit: number) => string;
  read: (raw: unknown) => T | null;
}

/** A whole list. A page that is not complete fails, because a missing user would look like a removed one. */
async function fetchPeopleList<T>(env: CpqEnvRef, password: string, { call, what, url, read }: PeopleList<T>, signal?: AbortSignal): Promise<T[]> {
  return fetchAllPages(async (offset, limit) => {
    const page = (await getPeopleJson(call, env, password, url(offset, limit), signal)) as PaginatedResponse | null;
    const items = readRows(page?.items, read);
    const hasMore = page?.hasMore === true;
    if (items === null || (hasMore && items.length === 0)) throw new Error(`CPQ sent an incomplete list of ${what}.`);
    return { items, hasMore };
  });
}

/** Answers that only say that this login or version gets no details of the host company. */
const NO_HOST_STATUSES: ReadonlySet<number> = new Set([400, 403, 404]);

export async function fetchHostCompany(env: CpqEnvRef, password: string, signal?: AbortSignal): Promise<ListedCompany | null> {
  try {
    return readCompany(await getPeopleJson("fetchCompanies", env, password, hostCompanyUrl(env), signal));
  } catch (error) {
    // The request log has the status. Without this answer the list only cannot say which company is the own site.
    if (error instanceof CpqHttpError && NO_HOST_STATUSES.has(error.status)) return null;
    throw error;
  }
}

/** The own site and its partner organizations. `hostLogin` is the real login of the own site, for `fetchGroups`; null when it is not known. */
export async function fetchCompanies(env: CpqEnvRef, password: string, signal?: AbortSignal): Promise<{ companies: CpqCompany[]; hostLogin: string | null }> {
  const listed = await fetchPeopleList(env, password, { call: "fetchCompanies", what: "companies", url: (offset, limit) => companiesUrl(env, offset, limit), read: readCompany }, signal);
  const host = await fetchHostCompany(env, password, signal);
  return { companies: companiesOf(listed, host), hostLogin: host?.login ?? null };
}

/** The users of one company, with groups and access permissions where CPQ sends them. */
export async function fetchUsers(env: CpqEnvRef, password: string, company: string, signal?: AbortSignal): Promise<CpqUser[]> {
  const load = async (expand: readonly string[]): Promise<CpqUser[]> => {
    const users = await fetchPeopleList(env, password, { call: "fetchUsers", what: "users", url: (offset, limit) => usersUrl(env, company, expand, offset, limit), read: (raw) => readUser(raw, company) }, signal);
    // A user who was added meanwhile moves the pages, so that one can come twice.
    return [...new Map(users.map((user) => [userKey(user), user])).values()];
  };
  for (const expand of USER_EXPANSIONS.slice(0, -1)) {
    try {
      return await load(expand);
    } catch (error) {
      // 400: CPQ does not expand this on this site. The request log has the status.
      if (!(error instanceof CpqHttpError) || error.status !== 400) throw error;
    }
  }
  return load(USER_EXPANSIONS.at(-1) ?? []);
}

/** Everything CPQ sends about one user, for showing it once. `readUser` takes the stored properties from it. */
export async function fetchUserDetails(env: CpqEnvRef, password: string, user: UserId, signal?: AbortSignal): Promise<UserDetails> {
  const details = readUserDetails(await getPeopleJson("fetchUserDetails", env, password, userUrl(env, user), signal));
  if (details === null) throw new Error("CPQ sent an answer that is not a user.");
  return details;
}

/** The groups of every company. `hostLogin` comes from `fetchCompanies`. */
export const fetchGroups = (env: CpqEnvRef, password: string, hostLogin: string | null, signal?: AbortSignal): Promise<CpqGroup[]> =>
  fetchPeopleList(env, password, { call: "fetchGroups", what: "groups", url: (offset, limit) => groupsUrl(env, offset, limit), read: (raw) => readGroup(raw, hostLogin) }, signal);

export async function fetchGroupSegments(env: CpqEnvRef, password: string, group: AddressedGroup, signal?: AbortSignal): Promise<AccessSegment[]> {
  const answer = (await getPeopleJson("fetchGroupSegments", env, password, groupSegmentsUrl(env, group), signal)) as PaginatedResponse | null;
  const segments = answer?.hasMore === true ? null : readSegments(answer?.items);
  if (segments === null) throw new Error("CPQ sent an incomplete list of access segments.");
  return segments;
}

/** The logins in a group. CPQ does not say of which company each one is. */
export const fetchGroupUsers = (env: CpqEnvRef, password: string, group: AddressedGroup, signal?: AbortSignal): Promise<string[]> =>
  fetchPeopleList(env, password, { call: "fetchGroupUsers", what: "users of a group", url: (offset, limit) => groupUsersUrl(env, group, offset, limit), read: readLogin }, signal);

/** The groups of one user, without their company; `linkGroups` fills that in. */
export const fetchUserGroups = (env: CpqEnvRef, password: string, user: UserId, signal?: AbortSignal): Promise<GroupRef[]> =>
  fetchPeopleList(env, password, { call: "fetchUserGroups", what: "groups of a user", url: (offset, limit) => userGroupsUrl(env, user, offset, limit), read: readGroupRef }, signal);

export interface FetchedPeople {
  users: readonly CpqUser[];
  /** All groups of the site. */
  groups: readonly CpqGroup[];
  /** The users of every company of the site were fetched, so that a login in a group is certainly one of `users`. */
  everyCompany: boolean;
}

/** The users of every group, or none when a group has no company and so no address. */
async function fetchMembers(env: CpqEnvRef, password: string, groups: readonly CpqGroup[], signal?: AbortSignal): Promise<GroupMembers[] | null> {
  const isAddressed = (group: CpqGroup): group is CpqGroup & AddressedGroup => group.company !== null;
  if (!groups.every(isAddressed)) return null;
  const members: GroupMembers[] = [];
  for (const group of groups) members.push({ group, logins: await fetchGroupUsers(env, password, group, signal) });
  return members;
}

/** Call this after `fetchUsers`, always: it asks nothing when CPQ sent all memberships. Else one call per group, and one per user who is then still not certain. */
export async function fetchMissingMemberships(env: CpqEnvRef, password: string, { users, groups, everyCompany }: FetchedPeople, signal?: AbortSignal): Promise<CpqUser[]> {
  if (users.every((user) => user.groups !== null)) return linkGroups(users, groups);
  const members = await fetchMembers(env, password, groups, signal);
  const filled: CpqUser[] = [];
  for (const user of members === null ? users : withGroupMembers(users, members, { everyCompany })) {
    filled.push(user.groups === null ? { ...user, groups: await fetchUserGroups(env, password, user, signal) } : user);
  }
  return linkGroups(filled, groups);
}

/** What CPQ gives in one answer. A user with more access permissions than this has them not known. */
const PERMISSIONS_LIMIT = 1000;

/** One user with groups and access permissions, before and after a change. What CPQ does not give stays not known. */
export async function fetchUserToChange(env: CpqEnvRef, password: string, id: UserId, signal?: AbortSignal): Promise<{ user: CpqUser; details: UserDetails }> {
  const load = async (expand: readonly string[]): Promise<UserDetails | null> => {
    try {
      return readUserDetails(await getPeopleJson("fetchUserDetails", env, password, userToChangeUrl(env, id, expand), signal));
    } catch (error) {
      // 400: CPQ does not expand this on this site. The request log has the status.
      if (expand.length > 0 && error instanceof CpqHttpError && error.status === 400) return null;
      throw error;
    }
  };
  let details: UserDetails | null = null;
  for (const expand of USER_EXPANSIONS) details ??= await load(expand);
  const user = details === null ? null : readUser(details, id.company);
  if (details === null || user === null) throw new Error("CPQ sent an answer that is not a user.");
  const groups = user.groups ?? (await unlessRefused(() => fetchUserGroups(env, password, id, signal)));
  return { details, user: { ...user, groups, accessPermissions: await wholePermissions(env, password, { id, details }, signal) } };
}

/** Sending access permissions replaces all of them, so a list that can be cut off counts as not known. */
async function wholePermissions(env: CpqEnvRef, password: string, { id, details }: { id: UserId; details: UserDetails }, signal?: AbortSignal): Promise<AccessPermission[] | null> {
  // CPQ refused to send them with the user.
  if (details.accessPermissions === undefined) return null;
  return readWholePermissions(details.accessPermissions)
    ?? unlessRefused(async () => readWholePermissions(await getPeopleJson("fetchUserPermissions", env, password, userPermissionsUrl(env, id, PERMISSIONS_LIMIT), signal)));
}

async function unlessRefused<T>(read: () => Promise<T>): Promise<T | null> {
  try {
    return await read();
  } catch (error) {
    // A refusal only means that this list cannot be changed here. The request log has the status.
    if (error instanceof CpqHttpError) return null;
    throw error;
  }
}

/** CPQ refused a change of a user. The message can be logged; `explanation` is for the user only, because it can hold a name. */
export class UserChangeRefusedError extends CpqHttpError {
  readonly explanation: string;

  constructor(url: string, status: number, explanation: string) {
    super(`CPQ refused the change with HTTP ${status} for ${withoutNames(url)}`, status);
    this.name = "UserChangeRefusedError";
    this.explanation = explanation;
  }
}

/** The change was sent and no answer came, so nobody knows whether CPQ did it. */
export class NoAnswerError extends Error {
  constructor() {
    super("No answer came from CPQ. CPQ may have done it all the same.");
    this.name = "NoAnswerError";
  }
}

/** A gateway answered these, or CPQ gave up waiting: that says nothing about the change. */
const NO_ANSWER_STATUSES: ReadonlySet<number> = new Set([408, 502, 503, 504]);

/**
 * Sends one change of a user, once: a new token first, no second try, and no redirect, which would send the password to
 * another address. Only change-user.ts may call it, because it checks the gate, the mode and the access before.
 */
export async function sendUserWrite(env: CpqEnvRef, secret: string, { call, method, url, body, password }: UserWrite): Promise<void> {
  refuseWhatIsNotAllowed({ call, env });
  refuseInsecure(url);
  const headers = { Authorization: await cpqAuthHeader(env, secret, undefined, true), Accept: "application/json", "Content-Type": "application/json" };
  const init: RequestInit = { method, headers, body: JSON.stringify(body), redirect: "manual" };
  const read = async (response: Response): Promise<void> => {
    if (response.ok) return void (await response.body?.cancel().catch(() => undefined));
    if (NO_ANSWER_STATUSES.has(response.status)) throw new NoAnswerError();
    const answer = await readBoundedBytes(response, 64 * 1024).catch(() => new Uint8Array());
    throw new UserChangeRefusedError(url, response.status, explanationOf(new TextDecoder().decode(answer), password));
  };
  try {
    await cpqRequest({ call, env }, url, init, JSON_TIMEOUT_MS, read);
  } catch (error) {
    // Access can have changed while the token was asked for; then nothing was sent.
    if ([UserChangeRefusedError, ReadOnlyEnvironmentError, AccessRefusedError].some((known) => error instanceof known)) throw error;
    // The error of the network can hold the address with the login, so it is not passed on. The request log has the time.
    throw new NoAnswerError();
  }
}
