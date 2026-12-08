// Build-time: observes argument counts of direct calls in real scripts. Run: node scripts/catalog/arity.ts
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { directCalls } from "../../src/shared/analysis.ts";
import { parse } from "../../src/shared/parser.ts";
import type { ObservedArity } from "../../src/shared/catalog.ts";

export function observeArity(sources: readonly string[], onlyNames?: ReadonlySet<string>): ObservedArity {
  const observed: ObservedArity = {};
  for (const source of sources) {
    for (const call of directCalls(parse(source).program)) {
      const key = call.name.toLowerCase();
      if (onlyNames !== undefined && !onlyNames.has(key)) continue;
      const seen = observed[key];
      if (seen === undefined) observed[key] = { min: call.argCount, max: call.argCount, count: 1 };
      else {
        seen.min = Math.min(seen.min, call.argCount);
        seen.max = Math.max(seen.max, call.argCount);
        seen.count++;
      }
    }
  }
  return Object.fromEntries(Object.entries(observed).sort(([a], [b]) => a.localeCompare(b)));
}

export function loadObservedArity(root: string): ObservedArity {
  const catalog = JSON.parse(readFileSync(join(root, "resources", "catalog.json"), "utf8")) as { functions: { name: string }[] };
  const examples = JSON.parse(readFileSync(join(root, "resources", "examples.json"), "utf8")) as { examples: { code: string }[] };
  const names = new Set(catalog.functions.map((f) => f.name.toLowerCase()));
  return observeArity(examples.examples.map((e) => e.code), names);
}

const isMain = process.argv[1] !== undefined && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
  const observed = loadObservedArity(root);
  writeFileSync(join(root, "resources", "arity-observed.json"), `${JSON.stringify(observed, null, 1)}\n`, "utf8");
  console.log(`arity: ${Object.keys(observed).length} functions observed`);
}
