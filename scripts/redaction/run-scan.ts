// Read-only: scans the unredacted samples and writes a candidate report to scan-report/ (git-ignored).
// Run with: node scripts/redaction/run-scan.ts
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { mergeScans, scanBml } from "./scan.ts";
import type { ScanResult } from "./scan.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const reportDir = join(root, "scan-report");
const extractedDir = join(reportDir, "zip");

function knownOracleNames(): Set<string> {
  const catalog = JSON.parse(readFileSync(join(root, "resources", "catalog.json"), "utf8")) as { functions: { name: string }[] };
  const names = new Set(catalog.functions.map((f) => f.name));
  for (const extra of ["dict", "string", "integer", "float", "boolean", "date", "json", "transactionLine", "line"]) names.add(extra);
  return names;
}

function listFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const full = join(dir, entry);
    return statSync(full).isDirectory() ? listFiles(full) : [full];
  });
}

function topEntries(map: Record<string, number>, limit: number): string {
  return Object.entries(map)
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([k, v]) => `- \`${k}\` (${v})`)
    .join("\n");
}

function renderSection(title: string, scan: ScanResult, extra = ""): string {
  const parts = [
    `## ${title}`,
    extra,
    `**URLs (${scan.urls.length})**\n${scan.urls.map((u) => `- ${u}`).join("\n") || "- none"}`,
    `**Hosts (${scan.hosts.length})**: ${scan.hosts.join(", ") || "none"}`,
    `**Emails (${scan.emails.length})**: ${scan.emails.join(", ") || "none"}`,
    `**IP addresses (${scan.ipAddresses.length})**: ${scan.ipAddresses.join(", ") || "none"}`,
    `**Identifiers not in the Oracle catalog (${Object.keys(scan.identifiers).length} distinct)**\n${topEntries(scan.identifiers, 400)}`,
    `**String literals (${Object.keys(scan.strings).length} distinct)**\n${topEntries(scan.strings, 300)}`,
    `**Comments (${scan.comments.length})**\n${scan.comments.slice(0, 200).map((c) => `- ${c}`).join("\n")}`,
  ];
  return parts.join("\n\n");
}

function scanExamples(known: Set<string>): ScanResult {
  const data = JSON.parse(readFileSync(join(root, "samples", "topics", "examples.json"), "utf8")) as { examples: { code: string }[] };
  return mergeScans(...data.examples.map((e) => scanBml(e.code, known)));
}

function scanZip(known: Set<string>): { scan: ScanResult; metaText: string[] } {
  const zip = join(root, "samples", "universal_dev_bml_export.zip");
  mkdirSync(extractedDir, { recursive: true });
  execFileSync("tar", ["-xf", zip, "-C", extractedDir]);
  const files = listFiles(extractedDir);
  const bml = files.filter((f) => f.endsWith(".bml")).map((f) => scanBml(readFileSync(f, "utf8"), known));
  const metaText = files
    .filter((f) => f.endsWith("-meta.json"))
    .map((f) => {
      const m = JSON.parse(readFileSync(f, "utf8")) as Record<string, unknown>;
      return `- ${String(m.variableName)} | name="${String(m.name)}" | ${String(m.description)}`;
    });
  return { scan: mergeScans(...bml), metaText };
}

function scanTopics(known: Set<string>): ScanResult {
  const dir = join(root, "samples", "topics");
  const md = listFiles(dir).filter((f) => f.endsWith(".md"));
  return mergeScans(...md.map((f) => scanBml(readFileSync(f, "utf8"), known)));
}

function main(): void {
  if (!existsSync(join(root, "samples"))) throw new Error("samples/ folder not found");
  mkdirSync(reportDir, { recursive: true });
  const known = knownOracleNames();
  const zip = scanZip(known);
  writeFileSync(join(reportDir, "zip-candidates.md"), `# Zip candidates\n\n${renderSection("Scripts", zip.scan, `**Meta files**\n${zip.metaText.join("\n")}`)}\n`, "utf8");
  writeFileSync(join(reportDir, "examples-candidates.md"), `# examples.json candidates\n\n${renderSection("Examples", scanExamples(known))}\n`, "utf8");
  writeFileSync(join(reportDir, "topics-candidates.md"), `# topics/*.md candidates\n\n${renderSection("Topics", scanTopics(known))}\n`, "utf8");
  console.log(`scan: reports written to ${reportDir}`);
}

try {
  main();
} catch (error) {
  console.error("scan failed:", error);
  process.exitCode = 1;
}
