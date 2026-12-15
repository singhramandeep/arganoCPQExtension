// Pure helpers for install/update onboarding detection, CHANGELOG parsing, and guided environment setup step gating.

export type LaunchKind = "install" | "update" | "none";

export interface ReleaseSection {
  version: string;
  date: string;
  body: string;
}

export interface EnvironmentSetupProgress {
  hasDownload: boolean;
  hasAttributes: boolean;
}

export type SetupStepAction =
  | "saveEnvironment"
  | "downloadEnvironment"
  | "fetchAttributes"
  | "fetchAttributeDetails"
  | "fetchDataTables"
  | "analyzeCode";

export interface StepGate {
  enabled: boolean;
  reason?: string;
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

export function environmentStepState(progress: EnvironmentSetupProgress): Record<SetupStepAction, StepGate> {
  const needDownload: StepGate = { enabled: false, reason: "Complete Step 2: Download code first" };
  const needAttributes: StepGate = { enabled: false, reason: "Complete Step 3: Fetch attributes first" };
  return {
    saveEnvironment: { enabled: true },
    downloadEnvironment: { enabled: true },
    fetchAttributes: progress.hasDownload ? { enabled: true } : needDownload,
    fetchAttributeDetails: progress.hasAttributes ? { enabled: true } : needAttributes,
    fetchDataTables: progress.hasDownload ? { enabled: true } : needDownload,
    analyzeCode: progress.hasAttributes ? { enabled: true } : needAttributes,
  };
}
