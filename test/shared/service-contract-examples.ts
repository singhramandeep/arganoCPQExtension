// Valid request and answer examples for each ext_ function. Used by contract tests and later by tickets 02 and 04.

import type {
  AccessSnapshot,
  CheckWriteRequest,
  CheckWriteResponse,
  MyActivityRequest,
  MyActivityResponse,
  RegisterRequest,
  RegisterResponse,
  ReturnGenerationRequest,
  ReturnGenerationResponse,
  SyncRequest,
  SyncResponse,
  TakeGenerationRequest,
  TakeGenerationResponse,
} from "../../src/shared/service-contract.ts";

const KEY = "a".repeat(64);
const EVENT_ID = "11111111-1111-4111-8111-111111111111";
const GEN_ID = "22222222-2222-4222-8222-222222222222";

export const accessSnapshot: AccessSnapshot = {
  reviewed: false,
  differentKey: false,
  revision: "0123456789abcdef0123456789abcdef",
  accessForNew: "readWrite",
  rules: [
    { who: "everyone", host: null, level: "readWrite" },
    { who: "everyone", host: "cpq.example.com", level: "readOnly", permissions: { save: false } },
  ],
  switches: [{ permission: "deploy", fromVersion: "0.1.0", toVersion: "0.2.0", reason: "Deploy paused" }],
  minimumVersion: null,
  messages: [
    {
      id: "33333333-3333-4333-8333-333333333333",
      kind: "info",
      title: "Welcome",
      text: "Plain text only",
      link: "https://example.com/help",
      endsAt: "2027-12-31T00:00:00.000Z",
      seen: false,
    },
  ],
  limits: { day: null, month: null, usedDay: 0, usedMonth: 0 },
  lastContactAt: "2027-01-01T09:00:00.000Z",
};

export const registerRequest: RegisterRequest = {
  contract: 1,
  machineName: "DESKTOP-ACME1",
  windowsUser: "jsmith",
  name: "Jane Smith",
  email: "jane.smith@example.com",
  computerKey: KEY,
  editor: "vscode",
  extensionVersion: "0.1.128",
  osVersion: "Windows 10.0.26100",
};

export const registerResponse: RegisterResponse = {
  contract: 1,
  access: accessSnapshot,
};

export const syncRequest: SyncRequest = {
  contract: 1,
  computerKey: KEY,
  machineName: "DESKTOP-ACME1",
  windowsUser: "jsmith",
  name: "Jane Smith",
  email: "jane.smith@example.com",
  editor: "vscode",
  extensionVersion: "0.1.128",
  osVersion: "Windows 10.0.26100",
  droppedEvents: 0,
  knownRevision: null,
  seenMessages: ["33333333-3333-4333-8333-333333333333"],
  events: [
    {
      id: EVENT_ID,
      type: "action",
      at: "2027-01-01T09:01:00.000Z",
      action: "argano.bml.validate",
      host: "cpq.example.com",
      customer: "Acme",
      environment: "DEV",
      scriptName: "priceCheck_c",
      scriptType: "Util Library",
      durationMs: 120,
      result: "done",
      reason: null,
      version: "0.1.128",
      editor: "vscode",
    },
    {
      id: "44444444-4444-4444-8444-444444444444",
      type: "lines",
      at: "2027-01-01T09:00:00.000Z",
      hour: "2027-01-01T09:00:00.000Z",
      scriptName: "priceCheck_c",
      scriptType: "Util Library",
      host: "cpq.example.com",
      customer: "Acme",
      environment: "DEV",
      typedAdded: 3,
      typedDeleted: 1,
      aiAdded: 0,
      aiDeleted: 0,
      largeInsertAdded: 40,
      largeInsertDeleted: 0,
      downloadedAdded: 0,
      downloadedDeleted: 0,
      created: false,
      edited: true,
      deleted: false,
      version: "0.1.128",
      editor: "vscode",
    },
    {
      id: "55555555-5555-4555-8555-555555555555",
      type: "ai",
      at: "2027-01-01T09:02:00.000Z",
      tool: "argano_bml_lookup_function",
      model: "gpt-4.1",
      generations: 1,
      lines: 12,
      version: "0.1.128",
      editor: "vscode",
    },
    {
      id: "66666666-6666-4666-8666-666666666666",
      type: "active",
      at: "2027-01-01T09:00:00.000Z",
      minute: "2027-01-01T09:00:00.000Z",
      version: "0.1.128",
      editor: "vscode",
    },
  ],
};

export const syncResponse: SyncResponse = {
  contract: 1,
  changed: true,
  access: accessSnapshot,
  refusedEvents: [{ id: "77777777-7777-4777-8777-777777777777", problem: "tooOld" }],
};

export const checkWriteRequest: CheckWriteRequest = {
  contract: 1,
  computerKey: KEY,
};

export const checkWriteResponse: CheckWriteResponse = {
  contract: 1,
  access: accessSnapshot,
};

export const takeGenerationRequest: TakeGenerationRequest = {
  contract: 1,
  computerKey: KEY,
  generationId: GEN_ID,
  alreadyDone: false,
};

export const takeGenerationResponse: TakeGenerationResponse = {
  contract: 1,
  taken: true,
  limits: { day: null, month: null, usedDay: 1, usedMonth: 1 },
};

export const returnGenerationRequest: ReturnGenerationRequest = {
  contract: 1,
  computerKey: KEY,
  generationId: GEN_ID,
};

export const returnGenerationResponse: ReturnGenerationResponse = {
  contract: 1,
  returned: true,
  limits: { day: null, month: null, usedDay: 0, usedMonth: 0 },
};

export const myActivityRequest: MyActivityRequest = {
  contract: 1,
  computerKey: KEY,
  from: "2026-12-01T00:00:00.000Z",
  to: "2027-01-01T23:59:59.000Z",
};

export const myActivityResponse: MyActivityResponse = {
  contract: 1,
  blocked: false,
  computers: [
    {
      machineName: "DESKTOP-ACME1",
      editor: "vscode",
      extensionVersion: "0.1.128",
      firstSeenAt: "2027-01-01T09:00:00.000Z",
      lastSeenAt: "2027-01-01T09:02:00.000Z",
    },
  ],
  days: [
    {
      day: "2027-01-01",
      activeMinutes: 42,
      actions: 9,
      failed: 1,
      refused: 0,
      typedLines: 30,
      aiLines: 12,
      largeInsertLines: 40,
      deletedLines: 5,
      created: 1,
      edited: 2,
      deleted: 0,
      generations: 1,
    },
  ],
  events: [
    {
      id: EVENT_ID,
      type: "action",
      at: "2027-01-01T09:01:00.000Z",
      action: "argano.bml.validate",
      host: "cpq.example.com",
      customer: "Acme",
      environment: "DEV",
      scriptName: "priceCheck_c",
      scriptType: "Util Library",
      durationMs: 120,
      result: "done",
      reason: null,
      version: "0.1.128",
      editor: "vscode",
    },
  ],
};

