// Produces a REDACTED PROPOSAL of the sample zip in scan-report/redacted-proposal (git-ignored).
// A human reviews it; only then is it copied to test/fixtures/zip. Run after run-scan.ts:
//   node scripts/redaction/run-redact.ts
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { createRedactor } from "./redact.ts";
import { scanBml } from "./scan.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const sourceDir = join(root, "scan-report", "zip");
const outDir = join(root, "scan-report", "redacted-proposal");

/** Oracle base-reference-application and sample-integration scripts: kept verbatim. */
const BASE_SCRIPTS = new Set([
  "currentStep", "defaultLineRequestDate", "hasRecurringPricing", "orderDate", "orderedBy", "priceExpirationDate",
  "priceWithinPolicy", "taxExempt", "transactionCurrency", "transactionStatus", "version",
  "oRCL_INT_GetIntegrationDetails", "oRCL_INT_GetTemplateLocation", "oRCL_INT_GetTemplates",
]);

const EXTRA_KEEP = ["string", "integer", "float", "boolean", "date", "json", "jsonarray", "dict", "transactionline", "bmql", "isnull"];

function keepNames(): Set<string> {
  const catalog = JSON.parse(readFileSync(join(root, "resources", "catalog.json"), "utf8")) as { functions: { name: string }[] };
  const names = new Set(catalog.functions.map((f) => f.name.toLowerCase().replace(/\[.*$/, "")));
  for (const n of EXTRA_KEEP) names.add(n);
  for (const n of BASE_SCRIPTS) names.add(n.toLowerCase());
  return names;
}

/** Words that appear in Oracle's public docs, the base scripts or the already-anonymized examples: never a leak. */
function publicVocabulary(): Set<string> {
  const texts = [
    readFileSync(join(root, "resources", "catalog.json"), "utf8"),
    readFileSync(join(root, "samples", "topics", "examples.json"), "utf8"),
    ...listFiles(join(root, "samples", "topics")).filter((f) => f.endsWith(".md")).map((f) => readFileSync(f, "utf8")),
    ...listFiles(sourceDir)
      .filter((f) => BASE_SCRIPTS.has(dirname(f).split(/[\\/]/).pop() ?? ""))
      .map((f) => readFileSync(f, "utf8")),
  ];
  const words = new Set<string>();
  for (const text of texts) for (const w of text.split(/[^A-Za-z0-9_]+/)) words.add(w.toLowerCase());
  return words;
}

function listFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const full = join(dir, entry);
    return statSync(full).isDirectory() ? listFiles(full) : [full];
  });
}

function main(): void {
  if (!existsSync(sourceDir)) throw new Error("Run scripts/redaction/run-scan.ts first (it extracts the zip).");
  rmSync(outDir, { recursive: true, force: true });
  const redactor = createRedactor({ keepNames: keepNames() });
  const outputs: string[] = [];

  const scriptFiles = listFiles(sourceDir).filter((f) => f.endsWith(".bml"));
  for (const bmlPath of scriptFiles) {
    const scriptDir = dirname(bmlPath);
    const varName = scriptDir.split(/[\\/]/).pop() ?? "";
    const metaPath = join(scriptDir, `${varName}-meta.json`);
    const parentRel = relative(sourceDir, dirname(scriptDir));
    const isBase = BASE_SCRIPTS.has(varName);
    const newVar = isBase ? varName : redactor.mapIdentifier(varName);
    const targetDir = join(outDir, parentRel, newVar);
    mkdirSync(targetDir, { recursive: true });

    const code = readFileSync(bmlPath, "utf8");
    const meta = JSON.parse(readFileSync(metaPath, "utf8")) as Record<string, unknown>;
    const newCode = isBase ? code : redactor.redactBml(code);
    const newMeta = isBase ? meta : redactor.redactMeta(meta);
    writeFileSync(join(targetDir, `${newVar}.bml`), newCode, "utf8");
    writeFileSync(join(targetDir, `${newVar}-meta.json`), `${JSON.stringify(newMeta, null, 2)}\n`, "utf8");
    outputs.push(newCode, JSON.stringify(newMeta));
  }

  const combined = outputs.join("\n");
  const vocabulary = publicVocabulary();
  const leaks = redactor.findLeaks(combined).filter((w) => !vocabulary.has(w.toLowerCase()));
  const residual = scanBml(combined);
  writeFileSync(join(outDir, "..", "redaction-mapping.json"), JSON.stringify(redactor.mappings(), null, 2), "utf8");
  console.log(`redact: ${scriptFiles.length} scripts written to ${outDir}`);
  console.log(`redact: URLs=${residual.urls.length} emails=${residual.emails.length} hosts=${residual.hosts.length}`);
  console.log(`redact: possible leaks (${leaks.length}): ${leaks.slice(0, 80).join(", ")}`);
  void cpSync;
}

try {
  main();
} catch (error) {
  console.error("redact failed:", error);
  process.exitCode = 1;
}
