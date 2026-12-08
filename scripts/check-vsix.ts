// Verifies a built .vsix contains only runtime files and no customer data.
// Run: node scripts/check-vsix.ts [path-to.vsix]   (defaults to the newest *.vsix in the project root)
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const FORBIDDEN_PREFIXES = ["extension/samples/", "extension/src/", "extension/test/", "extension/scripts/", "extension/scan-report/", "extension/node_modules/", "extension/docs/"];
const REQUIRED = ["extension/package.json", "extension/dist/client.cjs", "extension/dist/server.cjs", "extension/resources/catalog.json", "extension/resources/examples.json", "extension/resources/arity-observed.json", "extension/resources/guide/user-guide.md", "extension/resources/ai/bml.instructions.md", "extension/resources/ai/INDEX.md"];

export function findForbiddenEntries(entries: readonly string[]): string[] {
  return entries.filter((e) => FORBIDDEN_PREFIXES.some((p) => e.startsWith(p)) || e.endsWith(".map") || e.endsWith(".zip"));
}

export function findMissingEntries(entries: readonly string[]): string[] {
  return REQUIRED.filter((r) => !entries.includes(r));
}

export function findLeakedTerms(files: ReadonlyMap<string, string>, terms: readonly string[]): { file: string; term: string }[] {
  const leaks: { file: string; term: string }[] = [];
  for (const [file, text] of files) {
    for (const term of terms) if (text.includes(term)) leaks.push({ file, term });
  }
  return leaks;
}

function listFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? listFiles(full) : [full];
  });
}

const SAFE_HOSTS = /(^|\.)(example\.com|oracle\.com|oraclecloud\.com|bigmachines\.com)$/;

/** Customer terms found in the local scan report: host names, e-mail addresses and the leading label of each host. */
export function termsFromReport(report: string): string[] {
  const terms = new Set<string>();
  for (const line of report.split(/\r?\n/)) {
    const hosts = /^\*\*Hosts \(\d+\)\*\*: (.*)$/.exec(line)?.[1];
    const emails = /^\*\*Emails \(\d+\)\*\*: (.*)$/.exec(line)?.[1];
    for (const host of (hosts ?? "").split(",").map((h) => h.trim()).filter((h) => h !== "" && h !== "none")) {
      if (host.endsWith("example.com")) continue;
      terms.add(host);
      terms.add(host.split(".")[0]);
    }
    for (const email of (emails ?? "").split(",").map((e) => e.trim()).filter((e) => e.includes("@"))) {
      terms.add(email);
      terms.add(email.split("@")[0]);
      const domain = email.split("@")[1];
      if (!SAFE_HOSTS.test(domain)) terms.add(domain.split(".")[0]);
    }
  }
  return [...terms].filter((t) => t.length >= 5);
}

/** Terms that must never ship, read from the (git-ignored) scan report of the unredacted samples when it exists. */
function customerTerms(root: string): string[] {
  const reportDir = join(root, "scan-report");
  if (!existsSync(reportDir)) {
    console.warn("check-vsix: scan-report/ not found, skipping the customer-term scan");
    return [];
  }
  const reports = readdirSync(reportDir).filter((f) => f.endsWith("-candidates.md"));
  return [...new Set(reports.flatMap((f) => termsFromReport(readFileSync(join(reportDir, f), "utf8"))))];
}

function newestVsix(root: string): string {
  const files = readdirSync(root).filter((f) => f.endsWith(".vsix")).sort((a, b) => statSync(join(root, b)).mtimeMs - statSync(join(root, a)).mtimeMs);
  if (files.length === 0) throw new Error("no .vsix file found; run `npm run package` first");
  return join(root, files[0]);
}

function main(): number {
  const root = join(dirname(fileURLToPath(import.meta.url)), "..");
  const vsix = process.argv[2] ?? newestVsix(root);
  const temp = mkdtempSync(join(tmpdir(), "vsix-check-"));
  try {
    execFileSync("tar", ["-xf", vsix, "-C", temp]);
    const files = listFiles(temp).map((f) => relative(temp, f).replace(/\\/g, "/"));
    const forbidden = findForbiddenEntries(files);
    const missing = findMissingEntries(files);
    const contents = new Map(files.filter((f) => /\.(json|md|cjs|js|txt)$/.test(f)).map((f) => [f, readFileSync(join(temp, f), "utf8")]));
    const leaks = findLeakedTerms(contents, customerTerms(root));
    for (const f of forbidden) console.error(`forbidden file in package: ${f}`);
    for (const f of missing) console.error(`missing from package: ${f}`);
    for (const l of leaks) console.error(`possible customer data in ${l.file}: "${l.term}"`);
    console.log(`check-vsix: ${files.length} files, ${forbidden.length} forbidden, ${missing.length} missing, ${leaks.length} possible leaks`);
    return forbidden.length + missing.length + leaks.length === 0 ? 0 : 1;
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

if (process.argv[1] !== undefined && fileURLToPath(import.meta.url) === process.argv[1]) process.exitCode = main();
