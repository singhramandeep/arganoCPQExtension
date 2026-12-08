import { test } from "node:test";
import assert from "node:assert/strict";
import { deflateRawSync } from "node:zlib";
import { createZip, extractZip, safeZipEntryPath } from "../../src/shared/zip.ts";

interface TestEntry {
  name: string;
  content: Buffer;
  method: 0 | 8;
}

/** Builds a minimal valid ZIP buffer for testing STORE (0) and DEFLATE (8) entries. */
function buildZip(entries: readonly TestEntry[]): Uint8Array {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, "utf8");
    const compressed = entry.method === 8 ? deflateRawSync(entry.content) : entry.content;

    const local = Buffer.alloc(30 + nameBuf.length + compressed.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(entry.method, 8);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(entry.content.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    nameBuf.copy(local, 30);
    compressed.copy(local, 30 + nameBuf.length);
    localParts.push(local);

    const central = Buffer.alloc(46 + nameBuf.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(entry.method, 10);
    central.writeUInt32LE(compressed.length, 20);
    central.writeUInt32LE(entry.content.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(offset, 42);
    nameBuf.copy(central, 46);
    centralParts.push(central);

    offset += local.length;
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

test("extractZip reads stored and deflated entries and skips directories", () => {
  const zip = buildZip([
    { name: "developerTools/bmlLibrary/helper/", content: Buffer.alloc(0), method: 0 },
    { name: "developerTools/bmlLibrary/helper/helper.bml", content: Buffer.from("return 1;"), method: 8 },
    { name: "developerTools/bmlLibrary/helper/helper-meta.json", content: Buffer.from('{"name":"helper"}'), method: 0 },
  ]);

  const files = extractZip(zip);
  assert.equal(files.length, 2);
  assert.equal(files[0].path, "developerTools/bmlLibrary/helper/helper.bml");
  assert.equal(Buffer.from(files[0].data).toString("utf8"), "return 1;");
  assert.equal(files[1].path, "developerTools/bmlLibrary/helper/helper-meta.json");
  assert.equal(Buffer.from(files[1].data).toString("utf8"), '{"name":"helper"}');
});

test("safeZipEntryPath rejects path traversal and absolute paths", () => {
  assert.equal(safeZipEntryPath("developerTools/bmlLibrary/a/a.bml"), "developerTools/bmlLibrary/a/a.bml");
  assert.equal(safeZipEntryPath("developerTools\\bmlLibrary\\a\\a.bml"), "developerTools/bmlLibrary/a/a.bml");
  assert.throws(() => safeZipEntryPath("../escape.bml"), /unsafe/i);
  assert.throws(() => safeZipEntryPath("a/../../escape.bml"), /unsafe/i);
  assert.throws(() => safeZipEntryPath("/etc/passwd"), /unsafe/i);
  assert.throws(() => safeZipEntryPath("C:/windows/win.ini"), /unsafe/i);
});

test("extractZip rejects invalid zip data", () => {
  assert.throws(() => extractZip(new Uint8Array([1, 2, 3, 4])), /valid zip/i);
});

test("createZip round-trips through extractZip with valid paths and data", () => {
  const input = [
    { path: "developerTools/bmlLibrary/calc/calc.bml", data: new TextEncoder().encode("return 42;") },
    { path: "developerTools/bmlLibrary/calc/calc-meta.json", data: new TextEncoder().encode('{"name":"calc"}') },
  ];
  const zipped = createZip(input);
  const extracted = extractZip(zipped);
  assert.equal(extracted.length, 2);
  assert.equal(extracted[0].path, input[0].path);
  assert.equal(Buffer.from(extracted[0].data).toString("utf8"), "return 42;");
  assert.equal(extracted[1].path, input[1].path);
  assert.equal(Buffer.from(extracted[1].data).toString("utf8"), '{"name":"calc"}');
});
