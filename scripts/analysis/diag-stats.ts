// One-off: how noisy are the diagnostics on real code? Run: node scripts/analysis/diag-stats.ts
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { createCatalog } from "../../src/shared/catalog.ts";
import type { RawCatalog } from "../../src/shared/catalog.ts";
import { diagnose } from "../../src/shared/diagnostics-engine.ts";
import { DEFAULT_OPTIONS } from "../../src/shared/options.ts";
import { WorkspaceIndex } from "../../src/shared/workspace-index.ts";

const load = (p: string) => JSON.parse(readFileSync(p, "utf8"));
const catalog = createCatalog(load("resources/catalog.json") as RawCatalog, load("resources/arity-observed.json"));
const list = (dir: string): string[] => readdirSync(dir).flatMap((n) => (statSync(join(dir, n)).isDirectory() ? list(join(dir, n)) : [join(dir, n)]));

const index = new WorkspaceIndex();
for (const f of list("test/fixtures/zip")) index.upsertFile(f, readFileSync(f, "utf8"));
const counts = new Map<string, number>();
const samples = new Map<string, string>();
for (const e of index.entries()) {
  for (const d of diagnose({ path: e.codePath, index, catalog, options: DEFAULT_OPTIONS })) {
    counts.set(d.code, (counts.get(d.code) ?? 0) + 1);
    if (!samples.has(d.code)) samples.set(d.code, `${e.location.varName}: ${d.message}`);
  }
}
console.log("fixtures:", Object.fromEntries(counts));
for (const [code, sample] of samples) console.log(" ", code, "->", sample);

const unknown = new Map<string, number>();
const ex = new WorkspaceIndex();
(load("resources/examples.json").examples as { code: string }[]).forEach((e, i) => ex.upsertFile(`/ex/${i}.bml`, e.code));
for (let i = 0; i < ex.roots().length * 0 + 959; i++) {
  for (const d of diagnose({ path: `/ex/${i}.bml`, index: ex, catalog, options: DEFAULT_OPTIONS })) {
    if (d.code === "unknown-function") unknown.set(d.message, (unknown.get(d.message) ?? 0) + 1);
  }
}
console.log("examples unknown functions:", Object.fromEntries([...unknown].sort((a, b) => b[1] - a[1]).slice(0, 25)));
