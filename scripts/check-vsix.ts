// Verifies a built .vsix contains only runtime files and no customer data.
// Run: node scripts/check-vsix.ts [path-to.vsix]   (defaults to the newest *.vsix in the project root)
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { extractZip } from "../src/shared/zip.ts";

const FORBIDDEN_PREFIXES = ["extension/samples/", "extension/src/", "extension/test/", "extension/scripts/", "extension/scan-report/", "extension/node_modules/", "extension/docs/", "extension/service/", "extension/console/", "extension/specs/"];
const REQUIRED = ["extension/package.json", "extension/dist/client.cjs", "extension/dist/server.cjs", "extension/dist/mcp.cjs", "extension/dist/claude-hook.cjs", "extension/dist/assistant-write-hook.cjs", "extension/resources/catalog.json", "extension/resources/examples.json", "extension/resources/arity-observed.json", "extension/resources/password-words.json", "extension/resources/guide/contents.json", "extension/resources/guide/user-guide/settings.md", "extension/resources/ai/bml.instructions.md", "extension/resources/ai/INDEX.md"];

/** File types allowed under extension/resources/. Anything else (notes without an extension, archives, exports) is refused. */
const RESOURCE_TYPES = /\.(md|json|webp|svg)$/;

/** The pictures of the guides are most of the package. Crop or drop some before you raise this. */
const MAX_BYTES = 6_000_000;

export const isTooLarge = (bytes: number): boolean => bytes > MAX_BYTES;

export function findForbiddenEntries(entries: readonly string[]): string[] {
  return entries.filter(
    (e) =>
      FORBIDDEN_PREFIXES.some((p) => e.startsWith(p)) ||
      e.endsWith(".map") ||
      e.endsWith(".zip") ||
      (e.startsWith("extension/resources/") && !RESOURCE_TYPES.test(e)) ||
      (e.startsWith("extension/resources/topics/") && !e.endsWith(".md")),
  );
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
  // Read the .vsix (a zip) in memory with the project's own reader: no dependence on which `tar` is on PATH.
  const entries = extractZip(new Uint8Array(readFileSync(vsix)));
  const files = entries.map((e) => e.path);
  const { size } = statSync(vsix);
  const forbidden = findForbiddenEntries(files);
  const missing = findMissingEntries(files);
  const decoder = new TextDecoder();
  const contents = new Map(entries.filter((e) => /\.(json|md|cjs|js|txt)$/.test(e.path)).map((e) => [e.path, decoder.decode(e.data)]));
  const leaks = findLeakedTerms(contents, customerTerms(root));
  for (const f of forbidden) console.error(`forbidden file in package: ${f}`);
  for (const f of missing) console.error(`missing from package: ${f}`);
  for (const l of leaks) console.error(`possible customer data in ${l.file}: "${l.term}"`);
  if (isTooLarge(size)) console.error(`the package is larger than ${MAX_BYTES} bytes: ${size}`);
  console.log(`check-vsix: ${files.length} files, ${(size / 1_000_000).toFixed(1)} MB, ${forbidden.length} forbidden, ${missing.length} missing, ${leaks.length} possible leaks`);
  return forbidden.length + missing.length + leaks.length === 0 && !isTooLarge(size) ? 0 : 1;
}

if (process.argv[1] !== undefined && fileURLToPath(import.meta.url) === process.argv[1]) process.exitCode = main();
