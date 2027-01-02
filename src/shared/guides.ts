// The guides for people who use the extension: their contents, links and search. Pure: the caller reads the files.
// The pages are Markdown in resources/guide/<guide>/<page>.md, in the order of resources/guide/contents.json.

import { REPO_URL } from "./update-check.ts";

export interface GuideSection {
  title: string;
  /** File names without `.md`. */
  pages: string[];
}

export interface GuideInfo {
  /** The folder of the guide. */
  id: string;
  title: string;
  summary: string;
  sections: GuideSection[];
}

export interface GuidePage {
  /** `<guide>/<page>`, for example `how-to/validate`. */
  ref: string;
  guide: string;
  section: string;
  title: string;
  /** Markdown, with the title as its first line. */
  text: string;
}

/** Opens one page, or the start page without an argument. Links in the extension's pages use it. */
export const OPEN_GUIDE_PAGE = "argano.bml.openGuidePage";

/** Links in CHANGELOG.md are complete, because the release notes on GitHub hold a copy of them. */
export const GUIDE_URL = `${REPO_URL}/blob/main/resources/guide/`;

/** The guide page behind Help on each page of the extension. */
export const HELP = {
  attributes: "find-your-way/attributes-panel",
  search: "find-your-way/bml-search",
  compareLibraries: "user-guide/all-code",
  configAttributes: "user-guide/configuration-attributes",
  dataTable: "find-your-way/data-table",
  environments: "find-your-way/manage-environments",
  functionDocs: "find-your-way/bml-topics",
  legend: "find-your-way/colours-and-marks",
  myAccess: "user-guide/access-and-activity",
  metadata: "find-your-way/metadata-panel",
  newLibrary: "how-to/create-library",
  scriptDetails: "user-guide/open-workspace",
  scriptReview: "find-your-way/script-review",
  skippedChecks: "find-your-way/skipped-checks",
  tasks: "user-guide/tasks-and-operations",
  update: "getting-started/upgrade",
  usersAndGroups: "user-guide/users-and-groups",
} as const;

export const guidePageCommand = (ref: string, anchor = ""): string => `command:${OPEN_GUIDE_PAGE}?${encodeURIComponent(JSON.stringify([ref, anchor]))}`;

export const guideRefs = (guides: readonly GuideInfo[]): string[] => guides.flatMap((guide) => guide.sections.flatMap((section) => section.pages.map((name) => `${guide.id}/${name}`)));

export const titleOf = (markdown: string): string => /^#\s+(.+)$/m.exec(markdown)?.[1].trim() ?? "";

const FOOTER = "**All guides:** ";

/** The last line of every page: a link to the first page of each guide. */
export function guideFooter(guides: readonly GuideInfo[]): string {
  return `${FOOTER}${guides.map(({ id, title, sections }) => `[${title}](../${id}/${sections[0].pages[0]}.md)`).join(" · ")}`;
}

const withoutFooter = (text: string): string => text.replace(/\n+\*\*All guides:\*\* [^\n]*\n*$/, "\n");

/** The page with the links at its end, once, also when it already had them. */
export const withFooter = (text: string, guides: readonly GuideInfo[]): string => `${withoutFooter(text).trimEnd()}\n\n${guideFooter(guides)}\n`;

/** The texts come without the links at the end, or a search would find the names of the guides on every page. */
export function readGuidePages(guides: readonly GuideInfo[], read: (ref: string) => string): GuidePage[] {
  return guides.flatMap((guide) =>
    guide.sections.flatMap((section) =>
      section.pages.map((name) => {
        const ref = `${guide.id}/${name}`;
        const text = withoutFooter(read(ref).replace(/\r\n/g, "\n"));
        return { ref, guide: guide.title, section: section.title, title: titleOf(text), text };
      }),
    ),
  );
}

