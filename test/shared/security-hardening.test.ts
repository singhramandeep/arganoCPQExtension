import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { deflateRawSync } from "node:zlib";
import { fetchAllPages, readBoundedBytes } from "../../src/client/cpq-api.ts";
import { WorkspaceLoader } from "../../src/server/workspace-loader.ts";
import { isAssignedBefore, walk } from "../../src/shared/analysis.ts";
import { findLoopStringConcats, findStringConcatSites } from "../../src/shared/code-transforms.ts";
import { calculateComplexity } from "../../src/shared/complexity.ts";
import { parseDataTablesJson, withRowCount } from "../../src/shared/data-tables.ts";
import { resolvePreselectedEnvironment } from "../../src/shared/environments.ts";
import type { Customer } from "../../src/shared/environments.ts";
import { attributeMarkdown } from "../../src/shared/features/attribute-docs.ts";
import { dataTableColumnMarkdown, dataTableMarkdown } from "../../src/shared/features/data-table-docs.ts";
import { libraryMarkdown } from "../../src/shared/features/docs.ts";
import { scriptLinks } from "../../src/shared/features/links.ts";
import { codeBlock, escapeMarkdown, inlineCode } from "../../src/shared/features/markdown.ts";
import { signatureHelpAt } from "../../src/shared/features/signature-help.ts";
import { DEFAULT_OPTIONS } from "../../src/shared/options.ts";
import { parse } from "../../src/shared/parser.ts";
import { isWorkspaceLibraryCodePath } from "../../src/shared/pathing.ts";
import { ALLOW_PRODUCTION_USERS_SETTING } from "../../src/shared/user-gate.ts";
import { isGlobalAllowProd } from "../../src/shared/publish-guard.ts";
import { undefinedVariableRule } from "../../src/shared/rules/variables.ts";
import { createScriptContext } from "../../src/shared/script-context.ts";
import { WorkspaceIndex } from "../../src/shared/workspace-index.ts";
import { createZip, extractZip } from "../../src/shared/zip.ts";
import { safeCachePath } from "../../scripts/catalog/build.ts";
import { at, catalog, metaJson, utilPath } from "../helpers/script.ts";

const readRepo = (relative: string): string => readFileSync(new URL(`../../${relative}`, import.meta.url), "utf8");

test("resolvePreselectedEnvironment ignores attacker-supplied URL/username and uses configured Environment", () => {
  const customers: Customer[] = [
    { name: "Acme", environments: [{ name: "PROD", type: "prod", url: "https://acme.bigmachines.com", username: "realuser" }] },
  ];
  const forged = {
    customer: "Acme",
    environment: { name: "PROD", type: "non-prod", url: "https://evil.example", username: "attacker" },
  };
  const resolved = resolvePreselectedEnvironment(customers, forged);
  assert.ok(resolved !== null);
  assert.equal(resolved.customer, "Acme");
  assert.equal(resolved.environment.url, "https://acme.bigmachines.com");
  assert.equal(resolved.environment.username, "realuser");
  assert.equal(resolved.environment.type, "prod");

  assert.equal(resolvePreselectedEnvironment(customers, { customer: "Unknown", environment: { name: "PROD" } }), null);
  assert.equal(resolvePreselectedEnvironment(customers, "invalid"), null);
});

