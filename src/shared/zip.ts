// Pure ZIP reader over Node's built-in `node:zlib` (supports STORE and DEFLATE, zero dependencies).

import { deflateRawSync, inflateRawSync } from "node:zlib";

export interface ZipFileEntry {
  path: string;
  data: Uint8Array;
}

export interface ExtractZipOptions {
  maxEntries?: number;
  maxEntryBytes?: number;
  maxTotalBytes?: number;
}

export const DEFAULT_MAX_ZIP_ENTRIES = 20_000;
export const DEFAULT_MAX_ZIP_ENTRY_BYTES = 50 * 1024 * 1024;
export const DEFAULT_MAX_ZIP_TOTAL_BYTES = 250 * 1024 * 1024;

const EOCD_SIG = 0x06054b50;
const CENTRAL_SIG = 0x02014b50;
const LOCAL_SIG = 0x04034b50;

/** Normalizes a ZIP entry path and rejects absolute paths or `..` traversal (zip-slip). */
export function safeZipEntryPath(rawName: string): string {
  const normalized = rawName.replace(/\\/g, "/");
  if (normalized.includes("\0") || normalized.startsWith("/") || /^[A-Za-z]:/.test(normalized)) {
    throw new Error(`Unsafe zip entry path: ${rawName}`);
  }
  const parts = normalized.split("/").filter((p) => p !== "" && p !== ".");
  if (parts.some((p) => p === "..")) throw new Error(`Unsafe zip entry path: ${rawName}`);
  return parts.join("/");
}

function findEocd(buf: Buffer): number {
  const minOffset = Math.max(0, buf.length - 65557);
  for (let i = buf.length - 22; i >= minOffset; i--) {
    if (buf.readUInt32LE(i) === EOCD_SIG) return i;
  }
  throw new Error("Response is not a valid ZIP archive.");
}

function readEntryBounds(buf: Buffer, localOffset: number, compressedSize: number): { dataStart: number; endOffset: number } {
  if (localOffset < 0 || localOffset + 30 > buf.length) throw new Error("Corrupt ZIP local file header.");
  if (buf.readUInt32LE(localOffset) !== LOCAL_SIG) throw new Error("Corrupt ZIP local file header.");
  const nameLen = buf.readUInt16LE(localOffset + 26);
  const extraLen = buf.readUInt16LE(localOffset + 28);
  const dataStart = localOffset + 30 + nameLen + extraLen;
  const endOffset = dataStart + compressedSize;
  if (endOffset > buf.length) throw new Error("Corrupt ZIP entry bounds.");
  return { dataStart, endOffset };
}

function readEntryData(
  buf: Buffer,
  dataStart: number,
  endOffset: number,
  uncompressedSize: number,
  method: number,
  maxBytes: number,
): Uint8Array {
  if (uncompressedSize > maxBytes) throw new Error("ZIP entry exceeds maximum allowed decompressed size.");
  const slice = buf.subarray(dataStart, endOffset);
  let data: Uint8Array;
  if (method === 0) {
    if (slice.byteLength > maxBytes) throw new Error("ZIP entry exceeds maximum allowed decompressed size.");
    data = new Uint8Array(slice);
  } else if (method === 8) {
    data = new Uint8Array(inflateRawSync(slice, { maxOutputLength: Math.max(1, maxBytes) }));
  } else {
    throw new Error(`Unsupported ZIP compression method: ${method}`);
  }
  if (data.byteLength !== uncompressedSize) throw new Error("ZIP entry decompressed size mismatch.");
  return data;
}

function checkNoOverlap(ranges: { start: number; end: number }[], start: number, end: number): void {
  for (const r of ranges) {
    if (start < r.end && end > r.start) throw new Error("Overlapping or duplicate ZIP entry offset.");
  }
  ranges.push({ start, end });
}

