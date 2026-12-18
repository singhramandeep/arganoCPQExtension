import { test } from "node:test";
import assert from "node:assert/strict";
import { buildDataTablesFile } from "../../src/shared/data-tables.ts";
import { activeBmlPathOf, environmentLabel, lineOfKeyValue, workspaceSymbols, WORKSPACE_SYMBOL_LIMIT } from "../../src/shared/features/workspace-symbols.ts";
import { WorkspaceIndex } from "../../src/shared/workspace-index.ts";
import { commercePath, metaJson, utilPath } from "../helpers/script.ts";

const DEV = "/ws/acme/dev";
const TEST = "/ws/acme/test";

function attribute(name: string) {
  return { label: name, description: "", userDefault: null, variableName: name, type: "String", usageType: null, dateModified: null };
}

function attributesJson(process: string, header: string[], line: string[]): string {
  return JSON.stringify(
    {
      processVarName: process,
      transactionVarName: "transaction",
      transactionLineVarName: "transactionLine",
      transaction: header.map(attribute),
      transactionLine: line.map(attribute),
    },
    null,
    2,
  );
}

function tablesJson(names: string[], columns: Record<string, string[]> = {}): string {
  const fields = new Map(Object.entries(columns).map(([table, cols]) => [table, cols.map((name) => ({ name, type: "String" }))]));
  return JSON.stringify(
    buildDataTablesFile("dev", names.map((name) => ({ name })), fields, "2026-12-18T00:00:00.000Z"),
    null,
    2,
  );
}

function indexWith(setup: (index: WorkspaceIndex) => void): WorkspaceIndex {
  const index = new WorkspaceIndex();
  setup(index);
  return index;
}

test("environmentLabel shows the customer and the environment folder", () => {
  assert.equal(environmentLabel(DEV), "acme / dev");
  assert.equal(environmentLabel("/ws/solo"), "ws / solo");
});

test("activeBmlPathOf keeps only .bml paths, case-insensitively, and nothing when no file is active", () => {
  assert.equal(activeBmlPathOf(utilPath("calc")), utilPath("calc"));
  assert.equal(activeBmlPathOf("C:/ws/ACME/DEV/CALC.BML"), "C:/ws/ACME/DEV/CALC.BML");
  assert.equal(activeBmlPathOf(`${DEV}/metadata/dataTables.json`), null);
  assert.equal(activeBmlPathOf(undefined), null);
});

test("lineOfKeyValue returns the zero-based line of the first matching key and value", () => {
  const text = '{\n  "tables": [\n    {\n      "name": "price_table"\n    }\n  ]\n}';
  assert.equal(lineOfKeyValue(text, "name", "price_table"), 3);
  assert.equal(lineOfKeyValue(text, "name", "missing"), 0);
});

test("lineOfKeyValue prefers the shallowest match, so a column with the same name does not win", () => {
  const text = [
    "{",
    '  "tables": [',
    "    {",
    '      "name": "alpha",',
    '      "columns": [',
    "        {",
    '          "name": "beta"',
    "        }",
    "      ]",
    "    },",
    "    {",
    '      "name": "beta"',
    "    }",
    "  ]",
    "}",
  ].join("\n");
  assert.equal(lineOfKeyValue(text, "name", "beta"), 11);
});

test("a library is listed by its meta variable name, opens its .bml at line 0, and shows its environment", () => {
  const index = indexWith((i) => {
    i.upsertFile(utilPath("fmtPrice"), "return 1;");
    i.upsertFile(utilPath("fmtPrice").replace(/\.bml$/, "-meta.json"), metaJson("fmtPrice", { variableName: "formatPrice" }));
  });
  const [item] = workspaceSymbols(index, { query: "formatprice" });
  assert.deepEqual(
    { name: item.name, kind: item.kind, container: item.container, path: item.path, line: item.line },
    { name: "formatPrice", kind: "library", container: "acme / dev", path: utilPath("fmtPrice"), line: 0 },
  );
});

test("a library with a meta file but no code is not listed, because there is nothing to open", () => {
  const index = indexWith((i) => i.upsertFile(utilPath("ghost").replace(/\.bml$/, "-meta.json"), metaJson("ghost")));
  assert.deepEqual(workspaceSymbols(index, { query: "ghost" }), []);
});

