// Versions of the extension. Without anything of Node, because the access console runs in a browser.

/** Below 0 when `a` is the lower version. The parts are numbers: 0.1.99 is lower than 0.1.126. */
export function compareVersions(a: string, b: string): number {
  const [left, right] = [a, b].map((version) => version.split(".").map(Number));
  return left.map((part, i) => part - right[i]).find((difference) => difference !== 0) ?? 0;
}
