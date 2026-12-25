// The hover on a name that a script cannot know: what it says, what it links to, and that it agrees with the warning.
import { test } from "node:test";
import assert from "node:assert/strict";
import { diagnose } from "../../src/shared/diagnostics-engine.ts";
import { HOVER_COMMANDS } from "../../src/shared/features/hover-commands.ts";
import { hoverAt } from "../../src/shared/features/hover.ts";
import { DEFAULT_OPTIONS } from "../../src/shared/options.ts";
import { createScriptContext } from "../../src/shared/script-context.ts";
import type { ScriptContext } from "../../src/shared/script-context.ts";
import { catalog, commercePath, buildIndex, metaJson, ROOT, utilPath } from "../helpers/script.ts";

const COMMERCE = commercePath("calc");
const UTIL = utilPath("helper");
const LOOSE = `${ROOT}/notes/loose.bml`;

const attribute = (variableName: string) => ({ variableName, label: "", description: "", userDefault: null, type: "Text", usageType: "General", dateModified: null });
const ATTRIBUTES = JSON.stringify({
  processVarName: "proc",
  transactionVarName: "transaction",
  transactionLineVarName: "transactionLine",
  transaction: [attribute("netPrice_t")],
  transactionLine: [attribute("netPrice_l")],
});

interface Setup {
  path?: string;
  /** Fields of the Meta file; null means that there is none. */
  meta?: Record<string, unknown> | null;
  fetched?: boolean;
  selected?: string[];
}

function contextFor(code: string, { path = COMMERCE, meta = {}, fetched = true, selected }: Setup): ScriptContext {
  const index = buildIndex([{ path, code, ...(meta === null || path === LOOSE ? {} : { meta: metaJson("script", meta) }) }]);
  index.setMarkerDirs([ROOT]);
  if (fetched) index.upsertFile(`${ROOT}/metadata/proc/attributes.json`, ATTRIBUTES);
  if (selected !== undefined) index.setSelections(new Map([[ROOT.toLowerCase(), new Set(selected)]]));
  const ctx = createScriptContext({ path, index, catalog, options: DEFAULT_OPTIONS });
  assert.ok(ctx !== undefined);
  return ctx;
}

const hover = (code: string, word: string, setup: Setup = {}): string => hoverAt(contextFor(code, setup), code.indexOf(word) + 1)?.markdown ?? "";

function links(markdown: string): { text: string; command: string; args: unknown[] }[] {
  return [...markdown.matchAll(/\[([^\]]+)\]\(command:([\w.]+)\?([^)]*)\)/g)].map(([, text, command, args]) => ({ text, command, args: JSON.parse(decodeURIComponent(args)) as unknown[] }));
}

const FETCH_LINK = { text: "Fetch Commerce Attributes", command: "argano.bml.fetchCommerceAttributes", args: [{ scriptPath: COMMERCE }] };

test("a Commerce library says that the name is not in the attributes, and what to do", () => {
  const md = hover("return netPrise_t;\n", "netPrise_t");
  assert.match(md, /\(not found\) netPrise_t/);
  assert.match(md, /not in the saved attributes of process `proc`/);
  assert.match(md, /Check the spelling, or fetch the attributes again/);
  assert.doesNotMatch(md, /local variable/);
});

test("the link fetches for the environment of the script, and VS Code trusts it", () => {
  for (const fetched of [true, false]) assert.deepEqual(links(hover("return netPrise_t;\n", "netPrise_t", { fetched })), [FETCH_LINK]);
  assert.ok(HOVER_COMMANDS.includes(FETCH_LINK.command));
});

test("when the attributes were never fetched, the hover says that and does not call the name wrong", () => {
  const md = hover("return netPrice_t;\n", "netPrice_t", { fetched: false });
  assert.match(md, /attributes of process `proc` were never fetched/);
  assert.doesNotMatch(md, /not found|spelling|local variable/);
});

test("a process that is not selected is named as the reason, without a fetch link that would not help", () => {
  const md = hover("return netPrice_t;\n", "netPrice_t", { selected: ["other"] });
  assert.match(md, /process `proc` is not selected/);
  assert.doesNotMatch(md, /not found|never fetched|command:/);
});

test("a Util library says that the name is not a parameter and that it cannot read quote attributes", () => {
  for (const name of ["prise", "netPrice_t"]) {
    const md = hover(`return ${name};\n`, name, { path: UTIL });
    assert.match(md, new RegExp(`\\(not found\\) ${name}`));
    assert.match(md, /not a parameter/);
    assert.match(md, /Util library cannot read quote attributes/);
    assert.doesNotMatch(md, /command:/);
  }
});

test("a script without a Meta file says that nothing declares its parameters", () => {
  for (const path of [UTIL, COMMERCE]) assert.match(hover("return prise;\n", "prise", { path, meta: null }), /no Meta file that can be read/);
});

test("a Loose script says to assign the name or to move the file", () => {
  const md = hover("return prise;\n", "prise", { path: LOOSE });
  assert.match(md, /\(not found\) prise/);
  assert.match(md, /Assign the name first, or move this file into a library folder/);
  assert.doesNotMatch(md, /command:/);
});

