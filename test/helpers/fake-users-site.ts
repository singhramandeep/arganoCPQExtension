// A made-up CPQ site with users and groups, which answers as in Oracle's documentation. It replaces fetch, so nothing is sent.
import type { Environment } from "../../src/shared/environments.ts";

type Json = Record<string, unknown>;
export interface Sent {
  method: string;
  path: string;
  query: URLSearchParams;
  body: any;
}
/** A status with a body, or "lost": CPQ does it, but no answer comes. */
export type Override = { status: number; body?: unknown } | "lost" | undefined;

export const devSite: Environment = { name: "DEV", type: "non-prod", url: "https://acme.example.com", username: "extension.login" };
export const PASSWORD = "My-Own-Password-1";

/** Everything here that may not be in a report or on the screen. */
export const PRIVATE = [
  "jjones", "john", "jones", "msmith", "mary", "smith", "pbrown", "paula", "brown", "extension.login", "acme", "example", "https", "globex",
  "sales east", "saleseast", "testgroup", "test group one", "sales clerk", "engineer", "testbed", "secret folder", PASSWORD, "river", "newbie", "nora", "novak", "client-77",
];

const coded = (value: unknown, displayValue: string): Json => ({ value, displayValue });
const collection = (items: unknown[]): Json => ({ items });

function user(login: string, firstName: string, lastName: string, more: Json = {}): Json {
  return {
    login, firstName, lastName, email: `${login}@acme.example.com`, jobTitle: "Sales clerk", status: coded(1, "Active"), type: coded("FULL_ACCESS", "FullAccess"),
    language: coded("en_US", "English"), currency: coded("USD", "US Dollar"), numberFormat: coded(0, "####.##"), timeZone: coded("America/Chicago", "Chicago"), dateFormat: coded(0, "MM/dd/yyyy"), units: coded(0, "System Default"),
    enabledForSso: coded("NOT_ENABLED", "Not Enabled"), isUserAdminPermEnabled: false, lastLogin: "2026-12-01T10:00:00.000Z", dateModified: "2026-12-01T10:00:00.000Z",
    accessPermissions: collection([{ name: "Testbed", variableName: "testbed", hasAccess: true, type: "productFamily" }, { name: "Secret Folder", variableName: "secretFolder", hasAccess: true, type: "dataTableFolder" }]),
    ...more,
  };
}

const copy = <T>(value: T): T => structuredClone(value);

export class FakeUsersSite {
  readonly sent: Sent[] = [];
  /** By company, then login. */
  readonly users: Record<string, Json[]> = { _host: [user("jjones", "John", "Jones"), user("msmith", "Mary", "Smith", { status: coded(0, "Inactive") }), user("extension.login", "Ex", "Tension")], globex: [user("pbrown", "Paula", "Brown", { jobTitle: "Engineer" })] };
  readonly groups: { label: string; variableName: string; members: string[] }[] = [{ label: "Sales East", variableName: "salesEast", members: ["jjones"] }, { label: "Test Group One", variableName: "testGroup", members: ["msmith"] }];
  /** Which form of the body for groups works. */
  groupBody: "operations" | "list" = "operations";
  override: (sent: Sent) => Override = () => undefined;

  get writes(): Sent[] {
    return this.sent.filter(({ method }) => method !== "GET");
  }

  user(login: string): Json | undefined {
    return Object.values(this.users).flat().find((one) => one.login === login);
  }

  fetch = async (url: string | URL | Request, init: RequestInit = {}): Promise<Response> => {
    const { pathname, searchParams } = new URL(String(url));
    const sent: Sent = { method: init.method ?? "GET", path: decodeURIComponent(pathname.replace("/rest/v19", "")), query: searchParams, body: init.body === undefined ? undefined : JSON.parse(String(init.body)) };
    this.sent.push(sent);
    const override = this.override(sent);
    if (override !== undefined && override !== "lost") return Response.json(override.body ?? {}, { status: override.status });
    const [status, body] = sent.method === "GET" ? this.read(sent) : this.change(sent);
    if (override === "lost") throw new TypeError(`fetch failed for ${String(url)}`);
    return Response.json(copy(body), { status });
  };

  private page(items: unknown[], query: URLSearchParams): Json {
    const [offset, limit] = [Number(query.get("offset") ?? 0), Number(query.get("limit") ?? 1000)];
    const some = items.slice(offset, offset + limit);
    return { items: some, offset, limit, count: some.length, hasMore: offset + limit < items.length, ...(query.get("totalResults") === "true" ? { totalResults: items.length } : {}) };
  }

