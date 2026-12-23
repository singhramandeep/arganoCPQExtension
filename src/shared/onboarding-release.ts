// Pure helpers for install/update onboarding detection and CHANGELOG parsing.

export type LaunchKind = "install" | "update" | "none";

export interface ReleaseSection {
  version: string;
  date: string;
  body: string;
}

export function classifyLaunch(lastSeenVersion: string | undefined, currentVersion: string): LaunchKind {
  const prev = (lastSeenVersion ?? "").trim();
  if (!prev) return "install";
  return prev === currentVersion.trim() ? "none" : "update";
}

export function extractChangelogSince(changelogMarkdown: string, lastSeenVersion: string): ReleaseSection[] {
  const target = lastSeenVersion.trim();
  const sections: ReleaseSection[] = [];
  let current: { version: string; date: string; lines: string[] } | null = null;

  for (const line of changelogMarkdown.split(/\r?\n/)) {
    const match = line.match(/^##\s+([^\s(]+)(?:\s*\(([^)]+)\))?\s*$/);
    if (match) {
      if (current) sections.push({ version: current.version, date: current.date, body: current.lines.join("\n").trim() });
      const version = match[1].trim();
      if (version === target) {
        current = null;
        break;
      }
      current = { version, date: (match[2] ?? "").trim(), lines: [] };
      continue;
    }
    if (current) current.lines.push(line);
  }
  if (current) sections.push({ version: current.version, date: current.date, body: current.lines.join("\n").trim() });
  return sections;
}
