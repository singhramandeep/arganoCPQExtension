// Customers and their CPQ environments (setting `argano.bml.customers`). Passwords are never part of this model.

import { isEnvironmentTag } from "./environment-tags.ts";
import { normalizePath } from "./pathing.ts";

/** File that marks a folder as the root of one customer environment. */
export const ENV_MARKER = ".bmlenv.json";

export type EnvironmentType = "non-prod" | "prod";
export type CpqPlatform = "standalone" | "fusion";
/** Whether the extension may change the site. It locks no files on this computer. */
export type EnvironmentMode = "read-write" | "read-only";

export interface CommerceProcessConfig {
  processVarName: string;
  transactionVarName: string;
  transactionLineVarName: string;
  /** Friendly tag shown in UI and pickers (e.g. "Default", "Division B"). */
  label?: string;
  /** True when this is the default commerce process for the environment. */
  isDefault?: boolean;
}

export const DEFAULT_COMMERCE_PROCESS: CommerceProcessConfig = {
  processVarName: "oraclecpqo",
  transactionVarName: "transaction",
  transactionLineVarName: "transactionLine",
  label: "Default",
  isDefault: true,
};

export interface Environment {
  /** Free text of the user. It is the folder and the key of the password; show `environmentTitle` instead. */
  name: string;
  /** One of `ENVIRONMENT_TAGS`. Missing until the connection is saved with it; ask `tagOf`. */
  tag?: string;
  type: EnvironmentType;
  /** Defaults to "standalone" when omitted. */
  platform?: CpqPlatform;
  url: string;
  username: string;
  /** Fusion CPQ OAuth 2.0 fields (non-secret; client secret lives in OS SecretStorage). */
  oauthTokenUrl?: string;
  oauthClientId?: string;
  oauthScope?: string;
  /** The CPQ REST version that works on this site, found by the extension. Missing means `DEFAULT_REST_VERSION`. */
  restVersion?: number;
  commerceProcesses?: CommerceProcessConfig[];
  /** Missing means read and write. Ask `isReadOnly`. */
  mode?: EnvironmentMode;
}

/** Which environment something belongs to, as shown on a page. */
export interface EnvironmentPlace {
  customer: string;
  environment: string;
  /** What is shown for the environment; its name when missing. */
  title?: string;
  type: EnvironmentType;
  mode?: EnvironmentMode;
}

export function environmentPlatform(env: { platform?: CpqPlatform }): CpqPlatform {
  return env.platform === "fusion" ? "fusion" : "standalone";
}

/** The version the extension was made and tested with. */
export const DEFAULT_REST_VERSION = 19;
/** The order in which versions are tried on a site: the tested one, then older ones, then newer ones. */
export const REST_VERSIONS_TO_TRY: readonly number[] = [DEFAULT_REST_VERSION, 18, 17, 16, 15, 14, 20, 21, 22, 23, 24];

/** What a REST address depends on. */
export interface RestSite {
  url: string;
  platform?: CpqPlatform;
  restVersion?: number;
  mode?: EnvironmentMode;
}

export const isReadOnly = (environment: { mode?: EnvironmentMode }): boolean => environment.mode === "read-only";

export function restVersionOf(env: { restVersion?: number }): number {
  return env.restVersion ?? DEFAULT_REST_VERSION;
}

/** REST base URL, for example `<url>/rest/v19` for Standalone CPQ and `<url>/cpq/rest/v19` for Fusion CPQ. */
export function cpqRestBase(env: RestSite): string {
  const base = env.url.replace(/\/+$/, "");
  const version = `v${restVersionOf(env)}`;
  return environmentPlatform(env) === "fusion" ? `${base}/cpq/rest/${version}` : `${base}/rest/${version}`;
}

/** The environment with this REST version. The default one is left out, so that the settings stay short. */
export function withRestVersion(env: Environment, version: number | undefined): Environment {
  const { restVersion: _replaced, ...rest } = env;
  return version === undefined || version === DEFAULT_REST_VERSION ? rest : { ...rest, restVersion: version };
}

export function commerceProcessesOf(env: Environment): CommerceProcessConfig[] {
  return env.commerceProcesses !== undefined && env.commerceProcesses.length > 0
    ? env.commerceProcesses
    : [DEFAULT_COMMERCE_PROCESS];
}

export function defaultCommerceProcess(env: Environment): CommerceProcessConfig {
  const processes = commerceProcessesOf(env);
  return processes.find((p) => p.isDefault) ?? processes[0];
}