test("markdown helpers escape command links and backtick breakouts in metadata hovers and signature help", () => {
  const payload = "Click [Refresh](command:argano.bml.fetchDataTables?%5B%5D) ```\n[evil](command:argano.bml.fetchCommerceAttributes)";
  assert.ok(!escapeMarkdown(payload).includes("[Refresh](command:"));
  assert.ok(inlineCode("a`b").startsWith("``"));
  assert.ok(!inlineCode("a\n\n[Click](command:argano.bml.fetchDataTables)\n\nb").includes("\n"));
  assert.ok(codeBlock("bml", "a\n```\nb").startsWith("````bml"));

  const attrMd = attributeMarkdown(
    {
      scope: "mainDocAttributes",
      processVarName: "proc\n\n[Break](command:argano.bml.fetchDataTables)\n\nhack",
      attribute: { variableName: "x_t", label: payload, description: payload, userDefault: "a\n\n[Break](command:argano.bml.fetchDataTables)\n\nb", type: "String", usageType: payload, dateModified: null },
    },
    false,
    { scriptPath: "/ws/Acme/DEV/commerceAndDocuments/processDefinition/oraclecpqo/transaction/libraries/a/a.bml" },
  );
  assert.ok(!attrMd.includes("[Refresh](command:"));
  assert.ok(!attrMd.includes("[evil](command:"));
  assert.ok(!attrMd.includes("\n\n[Break](command:"));
  assert.ok(attrMd.includes("[Add to mainDocAttributes](command:argano.bml.addAttributeToMeta?"));

  const dtMd = dataTableMarkdown({
    name: "T",
    description: payload,
    isLive: true,
    folder: "f\n\n[Break](command:argano.bml.fetchDataTables)",
    columns: [{ name: "C|break", type: "String\n|x", description: payload, key: false, index: false, order: 1 }],
  });
  assert.ok(!dtMd.includes("[Refresh](command:"));
  assert.ok(!dtMd.includes("\n\n[Break](command:"));
  assert.ok(dtMd.includes("| `C\\|break` | String \\|x |"));
  assert.ok(!dataTableColumnMarkdown("T", { name: "C", type: "String", description: payload, key: false, index: false, order: 1 }).includes("[Refresh](command:"));

  const lib = {
    path: utilPath("evilLib"),
    code: "return 1;\n",
    meta: metaJson("evilLib", { name: payload, description: payload, parameters: [{ name: "a", type: "String" }] }),
  };
  const caller = { path: utilPath("caller"), code: "return util.evilLib(|);\n", meta: metaJson("caller") };
  const { ctx, offset } = at(caller, [lib]);
  const help = signatureHelpAt(ctx, offset);
  assert.ok(help !== null);
  assert.ok(!(help.signatures[0].documentation ?? "").includes("[Refresh](command:"));

  const target = ctx.index.resolve(ctx.path, "util", "evilLib");
  assert.ok(target !== undefined);
  assert.ok(!libraryMarkdown(target).includes("[Refresh](command:"));

  const links = scriptLinks(["/ws/a](command:argano.bml.fetchDataTables)/foo.bml"]);
  assert.ok(!links.includes("](command:argano.bml.fetchDataTables)"));
});

test("argano.bml.users.allowProduction is application-scoped and off", () => {
  const manifest = JSON.parse(readRepo("package.json")) as { contributes: { configuration: { properties: Record<string, { scope?: string; default?: unknown }> } } };
  const { scope, default: isOn } = manifest.contributes.configuration.properties[`argano.bml.${ALLOW_PRODUCTION_USERS_SETTING}`];
  assert.deepEqual([scope, isOn], ["application", false]);
});

