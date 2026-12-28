import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { GUIDE_URL, guidePageCommand, readGuidePages } from "../../src/shared/guides.ts";
import type { GuideInfo } from "../../src/shared/guides.ts";
import { guideHtml, guideMarkdown } from "../../src/client/webviews/guide-html.ts";
import { welcomePageHtml } from "../../src/client/webviews/welcome-html.ts";

const folder = fileURLToPath(new URL("../../resources/guide/", import.meta.url));
const { guides } = JSON.parse(readFileSync(`${folder}contents.json`, "utf8")) as { guides: GuideInfo[] };
const pages = readGuidePages(guides, (ref) => readFileSync(`${folder}${ref}.md`, "utf8"));
const commands = new Map([["BML: Get Started", "argano.bml.getStarted"]]);
const show = (ref: string): string => guideHtml({ guides, pages, ref, anchor: "", canGoBack: false, images: "https://images", commands, nonce: "n", cspSource: "csp" }).html;

test("a page shows its text, its place in the contents, and the pages before and after it", () => {
  const html = show(pages[1].ref);
  assert.equal(html.match(/aria-current="page"/g)?.length, 1);
  assert.match(html, new RegExp(`aria-current="page"[^>]*>(<[^>]+>)*${pages[1].title}`));
  for (const { ref } of [pages[0], pages[2]]) assert.ok(html.includes(`data-ref="${ref}"`), ref);
  for (const { title } of guides) assert.ok(html.includes(title), title);
});

test("every page can be drawn, and an unknown one gives the start page", () => {
  for (const { ref, title } of pages) assert.ok(guideHtml({ guides, pages, ref, anchor: "", canGoBack: true, images: "", commands, nonce: "n", cspSource: "csp" }).title.includes(title), ref);
  for (const { summary } of guides) assert.ok(show("no/page").includes(summary.replace(/'/g, "&#39;")) || show("no/page").includes(summary), summary);
});

test("Markdown never brings in HTML, other pictures or commands that are not in the list", () => {
  const html = guideMarkdown('<script>x</script>\n\n[quit](command:workbench.action.quit) ![Picture](https://other.example/a/hover.webp) **BML: Get Started** **BML: Validate on CPQ Server**', "how-to/validate", "https://images", commands);
  assert.doesNotMatch(html, /<script|command:|other\.example/);
  assert.match(html, /https:\/\/images\/hover\.webp/);
  assert.match(html, /data-command="argano\.bml\.getStarted"/);
  assert.match(html, /<strong>BML: Validate on CPQ Server<\/strong>/);
});

test("What's New shows the four guides, the new name and links of the notes that open in the extension", () => {
  const body = `- **Help** on each page. [Guide](${GUIDE_URL}how-to/validate.md)\n- Faster. <!-- no guide -->`;
  const input = { mode: "update" as const, currentVersion: "0.1.120", guides, repoUrl: "https://example.com", nonce: "n", cspSource: "csp" };
  const html = welcomePageHtml({ ...input, sections: [{ version: "0.1.120", date: "2026-12-28", body }] });
  for (const { title } of guides) assert.ok(html.includes(title), title);
  assert.ok(html.includes(guidePageCommand("how-to/validate")));
  assert.match(html, /is now called/);
  assert.doesNotMatch(html, /no guide/);
  assert.doesNotMatch(welcomePageHtml({ ...input, sections: [] }), /is now called/);
});