export interface Customer {
  name: string;
  environments: Environment[];
}

export interface ParsedCustomers {
  customers: Customer[];
  errors: string[];
}

export interface EnvironmentMarker {
  customer: string;
  environment: string;
}

export interface DetectedEnvironment {
  customer: Customer;
  environment: Environment;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function validateEnvironment(env: Partial<Record<keyof Environment, unknown>>): string[] {
  const errors: string[] = [];
  if (typeof env.name !== "string" || env.name.trim() === "") errors.push("Environment name is required (for example DEV or TEST1).");
  if (env.type !== "non-prod" && env.type !== "prod") errors.push('Environment type must be "non-prod" or "prod".');
  if (env.platform !== undefined && env.platform !== "standalone" && env.platform !== "fusion") {
    errors.push('Platform must be "standalone" or "fusion".');
  }
  errors.push(...validateUrl(env.url, "URL"));
  if (env.platform === "fusion") {
    errors.push(...validateUrl(env.oauthTokenUrl, "OAuth Token URL"));
    if (typeof env.oauthClientId !== "string" || env.oauthClientId.trim() === "") errors.push("OAuth Client ID is required.");
    if (typeof env.oauthScope !== "string" || env.oauthScope.trim() === "") errors.push("OAuth Scope is required.");
  } else if (typeof env.username !== "string" || env.username.trim() === "") {
    errors.push("User name is required.");
  }
  return errors;
}

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/**
 * True when credentials may be sent to this URL: https, or http to this machine only (local test servers).
 * Basic auth over plain http to any other host would expose the CPQ password on the network.
 */
export function isSecureCpqUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    if (parsed.protocol === "https:") return true;
    return parsed.protocol === "http:" && LOCAL_HOSTS.has(parsed.hostname);
  } catch {
    return false;
  }
}

/** The absolute URL of `href` (a link from a CPQ response) when it points at the same host as `baseUrl`, otherwise null. */
export function sameOriginUrl(baseUrl: string, href: string): string | null {
  try {
    const resolved = new URL(href, baseUrl);
    return resolved.origin === new URL(baseUrl).origin ? resolved.href : null;
  } catch {
    return null;
  }
}

function validateUrl(url: unknown, label = "URL"): string[] {
  if (typeof url !== "string" || url.trim() === "") return [`${label} is required.`];
  try {
    new URL(url);
  } catch {
    return [`${label} is not valid.`];
  }
  return isSecureCpqUrl(url) ? [] : [`${label} must start with https:// (http:// is allowed only for localhost).`];
}

function readCommerceProcesses(raw: unknown): CommerceProcessConfig[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const list: CommerceProcessConfig[] = [];
  for (const item of raw) {
    if (!isRecord(item)) continue;
    const processVarName = typeof item.processVarName === "string" ? item.processVarName.trim() : "";
    const transactionVarName = typeof item.transactionVarName === "string" ? item.transactionVarName.trim() : "";
    const transactionLineVarName = typeof item.transactionLineVarName === "string" ? item.transactionLineVarName.trim() : "";
    const isRepeated = list.some((p) => p.processVarName.toLowerCase() === processVarName.toLowerCase());
    if (processVarName !== "" && transactionVarName !== "" && transactionLineVarName !== "" && !isRepeated) {
      const proc: CommerceProcessConfig = { processVarName, transactionVarName, transactionLineVarName };
      if (typeof item.label === "string" && item.label.trim() !== "") proc.label = item.label.trim();
      if (typeof item.isDefault === "boolean") proc.isDefault = item.isDefault;
      list.push(proc);
    }
  }
  return list.length > 0 ? list : undefined;
}

