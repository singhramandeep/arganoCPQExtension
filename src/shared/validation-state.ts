// Pure state helpers for tracking clean/dirty/failed CPQ server validation status per .bml script.

import { createHash } from "node:crypto";

export type FileValidationStatus = "clean" | "dirty" | "failed" | "unknown";

export interface ValidationRecord {
  hash: string;
  verifiedAt: string;
  envName: string;
  source: "downloaded" | "validated";
  lastResult: "passed" | "failed";
}

export function computeScriptHash(bmlText: string, metaText: string | null): string {
  return createHash("sha256")
    .update(bmlText)
    .update("\0")
    .update(metaText ?? "")
    .digest("hex");
}

export function evaluateFileStatus(record: ValidationRecord | undefined, currentHash: string): FileValidationStatus {
  if (record === undefined) return "unknown";
  if (record.hash !== currentHash) return "dirty";
  return record.lastResult === "failed" ? "failed" : "clean";
}

export function formatTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function formatCodeLensTitle(status: FileValidationStatus, record: ValidationRecord | undefined): string {
  if (record === undefined || status === "unknown") return "Validate on CPQ Server";
  const stamp = formatTimestamp(record.verifiedAt);
  if (status === "clean") {
    return record.source === "downloaded"
      ? `✓ Clean (fetched from ${record.envName} · ${stamp})`
      : `✓ Verified on ${record.envName} · ${stamp}`;
  }
  if (status === "failed") {
    return `✗ Validation failed on ${record.envName} · ${stamp} — Click to Validate`;
  }
  return `● Modified since last verification (${record.envName} · ${stamp}) — Click to Validate`;
}
