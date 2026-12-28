// What a file of a CPQ task is and what the user can do with it. A zip with one file is shown as that file. Pure.

import { safeFileName } from "./cpq-tasks.ts";
import { extractZip } from "./zip.ts";

/** More text than this makes the clipboard, and the program it is pasted in, slow. */
export const COPY_LIMIT = 5 * 1024 * 1024;

export interface TaskFilePart {
  /** The path inside the zip, or the name of the file. */
  name: string;
  data: Uint8Array;
  isText: boolean;
}

export interface TaskFileContent {
  isZip: boolean;
  /** The name to save the file with. */
  saveName: string;
  /** The files inside a zip, or the file itself. Empty when the zip cannot be read. */
  parts: TaskFilePart[];
}

/** So much text the page shows; the rest is in the tab or the download. */
export const SHOW_LIMIT = 200 * 1024;
const SAMPLE = 4096;

const isUtf8 = (data: Uint8Array): boolean => {
  try {
    // A cut can fall inside a character, so only what comes before the last bytes counts.
    new TextDecoder("utf-8", { fatal: true }).decode(data, { stream: true });
    return true;
  } catch {
    return false;
  }
};

const utf16Of = (data: Uint8Array): "utf-16le" | "utf-16be" | null => (data[0] === 0xff && data[1] === 0xfe ? "utf-16le" : data[0] === 0xfe && data[1] === 0xff ? "utf-16be" : null);

/** The bytes decide, because CPQ sends some logs with the type of a binary file, and no type for a file inside a zip. */
function looksLikeText(data: Uint8Array): boolean {
  const sample = data.subarray(0, SAMPLE);
  if (utf16Of(data) !== null && data.byteLength % 2 === 0) return true;
  // Tab, line ends, form feed and escape are in logs; other control characters are not.
  if (sample.some((byte) => byte < 32 && ![9, 10, 12, 13, 27].includes(byte))) return false;
  if (new TextDecoder("latin1").decode(sample.subarray(0, 5)) === "%PDF-") return false;
  // An older encoding, such as Windows-1252, has few characters outside ASCII.
  return isUtf8(sample) || sample.filter((byte) => byte > 127).length < sample.length * 0.3;
}

/** The text of a file in the encoding it seems to have. */
export const textOf = (data: Uint8Array): string => new TextDecoder(utf16Of(data) ?? (isUtf8(data) ? "utf-8" : "windows-1252")).decode(data);

export function taskFileContent(name: string, data: Uint8Array): TaskFileContent {
  const safe = safeFileName(name);
  const isZip = data[0] === 0x50 && data[1] === 0x4b;
  if (!isZip) return { isZip, saveName: safe, parts: [{ name: safe, data, isText: looksLikeText(data) }] };
  const saveName = /\.\w{2,4}$/.test(safe) ? safe : `${safe}.zip`;
  try {
    return { isZip, saveName, parts: extractZip(data).map((entry) => ({ name: entry.path, data: entry.data, isText: looksLikeText(entry.data) })) };
  } catch {
    return { isZip, saveName, parts: [] };
  }
}

export const canCopy = ({ isText, data }: TaskFilePart): boolean => isText && data.byteLength <= COPY_LIMIT;

/** `1.4 MB`. */
export function sizeText(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const inKb = bytes / 1024;
  return inKb < 1024 ? `${Math.round(inKb)} KB` : `${(inKb / 1024).toFixed(1)} MB`;
}
