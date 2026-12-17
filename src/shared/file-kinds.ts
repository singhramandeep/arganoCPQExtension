// File-type checks shared by the client, the server and the scripts. Case-insensitive, so `Pricing.BML`
// gets the same diagnostics, server actions and metadata handling as `pricing.bml` (REVIEW.md B12).

/** True for a path, file name or URI that ends in `.bml`, in any letter case. */
export function isBmlPath(path: string): boolean {
  return path.toLowerCase().endsWith(".bml");
}

/** True for a path, file name or URI that ends in `-meta.json`, in any letter case. */
export function isMetaPath(path: string): boolean {
  return path.toLowerCase().endsWith("-meta.json");
}
