// Builds resources/examples.json, the example corpus that ships in the .vsix, from the client corpus in samples/.
// The output is anonymised and leak-checked (REVIEW.md B4); nothing is written when the leak check fails.
//
//   node scripts/redaction/build-examples.ts            build and write resources/examples.json
//   node scripts/redaction/build-examples.ts --check    build and leak-check only, write nothing
//
// Then run `node scripts/catalog/arity.ts` (arity data is derived from the corpus) and `npm test`.
// Banned terms come from scan-report/*-candidates.md (`node scripts/redaction/run-scan.ts`) and, when present,
// scan-report/banned-terms.txt (one customer name per line). Both are git-ignored; never put customer names in this file.

import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { termsFromReport } from "../check-vsix.ts";
import { BASE_PUBLIC_WORDS, anonymizeExamples, wordsOf } from "./anonymize-examples.ts";
import type { Example } from "./anonymize-examples.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const SOURCE = join(root, "samples", "topics", "examples.json");
const OUTPUT = join(root, "resources", "examples.json");
const REPORT_DIR = join(root, "scan-report");

function readText(path: string): string {
  return readFileSync(path, "utf8");
}

function markdownIn(dir: string): string[] {
  return existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith(".md")).map((f) => readText(join(dir, f))) : [];
}

function catalogNames(): Set<string> {
  const catalog = JSON.parse(readText(join(root, "resources", "catalog.json"))) as { functions: { name: string }[] };
  return new Set(catalog.functions.map((f) => f.name.toLowerCase().replace(/\[.*$/, "")));
}

/** Words that may stay in strings: Oracle's catalog text, the hand-written guides that ship anyway, SQL/HTTP/BML words. */
function publicWords(): Set<string> {
  const texts = [readText(join(root, "resources", "catalog.json")), ...markdownIn(join(root, "resources", "topics")), ...markdownIn(join(root, "resources", "ai"))];
  return new Set([...BASE_PUBLIC_WORDS, ...texts.flatMap(wordsOf)]);
}

function bannedTerms(): string[] {
  if (!existsSync(REPORT_DIR)) return [];
  const terms = readdirSync(REPORT_DIR)
    .filter((f) => f.endsWith("-candidates.md"))
    .flatMap((f) => termsFromReport(readText(join(REPORT_DIR, f))));
  const extra = join(REPORT_DIR, "banned-terms.txt");
  if (existsSync(extra)) terms.push(...readText(extra).split(/\r?\n/).map((t) => t.trim()).filter((t) => t !== "" && !t.startsWith("#")));
  return [...new Set(terms)];
}

function main(): number {
  const checkOnly = process.argv.includes("--check");
  if (!existsSync(SOURCE)) {
    console.error(`build-examples: ${SOURCE} not found. The client corpus lives only on the maintainer's machine.`);
    return 1;
  }
  const banned = bannedTerms();
  if (banned.length === 0) console.warn("build-examples: no scan-report terms found; run scripts/redaction/run-scan.ts for a stronger leak check.");
  const source = JSON.parse(readText(SOURCE)) as { examples: Example[] };
  const result = anonymizeExamples(source.examples, { keepNames: catalogNames(), publicWords: publicWords(), bannedTerms: banned });

  console.log(
    `build-examples: ${result.examples.length} examples, ${result.stats.identifiers} names and ${result.stats.words} string words replaced, ` +
      `${result.stats.comments} comments removed, ${banned.length} banned terms checked, ${result.leaks.length} leaks`,
  );
  if (result.leaks.length > 0) {
    // Print where, not what: the terms are customer data. Inspect locally with --check and a debugger if needed.
    const byExample = new Map<number, number>();
    for (const leak of result.leaks) byExample.set(leak.example, (byExample.get(leak.example) ?? 0) + 1);
    for (const [index, count] of [...byExample].slice(0, 20)) console.error(`  example #${index}: ${count} leaked term(s)`);
    console.error("build-examples: leak check failed; resources/examples.json was not changed.");
    return 1;
  }
  if (checkOnly) return 0;
  const output = {
    version: 2,
    builtAt: new Date().toISOString(),
    source: "Anonymised by scripts/redaction/build-examples.ts: names, string words and comments replaced; leak-checked.",
    examples: result.examples,
  };
  writeFileSync(OUTPUT, `${JSON.stringify(output, null, 2)}\n`);
  console.log(`build-examples: wrote ${OUTPUT}`);
  return 0;
}

if (process.argv[1] !== undefined && fileURLToPath(import.meta.url) === process.argv[1]) process.exitCode = main();
