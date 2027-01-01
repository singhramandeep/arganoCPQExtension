// Made-up people and work for the test of the console and for its pictures. Never a real customer, person or address.

import { createHash, randomUUID } from "node:crypto";
import { parseRegisterRequest, parseSyncRequest, type ActivityEvent } from "../../src/shared/service-contract.ts";
import type { TestDatabase } from "./database.ts";

const HOUR = 3_600_000;
const SOURCE = { version: "0.1.129", editor: "vscode" } as const;
const DEV = { host: "acme-dev.example.com", customer: "Acme", environment: "DEV" };
const PROD = { host: "acme.example.com", customer: "Acme", environment: "PROD" };

export const keyOf = (name: string): string => createHash("sha256").update(name).digest("hex");

/** A name that would run as HTML or as a formula, if the console let it. */
export const BAD_NAME = `=HYPERLINK("x")<img src=x onerror="document.title='hacked'">`;

export async function addDemoData(db: TestDatabase): Promise<void> {
  const register = async (machineName: string, windowsUser: string, name: string, email: string, key = machineName, ip = "198.51.100.7"): Promise<void> => {
    const request = { contract: 1, machineName, windowsUser, name, email, computerKey: keyOf(key), editor: "vscode", extensionVersion: "0.1.129", osVersion: "Windows 11" };
    if (!parseRegisterRequest(request).ok) throw new Error("The demo data does not fit the contract");
    await db.call("ext_register", request, { role: "anon", ip });
  };
  const send = async (machineName: string, windowsUser: string, name: string, email: string, events: ActivityEvent[]): Promise<void> => {
    const request = { contract: 1, machineName, windowsUser, name, email, computerKey: keyOf(machineName), editor: "vscode", extensionVersion: "0.1.129", osVersion: "Windows 11", droppedEvents: 0, knownRevision: null, seenMessages: [], events };
    const parsed = parseSyncRequest(request);
    if (!parsed.ok) throw new Error(parsed.problem);
    await db.call("ext_sync", request);
  };
  const at = (hoursAgo: number): string => new Date(Date.now() - hoursAgo * HOUR).toISOString();
  const action = (hoursAgo: number, name: string, site: typeof DEV, over: Partial<Extract<ActivityEvent, { type: "action" }>> = {}): ActivityEvent =>
    ({ id: randomUUID(), type: "action", at: at(hoursAgo), action: name, ...site, scriptName: "priceLines", scriptType: "Util Library", durationMs: 1840, result: "done", reason: null, ...SOURCE, ...over });
  const lines = (hoursAgo: number, over: Partial<Extract<ActivityEvent, { type: "lines" }>>): ActivityEvent => {
    const hour = new Date(Math.floor((Date.now() - hoursAgo * HOUR) / HOUR) * HOUR).toISOString();
    return { id: randomUUID(), type: "lines", at: at(hoursAgo), hour, ...DEV, scriptName: "priceLines", scriptType: "Util Library", typedAdded: 0, typedDeleted: 0, aiAdded: 0, aiDeleted: 0, largeInsertAdded: 0, largeInsertDeleted: 0, downloadedAdded: 0, downloadedDeleted: 0, created: false, edited: true, deleted: false, ...SOURCE, ...over };
  };
  const ai = (hoursAgo: number): ActivityEvent => ({ id: randomUUID(), type: "ai", at: at(hoursAgo), tool: "scriptReview", model: "example-model", generations: 1, lines: 0, ...SOURCE });

  await register("ACME-PC-01", "asmith", "Alex Example", "alex@example.com");
  await register("ACME-PC-02", "bjones", "Billie Example", "billie@example.com");
  await register("ACME-PC-03", "cdoe", BAD_NAME, "casey@example.com");
  await register("ACME-LAPTOP", "asmith", "Alex Example", "alex@example.com", "ACME-LAPTOP", "203.0.113.20");
  // The name of a known computer with another key.
  await register("ACME-PC-02", "someone", "", "", "another key", "203.0.113.99");
  await send("ACME-PC-01", "asmith", "Alex Example", "alex@example.com", [
    action(1, "saveToServer", DEV), action(2, "validateOnServer", DEV, { result: "failed", reason: "validationFailed" }), action(3, "deployToServer", PROD, { result: "refused", reason: "environmentReadOnly" }),
    lines(1, { typedAdded: 42, typedDeleted: 7, aiAdded: 18 }), lines(26, { typedAdded: 12, largeInsertAdded: 30, created: true }), ai(1),
  ]);
  await send("ACME-PC-02", "bjones", "Billie Example", "billie@example.com", [action(1, "deployToServer", DEV), action(30, "searchCode", PROD, { scriptName: null, scriptType: null }), lines(4, { aiAdded: 55 }), ai(4)]);
  await send("ACME-PC-03", "cdoe", BAD_NAME, "casey@example.com", [action(5, "saveToServer", DEV, { scriptName: "@SUM(A1)" })]);
}