test("a Loose script shows a known attribute, and that it cannot read it from there", () => {
  const md = hover("return netPrice_t;\n", "netPrice_t", { path: LOOSE });
  assert.match(md, /Header attribute/);
  assert.match(md, /Assign the name first, or move this file into a library folder/);
  assert.doesNotMatch(md, /not found/);
});

test("a name that gets a value anywhere in the script is a local variable", () => {
  const scripts = ["total = 1;\nreturn total;\n", "x = total;\nif (x == 1) {\n  total = 2;\n}\n", 'for total in split("a,b", ",") {\n  print total;\n}\n'];
  for (const path of [COMMERCE, UTIL, LOOSE]) {
    for (const fetched of [true, false]) {
      for (const code of scripts) assert.match(hover(code, "total", { path, fetched }), /\(local variable\) total/);
    }
  }
  assert.match(hover("netPrice_t = 1;\nreturn netPrice_t;\n", "netPrice_t", { path: UTIL }), /\(local variable\)/, "a quote attribute means nothing in a Util library");
});

test("parameters, system names and constants are never called not found", () => {
  const meta = { parameters: [{ name: "price", type: "Float" }] };
  for (const path of [COMMERCE, UTIL]) assert.match(hover("return price;\n", "price", { path, meta }), /\(parameter\) price: Float/);
  const header = "// NAME: Helper\n// VARNAME: helper\n// PARAM: price (Float)\nreturn  price;\n";
  assert.match(hoverAt(contextFor(header, { path: UTIL, meta: null }), header.lastIndexOf("price") + 1)?.markdown ?? "", /\(parameter\) price: Float/);
  assert.match(hover("return _system_user_login;\n", "_system_user_login"), /provided by CPQ/);
  assert.match(hover("return BM_REASON_STATUS_PENDING;\n", "BM_REASON", {}), /BM\\?_REASON\\?_STATUS\\?_PENDING/);
  const lines = hover("for line in transactionLine {\n  x = line.netPrice_l;\n}\n", "transactionLine");
  assert.match(lines, /lines of the transaction/);
  assert.doesNotMatch(lines, /not found|local variable/);
});

test("an attribute that only the Meta file knows is an attribute, with a note when the saved attributes do not have it", () => {
  const meta = { mainDocAttributes: ["region_t"], subDocAttributes: [], systemAttributes: [] };
  const known = hover("return region_t;\n", "region_t", { meta });
  assert.match(known, /\(attribute\) region_t/);
  assert.match(known, /Declared in `mainDocAttributes`/);
  assert.match(known, /not in the saved attributes of process `proc`/);
  assert.deepEqual(links(known), [FETCH_LINK]);
  const unfetched = hover("return region_t;\n", "region_t", { meta, fetched: false });
  assert.match(unfetched, /Declared in `mainDocAttributes`/);
  assert.match(unfetched, /never fetched/);
});

test("the hover and the warning agree on every name", () => {
  const code = 'x = prise;\ny = late;\nlate = 1;\nprice = price;\nz = netPrice_t;\nr = region_t;\nu = _system_user_login;\nfor line in transactionLine {\n  y = line.netPrice_l;\n}\nn = BM_REASON_STATUS_PENDING;\n';
  const lists = { mainDocAttributes: ["region_t"], subDocAttributes: ["netPrice_l"], systemAttributes: [] };
  const setups: Setup[] = [COMMERCE, UTIL, LOOSE].flatMap((path) =>
    [true, false].flatMap((fetched) => [{ parameters: [{ name: "price", type: "Float" }], ...(path === COMMERCE ? lists : {}) }, null].map((meta) => ({ path, fetched, meta }))),
  );
  let checked = 0;
  for (const setup of setups) {
    const ctx = contextFor(code, setup);
    const reported = new Map(diagnose(ctx).filter((d) => d.code.startsWith("undefined-")).map((d) => [d.start, d.message]));
    for (const read of ["prise", "late", "netPrice_t", "region_t", "_system_user_login", "transactionLine", "BM_REASON_STATUS_PENDING"]) {
      const start = code.indexOf(read);
      const md = hoverAt(ctx, start + 1)?.markdown ?? "";
      const message = reported.get(start);
      const where = `${JSON.stringify(setup)} ${read}: ${message ?? "no warning"} / ${md}`;
      if (message === undefined) {
        // Without a Meta file the editor checks no names in a Commerce library, so its silence says nothing.
        if (setup.path !== COMMERCE || setup.meta !== null) assert.doesNotMatch(md, /not found/, where);
      } else if (message.includes("used before it is assigned")) assert.match(md, /local variable/, where);
      else if (message.includes("valid CPQ attribute")) assert.match(md, /Header attribute[\s\S]*Not yet declared/, where);
      else {
        assert.doesNotMatch(md, /local variable|provided by CPQ|Declared in/, where);
        assert.match(md, /not found|never fetched|move this file into a library folder/, where);
        checked++;
      }
    }
  }
  assert.ok(checked > 10, "expected names that the editor reports");
});