function readEnvironment(raw: unknown, customer: string, errors: string[]): Environment | null {
  if (!isRecord(raw)) {
    errors.push(`Customer "${customer}": environment entry is not an object.`);
    return null;
  }
  const problems = validateEnvironment(raw);
  if (problems.length > 0) {
    errors.push(`Customer "${customer}", environment "${String(raw.name ?? "")}": ${problems.join(" ")}`);
    return null;
  }
  const commerceProcesses = readCommerceProcesses(raw.commerceProcesses);
  const platform: CpqPlatform = raw.platform === "fusion" ? "fusion" : "standalone";
  const env: Environment = {
    name: String(raw.name).trim(),
    type: raw.type as EnvironmentType,
    url: String(raw.url),
    username: typeof raw.username === "string" ? raw.username : "",
  };
  if (isEnvironmentTag(raw.tag)) env.tag = raw.tag;
  if (platform === "fusion") {
    env.platform = "fusion";
    env.oauthTokenUrl = String(raw.oauthTokenUrl).trim();
    env.oauthClientId = String(raw.oauthClientId).trim();
    env.oauthScope = String(raw.oauthScope).trim();
  }
  if (typeof raw.restVersion === "number" && Number.isInteger(raw.restVersion) && raw.restVersion > 0) env.restVersion = raw.restVersion;
  if (commerceProcesses !== undefined) env.commerceProcesses = commerceProcesses;
  // A typing mistake must not open a site for changes, so everything but "read-write" is read-only.
  if (raw.mode !== undefined) env.mode = raw.mode === "read-write" ? "read-write" : "read-only";
  if (raw.mode !== undefined && raw.mode !== "read-write" && raw.mode !== "read-only") {
    errors.push(`Customer "${customer}", environment "${env.name}": the mode ${JSON.stringify(raw.mode)} is not known, so the environment is read-only.`);
  }
  return env;
}

/** Reads the setting value, dropping entries that are unusable and describing why. */
export function parseCustomers(raw: unknown): ParsedCustomers {
  if (raw === undefined) return { customers: [], errors: [] };
  if (!Array.isArray(raw)) return { customers: [], errors: ["argano.bml.customers must be a list."] };
  const customers: Customer[] = [];
  const errors: string[] = [];
  for (const entry of raw) {
    if (!isRecord(entry) || typeof entry.name !== "string" || entry.name.trim() === "") {
      errors.push("A customer entry needs a name.");
      continue;
    }
    const name = entry.name.trim();
    const list = Array.isArray(entry.environments) ? entry.environments : [];
    const environments = list.map((e) => readEnvironment(e, name, errors)).filter((e): e is Environment => e !== null);
    customers.push({ name, environments });
  }
  return { customers, errors };
}

/** Customer and environment names become folder names; characters that file systems reject are replaced. */
export function environmentFolderName(name: string): string {
  return name.trim().replace(/[\\/:*?"<>|]/g, "-");
}

export function environmentKey(customer: string, environment: string): string {
  return `${customer}/${environment}`;
}

/** The environment a file belongs to, going by the `<workspace>/<customer>/<environment>/` folder convention. */
export function detectEnvironment(path: string, workspaceFolders: readonly string[], customers: readonly Customer[]): DetectedEnvironment | null {
  const normalized = normalizePath(path);
  for (const folder of workspaceFolders.map(normalizePath)) {
    if (!normalized.startsWith(`${folder}/`)) continue;
    const [customerDir, environmentDir] = normalized.slice(folder.length + 1).split("/");
    const customer = customers.find((c) => environmentFolderName(c.name).toLowerCase() === customerDir?.toLowerCase());
    const environment = customer?.environments.find((e) => environmentFolderName(e.name).toLowerCase() === environmentDir?.toLowerCase());
    if (customer !== undefined && environment !== undefined) return { customer, environment };
  }
  return null;
}

export function markerFor(customer: string, environment: Environment): { customer: string; environment: string; type: EnvironmentType } {
  return { customer, environment: environment.name, type: environment.type };
}

export function parseMarker(text: string): EnvironmentMarker | null {
  try {
    const raw: unknown = JSON.parse(text);
    if (isRecord(raw) && typeof raw.customer === "string" && typeof raw.environment === "string") return { customer: raw.customer, environment: raw.environment };
  } catch {
    return null;
  }
  return null;
}

/** Resolves a caller-supplied preselected environment strictly by customer and environment name against configured customers. */
export function resolvePreselectedEnvironment(
  customers: readonly Customer[],
  preselected: unknown,
): { customer: string; environment: Environment } | null {
  if (!isRecord(preselected) || typeof preselected.customer !== "string") return null;
  const envName = isRecord(preselected.environment) && typeof preselected.environment.name === "string"
    ? preselected.environment.name
    : typeof preselected.environmentName === "string"
      ? preselected.environmentName
      : null;
  if (envName === null) return null;
  const customer = customers.find((c) => c.name === preselected.customer);
  const environment = customer?.environments.find((e) => e.name === envName);
  if (customer === undefined || environment === undefined) return null;
  return { customer: customer.name, environment };
}