test("an unsaved edit does not rename a library, but the library still appears under its file name", () => {
  const index = indexWith((i) => i.upsertFile(utilPath("calc"), "return 2;"));
  const [item] = workspaceSymbols(index, { query: "calc" });
  assert.equal(item.name, "calc");
});

test("the query matches any part of the name, ignoring case", () => {
  const index = indexWith((i) => {
    i.upsertFile(utilPath("setModelPrice"), "return 1;");
    i.upsertFile(utilPath("other"), "return 1;");
  });
  assert.deepEqual(workspaceSymbols(index, { query: "MODELPRICE" }).map((s) => s.name), ["setModelPrice"]);
  assert.equal(workspaceSymbols(index, { query: "" }).length, 2);
});

test("commerce libraries and the attributes and data tables of every environment are found", () => {
  const index = indexWith((i) => {
    i.upsertFile(commercePath("pricing"), "return 1;");
    i.upsertFile(`${DEV}/metadata/oraclecpqo/attributes.json`, attributesJson("oraclecpqo", ["holdCode_t"], []));
    i.upsertFile(`${DEV}/metadata/dataTables.json`, tablesJson(["price_table"]));
    i.upsertFile(`${TEST}/metadata/dataTables.json`, tablesJson(["price_table"]));
  });
  const kinds = workspaceSymbols(index, { query: "" }).map((s) => `${s.kind}:${s.name}@${s.container}`).sort();
  assert.deepEqual(kinds, [
    "attribute:holdCode_t@acme / dev",
    "dataTable:price_table@acme / dev",
    "dataTable:price_table@acme / test",
    "library:pricing@acme / dev",
  ]);
});

test("a shared attribute gives one result per process, each opening that process's attributes.json", () => {
  const index = indexWith((i) => {
    i.upsertFile(`${DEV}/metadata/oraclecpqo/attributes.json`, attributesJson("oraclecpqo", ["netPrice_t"], []));
    i.upsertFile(`${DEV}/metadata/quoteProc/attributes.json`, attributesJson("quoteProc", ["netPrice_t"], []));
  });
  const results = workspaceSymbols(index, { query: "netPrice_t" });
  assert.deepEqual(
    results.map((r) => [r.process, r.path]),
    [
      ["oraclecpqo", `${DEV}/metadata/oraclecpqo/attributes.json`],
      ["quoteProc", `${DEV}/metadata/quoteProc/attributes.json`],
    ],
  );
});

test("an attribute or data table opens its file at the line of its entry", () => {
  const attrs = attributesJson("oraclecpqo", ["first_t", "holdCode_t"], []);
  const tables = tablesJson(["alpha_table", "beta_table"]);
  const index = indexWith((i) => {
    i.upsertFile(`${DEV}/metadata/oraclecpqo/attributes.json`, attrs);
    i.upsertFile(`${DEV}/metadata/dataTables.json`, tables);
  });
  const attr = workspaceSymbols(index, { query: "holdCode_t" })[0];
  assert.equal(attr.line, attrs.split("\n").findIndex((l) => l.includes('"variableName": "holdCode_t"')));
  const table = workspaceSymbols(index, { query: "beta_table" })[0];
  assert.equal(table.line, tables.split("\n").findIndex((l) => l.includes('"name": "beta_table"')));
});

test("results from the active file's environment come first", () => {
  const index = indexWith((i) => {
    i.upsertFile(`${TEST}/developerTools/bmlLibrary/zeta/zeta.bml`, "return 1;");
    i.upsertFile(utilPath("alpha"), "return 1;");
  });
  const names = workspaceSymbols(index, { query: "", activePath: utilPath("alpha") }).map((s) => `${s.container}:${s.name}`);
  assert.deepEqual(names, ["acme / dev:alpha", "acme / test:zeta"]);
});

test("results are capped at 200 and the cap is exported", () => {
  assert.equal(WORKSPACE_SYMBOL_LIMIT, 200);
  const index = indexWith((i) => {
    for (let n = 0; n < 250; n++) i.upsertFile(utilPath(`lib${String(n).padStart(3, "0")}`), "return 1;");
  });
  assert.equal(workspaceSymbols(index, { query: "lib" }).length, 200);
  assert.equal(workspaceSymbols(index, { query: "lib", limit: 5 }).length, 5);
});
