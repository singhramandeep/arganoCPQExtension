// What a file of a CPQ task is and what the user can do with it. A zip with one file is shown as that file. Pure.

import { isTextFile, safeFileName } from "./cpq-tasks.ts";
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

/** CPQ says nothing about the type of a file inside a zip, so its bytes decide. */
function looksLikeText(data: Uint8Array): boolean {
  if (!isTextFile("text/plain", data)) return false;
  try {
    // A cut can fall inside a character, so only what comes before the last bytes counts.
    new TextDecoder("utf-8", { fatal: true }).decode(data.subarray(0, 4096), { stream: true });
    return true;
  } catch {
    return false;
  }
}

export function taskFileContent(name: string, contentType: string, data: Uint8Array): TaskFileContent {
  const safe = safeFileName(name);
  const isZip = data[0] === 0x50 && data[1] === 0x4b;
  if (!isZip) return { isZip, saveName: safe, parts: [{ name: safe, data, isText: isTextFile(contentType, data) }] };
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