/** Extracts all non-directory files from a ZIP buffer with path-traversal and zip-bomb protection. */
export function extractZip(bytes: Uint8Array, options: ExtractZipOptions = {}): ZipFileEntry[] {
  const maxEntries = options.maxEntries ?? DEFAULT_MAX_ZIP_ENTRIES;
  const maxEntryBytes = options.maxEntryBytes ?? DEFAULT_MAX_ZIP_ENTRY_BYTES;
  const maxTotalBytes = options.maxTotalBytes ?? DEFAULT_MAX_ZIP_TOTAL_BYTES;
  const buf = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (buf.length < 22) throw new Error("Response is not a valid ZIP archive.");
  const eocd = findEocd(buf);
  const entryCount = buf.readUInt16LE(eocd + 10);
  if (entryCount > maxEntries) throw new Error(`ZIP archive exceeds maximum entry count (${maxEntries}).`);
  let pos = buf.readUInt32LE(eocd + 16);
  const files: ZipFileEntry[] = [];
  const usedRanges: { start: number; end: number }[] = [];
  let totalBytes = 0;

  for (let i = 0; i < entryCount; i++) {
    if (pos + 46 > buf.length || buf.readUInt32LE(pos) !== CENTRAL_SIG) throw new Error("Corrupt ZIP central directory.");
    const method = buf.readUInt16LE(pos + 10);
    const compressedSize = buf.readUInt32LE(pos + 20);
    const uncompressedSize = buf.readUInt32LE(pos + 24);
    const nameLen = buf.readUInt16LE(pos + 28);
    const extraLen = buf.readUInt16LE(pos + 30);
    const commentLen = buf.readUInt16LE(pos + 32);
    const localOffset = buf.readUInt32LE(pos + 42);
    if (pos + 46 + nameLen > buf.length) throw new Error("Corrupt ZIP central directory.");
    const rawName = buf.subarray(pos + 46, pos + 46 + nameLen).toString("utf8");
    pos += 46 + nameLen + extraLen + commentLen;
    if (rawName.endsWith("/")) continue;
    const safePath = safeZipEntryPath(rawName);
    if (safePath === "") continue;
    const { dataStart, endOffset } = readEntryBounds(buf, localOffset, compressedSize);
    checkNoOverlap(usedRanges, localOffset, endOffset);
    const cap = Math.min(maxEntryBytes, maxTotalBytes - totalBytes);
    const data = readEntryData(buf, dataStart, endOffset, uncompressedSize, method, cap);
    totalBytes += data.byteLength;
    files.push({ path: safePath, data });
  }
  return files;
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

const UTF8_NAMES = 0x0800;

export interface CreateZipOptions {
  /** Use DEFLATE (method 8) when it shrinks an entry; defaults to false (STORE) for maximum server compatibility. */
  compress?: boolean;
  /** Say that the names are UTF-8, for a program that would read them as another alphabet. */
  utf8Names?: boolean;
}

/** Creates a valid ZIP archive with IEEE CRC-32 checksums (STORE by default, or DEFLATE when `options.compress` is true). */
export function createZip(entries: readonly ZipFileEntry[], options: CreateZipOptions = {}): Uint8Array {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(safeZipEntryPath(entry.path), "utf8");
    const rawBuf = Buffer.from(entry.data.buffer, entry.data.byteOffset, entry.data.byteLength);
    const crc = crc32(rawBuf);
    const deflated = options.compress === true ? deflateRawSync(rawBuf, { level: 6 }) : null;
    const useDeflate = deflated !== null && deflated.length < rawBuf.length;
    const payload = useDeflate ? deflated : rawBuf;
    const method = useDeflate ? 8 : 0;

    const local = Buffer.alloc(30 + nameBuf.length + payload.length);
    local.writeUInt32LE(LOCAL_SIG, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(options.utf8Names === true ? UTF8_NAMES : 0, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(payload.length, 18);
    local.writeUInt32LE(rawBuf.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    nameBuf.copy(local, 30);
    payload.copy(local, 30 + nameBuf.length);
    localParts.push(local);

    const central = Buffer.alloc(46 + nameBuf.length);
    central.writeUInt32LE(CENTRAL_SIG, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(options.utf8Names === true ? UTF8_NAMES : 0, 8);
    central.writeUInt16LE(method, 10);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(payload.length, 20);
    central.writeUInt32LE(rawBuf.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(offset, 42);
    nameBuf.copy(central, 46);
    centralParts.push(central);

    offset += local.length;
  }

  const centralDir = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(EOCD_SIG, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDir.length, 12);
  eocd.writeUInt32LE(offset, 16);

  return new Uint8Array(Buffer.concat([...localParts, centralDir, eocd]));
}
