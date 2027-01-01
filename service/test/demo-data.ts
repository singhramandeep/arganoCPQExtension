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