/** Markdown marks removed, for headings and for the text of a search result. */
export const plainText = (markdown: string): string =>
  markdown
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/\*\*|`/g, "")
    .replace(/^[>#\s|-]+/, "")
    .replace(/\s*\|\s*/g, " ")
    .trim();

/** The anchor that GitHub gives a heading, so that one link works there and here. */
export const slug = (heading: string): string =>
  plainText(heading)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, "")
    .replace(/\s/g, "-");

const withoutCode = (markdown: string): string => markdown.replace(/^\s*```[\s\S]*?^\s*```/gm, "");

/** The headings below the title: level 2, or all of them. */
export function headingsOf(markdown: string, all = false): { title: string; id: string }[] {
  const pattern = all ? /^#{2,4}\s+(.+)$/gm : /^##\s+(.+)$/gm;
  return [...withoutCode(markdown).matchAll(pattern)].map(([, title]) => ({ title: plainText(title), id: slug(title) }));
}

export interface GuideLink {
  ref: string;
  anchor: string;
}

/** The page that a link in a page or in the release notes leads to; null for a link to somewhere else. */
export function guideLink(href: string, from = ""): GuideLink | null {
  const isComplete = href.startsWith(GUIDE_URL);
  if (!isComplete && /^[a-z][a-z\d+.-]*:/i.test(href)) return null;
  const [path, anchor = ""] = (isComplete ? href.slice(GUIDE_URL.length) : href).split("#");
  if (path === "") return from === "" ? null : { ref: from, anchor };
  if (!path.endsWith(".md")) return null;
  // The contents page on GitHub is the start page here.
  if (isComplete && path === "README.md") return { ref: "", anchor: "" };
  const parts = isComplete ? [] : from.split("/").slice(0, -1);
  for (const part of path.slice(0, -3).split("/")) {
    if (part === "..") parts.pop();
    else if (part !== ".") parts.push(part);
  }
  return { ref: parts.join("/"), anchor };
}

export function neighbours(pages: readonly GuidePage[], ref: string): { previous?: GuidePage; next?: GuidePage } {
  const at = pages.findIndex((page) => page.ref === ref);
  return at === -1 ? {} : { previous: pages[at - 1], next: pages[at + 1] };
}

export interface GuideHit {
  page: GuidePage;
  /** The first line with the words of the search. */
  line: string;
}

const LINE_LENGTH = 160;

/** The most readable line to show for a page: one with every word, else one with any of them. */
function hitLine(page: GuidePage, words: readonly string[]): string {
  const lines = page.text
    .split("\n")
    .slice(1)
    .filter((line) => !/^\s*(!\[|\||```)/.test(line))
    .map(plainText);
  const has = (line: string, word: string): boolean => line.toLowerCase().includes(word);
  const line = lines.find((l) => words.every((word) => has(l, word))) ?? lines.find((l) => words.some((word) => has(l, word))) ?? "";
  return line.length > LINE_LENGTH ? `${line.slice(0, LINE_LENGTH)}…` : line;
}

/** Pages with every word. A word in the title counts most, then one in a heading, then how often it occurs. */
export function searchGuides(pages: readonly GuidePage[], query: string, limit = 20): GuideHit[] {
  const words = query.toLowerCase().split(/\s+/).filter((word) => word !== "");
  if (words.length === 0) return [];
  const scored = pages.flatMap((page) => {
    const text = page.text.toLowerCase();
    if (!words.every((word) => text.includes(word))) return [];
    const title = page.title.toLowerCase();
    const headings = headingsOf(page.text, true).map((h) => h.title.toLowerCase());
    const scoreOf = (word: string): number => (title.includes(word) ? 100 : 0) + (headings.some((h) => h.includes(word)) ? 20 : 0) + Math.min(text.split(word).length - 1, 10);
    return [{ page, score: words.reduce((sum, word) => sum + scoreOf(word), 0) }];
  });
  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(({ page }) => ({ page, line: hitLine(page, words) }));
}
