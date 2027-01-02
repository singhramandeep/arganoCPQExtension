// The made-up CPQ users and user groups of Acme, for the pictures of Users and Groups.

import { FakeUsersSite } from "../helpers/fake-users-site.ts";

interface Person {
  first: string;
  last: string;
  job: string;
  /** Days since the last login; null for never. */
  days: number | null;
  type?: [code: string, name: string];
  zone?: string;
  isInactive?: boolean;
  isAdmin?: boolean;
}

const SALES: [string, string] = ["RESTRICTED_ACCESS", "RestrictedAccess"];
const PEOPLE: Person[] = [
  { first: "Anna", last: "Berg", job: "Sales Manager", days: 1, zone: "Berlin" },
  { first: "Carlos", last: "Diaz", job: "Account Executive", days: 3, type: SALES },
  { first: "Emma", last: "Fischer", job: "Pricing Analyst", days: 2, zone: "Berlin" },
  { first: "George", last: "Hill", job: "CPQ Administrator", days: 0, isAdmin: true },
  { first: "Ines", last: "Jansen", job: "Account Executive", days: 130, type: SALES, zone: "Berlin" },
  { first: "Kofi", last: "Lane", job: "Sales Engineer", days: 12 },
  { first: "Maria", last: "Nowak", job: "Finance Controller", days: 210, isInactive: true, zone: "Berlin" },
  { first: "Oliver", last: "Park", job: "Account Executive", days: null, type: SALES },
  { first: "Priya", last: "Rao", job: "Sales Manager", days: 5 },
  { first: "Sam", last: "Turner", job: "Support Specialist", days: 95, type: SALES },
];

const loginOf = ({ first, last }: Person): string => `${first[0]}${last}`.toLowerCase();
const coded = (value: unknown, displayValue: string): object => ({ value, displayValue });
const daysAgo = (days: number): string => new Date(Date.now() - days * 86_400_000).toISOString();

const SEGMENTS = [
  { title: "Developer Tools", variableName: "_developerTools", status: 0, segments: { items: [{ title: "BML Library", variableName: "bmlLibrary", status: 0 }] } },
  {
    title: "Data Tables", variableName: "_dataTables", status: 1,
    segments: { items: [{ title: "Pricing", variableName: "pricing", status: 2 }, { title: "Regions", variableName: "regions", status: 2 }, { title: "Integration", variableName: "integration", status: 0 }] },
  },
  { title: "Users", variableName: "_users", status: 0 },
  { title: "Reports", variableName: "_reports", status: 2 },
];

/** The user that the pictures open, and the group. */
export const PICTURED = { user: "aberg", group: "salesManagers" };

/** Names the groups and a user, so that the page finds references. */
export const APPROVAL_CODE = `groups = _system_user_groups;
if (find(groups, "salesManagers") > -1) {
  return "approved";
}
if (_system_user_login == "efischer" OR find(groups, "finance") > -1) {
  return "review";
}
return "pending";
`;

export function acmePeople(): FakeUsersSite {
  const site = new FakeUsersSite();
  const model = site.user("jjones");
  const permission = (name: string, variableName: string, hasAccess: boolean): object => ({ name, variableName, hasAccess, type: "productFamily" });
  const users = PEOPLE.map((person) => ({
    ...model,
    login: loginOf(person),
    firstName: person.first,
    lastName: person.last,
    email: `${person.first}.${person.last}@example.com`.toLowerCase(),
    jobTitle: person.job,
    status: person.isInactive === true ? coded(0, "Inactive") : coded(1, "Active"),
    type: coded(...(person.type ?? ["FULL_ACCESS", "FullAccess"])),
    timeZone: person.zone === undefined ? coded("America/Chicago", "Chicago") : coded("Europe/Berlin", "Berlin"),
    isUserAdminPermEnabled: person.isAdmin === true,
    lastLogin: person.days === null ? "" : daysAgo(person.days),
    accessPermissions: { items: [permission("Pumps", "pumps", true), permission("Valves", "valves", person.type === undefined)] },
  }));
  site.users._host.splice(0, Infinity, ...users);
  const group = (label: string, variableName: string, ...members: string[]): FakeUsersSite["groups"][number] => ({ label, variableName, members });
  site.groups.splice(0, Infinity,
    group("Finance", "finance", "efischer", "mnowak"),
    group("Sales Europe", "salesEurope", "aberg", "ijansen", "efischer"),
    group("Sales Managers", "salesManagers", "aberg", "prao"),
    group("Sales North America", "salesNorthAmerica", "cdiaz", "opark", "prao", "klane"),
    group("Support", "support", "sturner"),
  );
  site.override = ({ path }) => {
    if (path === "/companies") return { status: 200, body: { items: [{ login: "acmehost", name: "Acme" }], hasMore: false } };
    return path.endsWith("/segments") ? { status: 200, body: { items: SEGMENTS } } : undefined;
  };
  return site;
}

/** What others change on CPQ between two fetches. */
export function changePeople(site: FakeUsersSite): void {
  Object.assign(site.user("sturner") ?? {}, { status: coded(0, "Inactive") });
  Object.assign(site.user("klane") ?? {}, { jobTitle: "Lead Sales Engineer" });
  Object.assign(site.user("efischer") ?? {}, { email: "emma.fischer@sales.example.com" });
  site.users._host.push({ ...site.user("cdiaz"), login: "vwong", firstName: "Vera", lastName: "Wong", email: "vera.wong@example.com", lastLogin: "" });
  site.groups.find(({ variableName }) => variableName === "salesNorthAmerica")?.members.push("vwong");
  site.groups.find(({ variableName }) => variableName === "salesManagers")?.members.push("ghill");
}