const MORE_PEOPLE = ["Dana Sample", "Eli Trial", "Fern Mockup", "Gray Example", "Harper Demo", "Indigo Test", "Jules Draft", "Kit Pattern", "Lane Sketch", "Marlo Proof", "Noor Model", "Oakley Form"];
/** How many people there are after addDemoData and addHistory. */
export const ALL_PEOPLE = 5 + MORE_PEOPLE.length;
const SITES = [
  ["acme-dev.example.com", "Acme", "DEV"], ["acme-test.example.com", "Acme", "TEST"], ["acme.example.com", "Acme", "PROD"], ["borealis-dev.example.com", "Borealis", "DEV"],
  ["borealis.example.com", "Borealis", "PROD"], ["cobalt-dev.example.com", "Cobalt", "DEV"], ["cobalt.example.com", "Cobalt", "PROD"], ["delta-dev.example.com", "Delta", "DEV"],
] as const;

/** Half a year of work, written straight into the tables, so that the dashboard has something to show. The same each time. */
export async function addHistory(db: TestDatabase): Promise<void> {
  let seed = 7;
  const chance = (): number => (seed = (seed * 16_807) % 2_147_483_647) / 2_147_483_647;
  const between = (low: number, high: number): number => Math.floor(low + chance() * (high - low + 1));
  const text = (value: string | null): string => (value === null ? "null" : `'${value}'`);
  const startOfDay = Math.floor((Date.now() + 5.5 * HOUR) / (24 * HOUR)) * 24 * HOUR - 5.5 * HOUR;
  for (const [at, name] of MORE_PEOPLE.entries()) {
    const id = `00000000-0000-4000-8000-${String(at + 1).padStart(12, "0")}`;
    const user = name.split(" ")[0]?.toLowerCase() ?? "";
    await db.db.exec(`insert into access.people (id, reviewed) values ('${id}', ${at < 10});
      insert into access.computers (id, person_id, machine_name, windows_user, typed_name, email, first_seen_at, last_seen_at) values ('${id}', '${id}', 'EX-PC-${10 + at}', '${user}', '${name}', '${user}@example.com', now() - interval '170 days', now() - interval '${at === 5 ? 40 : at} days');
      insert into access.installations (id, computer_id, key_hash, confirmed, editor, extension_version, os_version, ip, first_seen_at, last_seen_at) values ('${id}', '${id}', sha256('${id}'::bytea), true, '${at % 3 === 0 ? "cursor" : "vscode"}', '0.1.129', 'Windows 11', '203.0.113.${30 + at}', now() - interval '170 days', now() - interval '${at === 5 ? 40 : at} days')`);
  }
  const [events, lines, active]: [string[], string[], string[]] = [[], [], []];
  const event = (person: number, when: number, action: string, site: (typeof SITES)[number] | null, script: string | null, type: string | null, result = "done", reason: string | null = null): void => {
    const [host, customer, environment] = site ?? [null, null, null];
    events.push(`('00000000-0000-4000-8000-${String(person + 1).padStart(12, "0")}', gen_random_uuid(), 'action', to_timestamp(${when / 1000}), '${action}', ${text(host)}, ${text(customer)}, ${text(environment)}, ${text(script)}, ${text(type)}, 1500, '${result}', ${text(reason)}, '0.1.129', 'vscode')`);
  };
  for (let day = 179; day >= 1; day -= 1) {
    const start = startOfDay - day * 24 * HOUR;
    const isWeekend = [0, 6].includes(new Date(start + 12 * HOUR).getUTCDay());
    for (let person = 0; person < MORE_PEOPLE.length; person += 1) {
      if (chance() > (isWeekend ? 0.06 : 0.3 + (180 - day) / 400) || (person === 5 && day < 40)) continue;
      const site = SITES[(person + (chance() < 0.3 ? between(1, 7) : 0)) % SITES.length] ?? SITES[0];
      // 4:30 to 11:30 UTC is 10:00 to 17:00 in India.
      const hour = start + between(10, 16) * HOUR + 30 * 60_000;
      const script = `calc${between(1, 30)}`;
      const type = chance() < 0.75 ? "Util Library" : "Commerce Library";
      const byAi = chance() < 0.25 + (180 - day) / 600 ? between(8, 60) : 0;
      const large = chance() < 0.12 ? between(10, 50) : 0;
      const [host, customer, environment] = site;
      const id = `00000000-0000-4000-8000-${String(person + 1).padStart(12, "0")}`;
      lines.push(`('${id}', to_timestamp(${hour / 1000}), '${host}', '${script}', '${type}', '${customer}', '${environment}', ${between(6, 60)}, ${between(0, 9)}, ${byAi}, ${Math.round(byAi * 0.14)}, ${large}, ${chance() < 0.1}, true, '0.1.129', 'vscode')`);
      active.push(`('${id}', to_timestamp(${hour / 1000}), (repeat('1', ${between(18, 55)}) || repeat('0', 60))::bit(60))`);
      const after = hour + HOUR;
      if (chance() < 0.3) event(person, after, "bmlSearch.search", null, null, null);
      if (chance() < 0.25) event(person, after, "getLatestFromServer", site, script, type);
      if (chance() < 0.16) event(person, after, "reviewScript", site, script, type);
      if (chance() < 0.04) event(person, after, "createDeveloperDocument", site, script, type);
      if (chance() < 0.3) event(person, after, "argano_bml_find_attribute", null, null, null);
      if (chance() < 0.16) continue;
      const passes = chance() < 0.55 + (180 - day) / 700;
      event(person, after + 60_000, "validateOnServer", site, script, type, passes ? "done" : "failed", passes ? null : "validationFailed");
      if (!passes) { if (chance() < 0.2) continue; event(person, after + 900_000, "validateOnServer", site, script, type); }
      if (chance() < 0.15) continue;
      event(person, after + 1_200_000, "saveToServer", site, script, type);
      if (chance() < 0.3) continue;
      const works = chance() > 0.1;
      event(person, after + 5_400_000, "deployToServer", site, script, type, works ? "done" : "failed", works ? null : "cpqRefused");
    }
  }
  event(1, startOfDay - 5 * HOUR, "deployToServer", SITES[2], "taxTable", "Util Library", "failed", "cpqRefused");
  await db.db.exec(`insert into access.events (installation_id, id, type, at, action, host, customer, environment, script_name, script_type, duration_ms, result, reason, version, editor) values ${events.join(",")};
    insert into access.line_hours (installation_id, hour, host, script_name, script_type, customer, environment, typed_added, typed_deleted, ai_added, ai_deleted, large_added, created, edited, version, editor) values ${lines.join(",")} on conflict do nothing;
    insert into access.active_hours values ${active.join(",")} on conflict do nothing;
    insert into access.sites (host, customer, type) values ${SITES.filter(([, , type]) => type !== "TEST").map(([host, customer, type]) => `('${host}', '${customer}', '${type}')`).join(",")};
    select access.clean_up()`);
}
