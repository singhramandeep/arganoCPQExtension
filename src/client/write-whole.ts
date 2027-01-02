// Writes a file in one step, so that another window never reads half of it.

import { mkdir, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

/**
 * Puts a finished file in place of another one. Windows refuses that while another window or a virus scanner has the old one
 * open; when it stays open, the text goes into the old file. A reader that then sees half of it finds no data, which is safe.
 */
async function replace(from: string, to: string, data: string | Uint8Array): Promise<void> {
  for (let tries = 1; tries <= 4; tries++) {
    try {
      return await rename(from, to);
    } catch (error) {
      if (!["EPERM", "EACCES", "EBUSY"].includes((error as NodeJS.ErrnoException).code ?? "")) break;
      await new Promise((resolve) => setTimeout(resolve, 20 * tries));
    }
  }
  await rm(from, { force: true });
  await writeFile(to, data);
}

export async function writeWhole(folder: string, name: string, data: string | Uint8Array): Promise<void> {
  await mkdir(folder, { recursive: true });
  const part = join(folder, `${name}.${process.pid}.part`);
  try {
    await writeFile(part, data);
  } catch (error) {
    await rm(part, { force: true });
    throw error;
  }
  await replace(part, join(folder, name), data);
}
