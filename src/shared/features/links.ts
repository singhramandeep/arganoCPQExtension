// Markdown links to scripts, shown in hovers.

import { escapeMarkdown } from "./markdown.ts";

const MAX_LINKS = 10;

export function fileUri(path: string): string {
  const slashed = path.replace(/\\/g, "/");
  return `file://${slashed.startsWith("/") ? "" : "/"}${encodeURI(slashed).replace(/\(/g, "%28").replace(/\)/g, "%29")}`;
}

function scriptName(path: string): string {
  return path.replace(/\\/g, "/").split("/").pop()?.replace(/\.bml$/i, "") ?? path;
}

/** Comma-separated links to the first scripts, then "and N more". */
export function scriptLinks(paths: readonly string[]): string {
  const links = paths.slice(0, MAX_LINKS).map((p) => `[${escapeMarkdown(scriptName(p))}](${fileUri(p)})`);
  const more = paths.length > MAX_LINKS ? ` and ${paths.length - MAX_LINKS} more` : "";
  return `${links.join(", ")}${more}`;
}
