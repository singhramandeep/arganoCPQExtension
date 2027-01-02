// Answers for the made-up CPQ site of Acme, in place of the network, so that the pictures can show pages that need CPQ.

import { readFileSync, readdirSync } from "node:fs";
import { basename, extname, join, relative } from "node:path";
import { createZip } from "../../src/shared/zip.ts";
import type { FakeUsersSite } from "../helpers/fake-users-site.ts";

const HOST = "https://acme-dev.bigmachines.com/rest/v19";
const RULE = "Commerce Process : Quote : Access Rule";

/** What a colleague saved on CPQ, for the picture of a conflict. */
const SHIPPING_ON_CPQ = "cost = 5.0;\nif (weight > 20) {\n  cost = weight * 1.8;\n}\nreturn cost;\n";

const SCRIPTS = [
  { path: `${RULE} Condition : Hide Discount`, scriptText: 'return region_t == "EMEA";\n', dateAdded: "2026-02-03", dateModified: "2026-11-12" },
  { path: `${RULE} Action : Hide Discount`, scriptText: 'hidden = "";\nif (discount_t == 0.0) {\n  hidden = "discount_t";\n}\nreturn hidden;\n', dateAdded: "2026-02-03", dateModified: "2026-11-14" },
  { path: "Commerce Process : Quote : Validation Rule Condition : Check Term", scriptText: "return contractTerm_t > 60;\n", dateAdded: "2026-03-01", dateModified: "2026-09-30" },
  { path: "Configuration Rule Condition : allEquipment:pumps:industrial:ip200 : Recommendation Rule (Set Voltage)", scriptText: 'return country == "US";\n', dateAdded: "2026-04-10", dateModified: "2026-10-02" },
  { path: "Configuration Recommended Item : allEquipment:pumps:industrial:ip200 : Recommended Items Rule (Spare Parts)", scriptText: 'items = "";\nif (voltage == 400) {\n  items = "SP-400~1";\n}\nreturn items;\n', dateAdded: "2026-04-11", dateModified: "2026-10-05" },
  { path: "Util Library Function : shipping", scriptText: SHIPPING_ON_CPQ, dateAdded: "2026-01-15", dateModified: "2026-12-10" },
  { path: "Util Library Function : margin", scriptText: "return cost * 1.15;\n", dateAdded: "2026-01-15", dateModified: "2026-12-11" },
];

const LOG = "2026-12-22 10:00:02  Export of Pricing_Lookup started\n2026-12-22 10:00:09  1,204 rows exported\n2026-12-22 10:00:10  Completed\n";

const task = (id: number, name: string, [lookupCode, displayValue]: [string, string], status: string, more: object = {}): object => ({ id, name, category: { lookupCode, displayValue }, status, dateAdded: `2026-12-2${id - 40}T09:59:58Z`, executionTime: `2026-12-2${id - 40}T10:00:01Z`, dateModified: `2026-12-2${id - 40}T10:00:10Z`, ...more });
const TASKS = [
  task(40, "Region_Map", ["17", "Data Table Deploy"], "Completed"),
  task(41, "Region_Map", ["13", "Data Table Upload"], "Failed", { result: "Row 14 has no value for Region" }),
  task(42, "Pricing_Lookup", ["26", "Data Table Export"], "Completed", { files: [{ name: "run.log", type: "text/plain" }] }),
  task(43, "Pricing_Lookup", ["13", "Data Table Upload"], "In Process"),
];
const MIGRATION = { taskId: 51, description: "Release 12", status: "Successful", date: "2026-12-21T14:41:23Z", taskCategory: { value: 19, displayValue: "Migrate" }, categories: { items: [{ categoryLabel: "Commerce", status: "Successful" }] } };

/** The libraries of the sample folder, so that they have a status, with one that a colleague changed. */
function download(site: string): Uint8Array<ArrayBuffer> {
  const files = ["developerTools", "commerceAndDocuments"].flatMap((folder) => readdirSync(join(site, folder), { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => join(e.parentPath, e.name)));
  const entries = files.map((file) => ({ path: relative(site, file).replaceAll("\\", "/"), data: new Uint8Array(basename(file, extname(file)) === "shipping" ? new TextEncoder().encode(SHIPPING_ON_CPQ) : readFileSync(file)) }));
  return new Uint8Array(createZip(entries));
}

function answer(route: string, zip: Uint8Array<ArrayBuffer>): Response {
  if (route === "/migrationResources") return Response.json({ items: [{ category: "COMMERCE", children: [{ variableName: "oraclecpqo", name: "Quote" }, { variableName: "renewals", name: "Renewals" }] }] });
  if (route.endsWith("/documents")) return Response.json({ items: [{ variableName: "transaction", type: { lookupCode: 0 } }, { variableName: "transactionLine", type: { lookupCode: 1 } }] });
  if (route.startsWith("/bml/scripts?")) {
    const text = /\$contains:'([^']*)'/.exec(route)?.[1].toLowerCase() ?? "";
    const offset = Number(/&offset=(\d+)/.exec(route)?.[1] ?? 0);
    return Response.json({ items: SCRIPTS.filter(({ scriptText }) => scriptText.toLowerCase().includes(text)).slice(offset), hasMore: false });
  }
  if (route === "/adminMeta") return new Response(zip, { headers: { "content-type": "application/zip" } });
  if (route === "/adminMeta/actions/validate") return new Response(new Uint8Array(createZip([{ path: "validation.log", data: new TextEncoder().encode("No errors\n") }])), { headers: { "content-type": "application/zip" } });
  if (route === "/tasks/42/files/run.log") return new Response(LOG, { headers: { "content-type": "text/plain" } });
  const ofTask = /^\/tasks\/(\d+)(\/files)?$/.exec(route);
  const one = ofTask === null ? undefined : TASKS.find((t) => "id" in t && t.id === Number(ofTask[1]));
  if (one !== undefined) return Response.json(ofTask?.[2] === undefined ? one : { items: "files" in one ? one.files : [] });
  if (route.startsWith("/tasks?")) return Response.json({ items: TASKS });
  if (route.startsWith("/migrationTasks?")) return Response.json({ items: [MIGRATION] });
  return Response.json({ message: "Not found" }, { status: 404 });
}

/** Requests to any other address fail, so that taking pictures never calls a site. */
export function answerForAcme(site: string, people: FakeUsersSite): void {
  const zip = download(site);
  const { fetch } = globalThis;
  globalThis.fetch = async (input, init) => {
    const url = decodeURIComponent(input instanceof Request ? input.url : String(input));
    if (url.startsWith("http://127.0.0.1:")) return fetch(input, init);
    if (!url.startsWith(HOST)) throw new Error(`The pictures use no network: ${url}`);
    const route = url.slice(HOST.length);
    return /^\/(companies|groups)\b/.test(route) ? people.fetch(input, init) : answer(route, zip);
  };
}