  private shown(one: Json, query: URLSearchParams): Json {
    const expand = (query.get("expand") ?? "").split(",");
    const { accessPermissions, ...rest } = one;
    const groups = collection(this.groups.filter(({ members }) => members.includes(String(one.login))).map(({ label, variableName }) => ({ label, variableName, type: "Sales" })));
    const fields = query.get("fields")?.split(",");
    const plain = fields === undefined ? rest : Object.fromEntries(Object.entries(rest).filter(([key]) => fields.includes(key)));
    return { ...plain, ...(expand.includes("groups") ? { groups } : {}), ...(expand.includes("accessPermissions") ? { accessPermissions } : {}) };
  }

  private read({ path, query }: Sent): [number, unknown] {
    const [, root, company, part, name, last] = path.split("/");
    if (path === "/companies") return [200, this.page([{ login: "acmehost", name: "Acme", supportedLanguages: collection([{ languageCode: "en_US", isEnabled: true }]) }, { login: "globex", name: "Globex" }], query)];
    if (root === "companies" && part === undefined) return company === "_host" ? [200, { login: "acmehost", name: "Acme" }] : [404, {}];
    if (root === "groups") return [200, this.page(this.groups.map(({ label, variableName }) => ({ label, variableName, company: { name: "Acme", loginName: "_host" }, status: coded(1, "Active"), type: coded(0, "Sales"), readOnly: false })), query)];
    if (part === "groups") return this.readGroup(name, last, query);
    const users = this.users[company] ?? [];
    if (name === undefined) return [200, this.page(users.map((one) => this.shown(one, query)), query)];
    const one = users.find(({ login }) => login === name);
    if (one === undefined) return [404, { title: "Not Found", detail: `User ${name} is not in Acme` }];
    if (last === undefined) return [200, this.shown(one, query)];
    return [200, this.page(((this.shown(one, new URLSearchParams(`expand=${last}`))[last] as Json).items as unknown[]) ?? [], query)];
  }

  private readGroup(name: string, last: string, query: URLSearchParams): [number, unknown] {
    const group = this.groups.find(({ variableName }) => variableName === name);
    if (group === undefined) return [404, { title: "Not Found", detail: `No group ${name}` }];
    if (last === "users") return [200, this.page(group.members.map((login) => ({ login, firstName: this.user(login)?.firstName })), query)];
    const ui = query.get("uiMetadata") === "true";
    const folder = { title: "Secret Folder", variableName: "secretFolder", checked: false, ...(ui ? { status: 0 } : {}) };
    return [200, collection([{ title: "Developer Tools", variableName: "_developerTools", checked: true, ...(ui ? { status: 1, icon: "/a.gif" } : {}), segments: collection([folder]) }])];
  }

  private change({ method, path, body }: Sent): [number, unknown] {
    const [, , company, part, name, last] = path.split("/");
    if (part === "groups") return this.changeGroup(name, body);
    if (method === "POST" && name === undefined) return this.create(company, body);
    const one = this.users[company]?.find(({ login }) => login === name);
    if (one === undefined) return [404, { title: "Not Found", detail: `User ${name} is unknown` }];
    if (last === "accessPermissions") one.accessPermissions = collection(body.items);
    else if (last === "actions") return [200, {}];
    else return this.edit(one, body);
    return [200, one.accessPermissions];
  }

  private edit(one: Json, body: Json): [number, unknown] {
    if (typeof body.password === "string" && body.password.length < 8) return [400, { title: "Bad Request", detail: `The password ${body.password} of ${one.firstName} is too short` }];
    const { password: _password, emailPassword: _emailPassword, ...fields } = body;
    const words: Record<string, string> = { 0: "Inactive", 1: "Active" };
    for (const [key, value] of Object.entries(fields)) one[key] = key === "status" ? coded((value as Json).value, words[String((value as Json).value)]) : value;
    return [200, one];
  }

  private create(company: string, body: Json): [number, unknown] {
    if (this.user(String(body.login)) !== undefined) return [400, { title: "Bad Request", detail: `Login ${body.login} exists` }];
    const { password: _password, emailPassword: _emailPassword, groups, ...fields } = body;
    this.users[company].push(user(String(body.login), "", "", fields));
    for (const { variableName } of ((groups as Json | undefined)?.items ?? []) as Json[]) this.groups.find((group) => group.variableName === variableName)?.members.push(String(body.login));
    return [201, { login: body.login }];
  }

  private changeGroup(name: string, body: any): [number, unknown] {
    const group = this.groups.find(({ variableName }) => variableName === name);
    const operations = this.groupBody === "list" ? (Array.isArray(body) ? body : null) : (body.operations ?? null);
    if (group === undefined || operations === null) return [400, { title: "Bad Request", detail: `Wrong body for ${name}` }];
    for (const { op, path, value } of operations) {
      if (op.toLowerCase() === "add") group.members.push(value.login);
      else group.members = group.members.filter((login) => login !== path.replace("/", ""));
    }
    return [200, collection(group.members.map((login) => ({ login })))];
  }
}

/** The private values that are in the text. */
export const leaksIn = (text: string): string[] => PRIVATE.filter((value) => text.toLowerCase().includes(value.toLowerCase()));
