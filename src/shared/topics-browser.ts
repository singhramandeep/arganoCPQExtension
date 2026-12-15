// Pure helpers for the BML Topics read-only sidebar view and virtual document provider.

import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { parseTopic } from "./resource-search.ts";

export const TOPIC_URI_SCHEME = "argano-bml-topic";

export interface TopicEntry {
  fileName: string;
  title: string;
  tags: string[];
  text: string;
}

/** Loads bundled markdown topic guides from `topicsDir` in natural numbered order. */
export function listBundledTopics(topicsDir: string): TopicEntry[] {
  if (!existsSync(topicsDir)) return [];
  const files = readdirSync(topicsDir)
    .filter((name) => name.endsWith(".md"))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  return files.map((fileName) => {
    const parsed = parseTopic(fileName, readFileSync(join(topicsDir, fileName), "utf8"));
    return { fileName, title: parsed.title, tags: parsed.tags, text: parsed.text };
  });
}

/** Validates a virtual topic URI path, returning the bare `.md` filename or null on traversal/invalid paths. */
export function topicFileNameFromUriPath(uriPath: string): string | null {
  const trimmed = uriPath.replace(/^\/+/, "");
  if (trimmed === "" || !trimmed.endsWith(".md") || trimmed.includes("/") || trimmed.includes("\\") || trimmed.includes("..")) {
    return null;
  }
  return trimmed;
}