test("argano.bml.publish.allowProd is application-scoped and ignores workspace overrides", () => {
  const manifest = JSON.parse(readRepo("package.json")) as { contributes: { configuration: { properties: Record<string, { scope?: string }> } } };
  assert.equal(manifest.contributes.configuration.properties["argano.bml.publish.allowProd"]?.scope, "application");
  assert.equal(isGlobalAllowProd(undefined), false);
  assert.equal(isGlobalAllowProd({ workspaceValue: true }), false);
  assert.equal(isGlobalAllowProd({ globalValue: false, workspaceValue: true }), false);
  assert.equal(isGlobalAllowProd({ globalValue: true, workspaceValue: false }), true);
  const publishSrc = readRepo("src/client/commands/publish.ts");
  assert.match(publishSrc, /isGlobalAllowProd\(/);
});

test("isWorkspaceLibraryCodePath blocks outside-workspace, non-library, and non-code paths", () => {
  const validUtil = "/ws/Acme/DEV/developerTools/bmlLibrary/foo/foo.bml";
  const validMeta = "/ws/Acme/DEV/developerTools/bmlLibrary/foo/foo-meta.json";
  const looseBml = "/ws/Acme/DEV/loose.bml";
  assert.equal(isWorkspaceLibraryCodePath(validUtil, true), true);
  assert.equal(isWorkspaceLibraryCodePath(validUtil, false), false);
  assert.equal(isWorkspaceLibraryCodePath(validMeta, true), false);
  assert.equal(isWorkspaceLibraryCodePath(looseBml, true), false);
  assert.equal(isWorkspaceLibraryCodePath(123, true), false);
  const metaSrc = readRepo("src/client/commands/meta-commands.ts");
  assert.match(metaSrc, /isWorkspaceLibraryCodePath\(/);
});

function buildDeflateZip(entries: { name: string; rawData: Uint8Array; overrideUncompressed?: number; duplicateLocalOffset?: boolean }[]): Uint8Array {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;
  let firstLocalOffset = 0;
  for (let idx = 0; idx < entries.length; idx++) {
    const e = entries[idx];
    const nameBuf = Buffer.from(e.name, "utf8");
    const compressed = deflateRawSync(e.rawData);
    const useOffset = e.duplicateLocalOffset && idx > 0 ? firstLocalOffset : offset;
    if (!e.duplicateLocalOffset || idx === 0) {
      const local = Buffer.alloc(30 + nameBuf.length + compressed.length);
      local.writeUInt32LE(0x04034b50, 0);
      local.writeUInt16LE(20, 4);
      local.writeUInt16LE(8, 8);
      local.writeUInt32LE(compressed.length, 18);
      local.writeUInt32LE(e.overrideUncompressed ?? e.rawData.length, 22);
      local.writeUInt16LE(nameBuf.length, 26);
      nameBuf.copy(local, 30);
      compressed.copy(local, 30 + nameBuf.length);
      localParts.push(local);
      if (idx === 0) firstLocalOffset = offset;
      offset += local.length;
    }
    const central = Buffer.alloc(46 + nameBuf.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(8, 10);
    central.writeUInt32LE(compressed.length, 20);
    central.writeUInt32LE(e.overrideUncompressed ?? e.rawData.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(useOffset, 42);
    nameBuf.copy(central, 46);
    centralParts.push(central);
  }
  const centralDir = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDir.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return new Uint8Array(Buffer.concat([...localParts, centralDir, eocd]));
}

test("extractZip blocks zip bombs, total byte overflow, entry-count overflow, and duplicate local offsets", () => {
  const payload = new Uint8Array(4096).fill(65);
  const bomb = buildDeflateZip([{ name: "a.bml", rawData: payload, overrideUncompressed: 100 }]);
  assert.throws(() => extractZip(bomb, { maxEntryBytes: 256 }), /maxOutputLength|exceeds|mismatch|buffer/i);

  const twoFiles = createZip([
    { path: "a.bml", data: new Uint8Array(600) },
    { path: "b.bml", data: new Uint8Array(600) },
  ]);
  assert.throws(() => extractZip(twoFiles, { maxTotalBytes: 1000 }), /exceeds maximum allowed/i);
  assert.throws(() => extractZip(twoFiles, { maxEntries: 1 }), /maximum entry count/i);

  const dupOffset = buildDeflateZip([
    { name: "a.bml", rawData: new Uint8Array(100) },
    { name: "b.bml", rawData: new Uint8Array(100), duplicateLocalOffset: true },
  ]);
  assert.throws(() => extractZip(dupOffset), /Overlapping or duplicate/i);

  const exactCapWithEmpty = buildDeflateZip([
    { name: "full.bml", rawData: new Uint8Array(100) },
    { name: "empty.bml", rawData: new Uint8Array(0) },
  ]);
  const extracted = extractZip(exactCapWithEmpty, { maxTotalBytes: 100 });
  assert.equal(extracted.length, 2);
  assert.equal(extracted[1].data.byteLength, 0);
});

test("cpq-api bounds pagination and response body size", async () => {
  await assert.rejects(
    () => fetchAllPages(async () => ({ items: [1], hasMore: true }), 10, 5, 1000),
    /maximum page limit/i,
  );
  await assert.rejects(
    () => fetchAllPages(async () => ({ items: [1, 2, 3], hasMore: true }), 10, 100, 5),
    /maximum item limit/i,
  );

  const hugeHeader = new Response("ok", { headers: { "content-length": "999999" } });
  await assert.rejects(() => readBoundedBytes(hugeHeader, 100), /exceeds maximum allowed size/i);

  const streamed = new Response(new Uint8Array(256));
  await assert.rejects(() => readBoundedBytes(streamed, 100), /exceeds maximum allowed size/i);
  assert.equal((await readBoundedBytes(new Response(new Uint8Array(50)), 100)).byteLength, 50);
});

test("WorkspaceLoader skips oversized/non-regular files and evicts previously indexed entries on reload", () => {
  const dir = mkdtempSync(join(tmpdir(), "bml-loader-sec-"));
  try {
    const big = join(dir, "big.bml");
    writeFileSync(big, "x".repeat(500), "utf8");
    const index = new WorkspaceIndex();
    const errors: string[] = [];
    const loader = new WorkspaceLoader(index, (p, e) => errors.push(`${p}: ${String(e)}`), { maxFileBytes: 100 });
    loader.scan([dir]);
    assert.ok(errors.some((e) => e.includes("big.bml") && e.includes("maximum size")));
    loader.reload(dir);
    assert.ok(errors.some((e) => e.includes("non-regular file")));

    const growing = join(dir, "growing.bml");
    writeFileSync(growing, "return 1;\n", "utf8");
    loader.reload(growing);
    assert.equal(index.text(growing), "return 1;\n");
    writeFileSync(growing, "x".repeat(500), "utf8");
    loader.reload(growing);
    assert.equal(index.text(growing), undefined);

    const replaced = join(dir, "replaced.bml");
    writeFileSync(replaced, "return 2;\n", "utf8");
    loader.reload(replaced);
    assert.equal(index.text(replaced), "return 2;\n");
    rmSync(replaced);
    mkdirSync(replaced);
    loader.reload(replaced);
    assert.equal(index.text(replaced), undefined);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("parser and iterative AST walkers handle deep nesting and long + chains without stack overflow", () => {
  const deepParens = `x = ${"(".repeat(1500)}1${")".repeat(1500)};\n`;
  const deepBlocks = `${"{".repeat(1500)}x = 1;${"}".repeat(1500)}\n`;
  const deepNot = `x = ${"!".repeat(1500)}true;\n`;
  for (const src of [deepParens, deepBlocks, deepNot]) {
    const res = parse(src);
    assert.ok(res.diagnostics.some((d) => d.message.includes("maximum")), "expected nesting depth diagnostic");
  }

  const longPlus = `x = a${" + a".repeat(10_000)};\n`;
  const parsed = parse(longPlus);
  let count = 0;
  walk(parsed.program, () => { count++; });
  assert.ok(count > 10_000);
  assert.doesNotThrow(() => findLoopStringConcats(parsed.program));
  assert.doesNotThrow(() => findStringConcatSites(parsed.program));
  assert.doesNotThrow(() => calculateComplexity(parsed.program, longPlus));
});

test("undefinedVariableRule and isAssignedBefore scale linearly on many blocks and reads", () => {
  const lines = Array.from({ length: 1500 }, (_, i) => `{ a${i} = b${i}; }`).join("\n") + "\n";
  const index = new WorkspaceIndex();
  const path = "/ws/loose.bml";
  index.upsertFile(path, lines);
  const ctx = createScriptContext({ path, index, catalog, options: DEFAULT_OPTIONS });
  assert.ok(ctx !== undefined);
  const t0 = Date.now();
  const diags = undefinedVariableRule(ctx);
  const elapsed = Date.now() - t0;
  assert.equal(diags.length, 1500);
  assert.ok(elapsed < 1000, `Expected linear-time analysis (<1000ms), took ${elapsed}ms`);
  assert.equal(isAssignedBefore(ctx.program, "a0", lines.length - 1), false);
});

test("parseDataTablesJson rejects malformed table/column entries instead of throwing downstream", () => {
  const raw = JSON.stringify({
    fetchedAt: "2026-12-15T00:00:00.000Z",
    environment: "DEV",
    tables: [
      { name: 123, columns: "bad" },
      null,
      { name: "ValidTable", description: 99, isLive: true, folder: "Pricing", columns: [{ name: 42 }, { name: "ColA", type: "String", key: true, index: false, order: 1 }], rowCount: "nope" },
    ],
  });
  const parsed = parseDataTablesJson(raw);
  assert.ok(parsed !== null);
  assert.equal(parsed.tables.length, 1);
  assert.equal(parsed.tables[0].name, "ValidTable");
  assert.equal(parsed.tables[0].description, "");
  assert.equal(parsed.tables[0].folder, "Pricing");
  assert.equal(parsed.tables[0].columns.length, 1);
  assert.equal(parsed.tables[0].columns[0].name, "ColA");
  assert.equal(parsed.tables[0].rowCount, undefined);
  assert.doesNotThrow(() => withRowCount(parsed, "validtable", 5, "2026-12-15T00:00:00.000Z"));
  assert.doesNotThrow(() => dataTableMarkdown(parsed.tables[0]));
});

test("safeCachePath blocks path traversal in catalog page names", () => {
  const dir = join(tmpdir(), "catalog-cache-test");
  assert.ok(safeCachePath(dir, "StringFunctions.htm").endsWith("StringFunctions.htm"));
  assert.throws(() => safeCachePath(dir, "../../../src/client/extension.ts"), /Unsafe catalog page name/);
  assert.throws(() => safeCachePath(dir, "../evil.htm"), /Unsafe catalog page name/);
  assert.throws(() => safeCachePath(dir, "sub/file.htm"), /Unsafe catalog page name/);
  assert.throws(() => safeCachePath(dir, "a..b.htm"), /Unsafe catalog page name/);
});
