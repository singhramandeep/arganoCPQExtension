import { test } from "node:test";
import assert from "node:assert/strict";
import { GUIDE_URL, guideLink, guidePageCommand, headingsOf, neighbours, readGuidePages, searchGuides, slug } from "../../src/shared/guides.ts";

const guides = [
  { id: "how-to", title: "How-to", summary: "", sections: [{ title: "Write", pages: ["one", "two"] }] },
  { id: "user-guide", title: "User Guide", summary: "", sections: [{ title: "All", pages: ["three"] }] },
];
const texts: Record<string, string> = {
  "how-to/one": "# Resolve a conflict\n\nChoose **Keep Mine** or [Use CPQ's](two.md).\n",
  "how-to/two": "# Deploy\r\n\r\n## After a conflict\r\n\r\nDeploy again.\r\n",
  "user-guide/three": "# Tables\n\nA conflict is not possible here.\n",
};
const pages = readGuidePages(guides, (ref) => texts[ref]);

test("pages come in the order of the contents, across guides", () => {
  assert.deepEqual(pages.map(({ ref, title, guide }) => [ref, title, guide]), [["how-to/one", "Resolve a conflict", "How-to"], ["how-to/two", "Deploy", "How-to"], ["user-guide/three", "Tables", "User Guide"]]);
  const { previous, next } = neighbours(pages, "how-to/two");
  assert.deepEqual([previous?.ref, next?.ref], ["how-to/one", "user-guide/three"]);
  assert.deepEqual(neighbours(pages, "no/page"), {});
});

test("links lead to a page and a heading, from a page and from the release notes", () => {
  assert.deepEqual(guideLink("two.md#after-a-conflict", "how-to/one"), { ref: "how-to/two", anchor: "after-a-conflict" });
  assert.deepEqual(guideLink("../user-guide/three.md", "how-to/one"), { ref: "user-guide/three", anchor: "" });
  assert.deepEqual(guideLink("#here", "how-to/one"), { ref: "how-to/one", anchor: "here" });
  assert.deepEqual(guideLink(`${GUIDE_URL}how-to/two.md`), { ref: "how-to/two", anchor: "" });
  assert.deepEqual(guideLink(`${GUIDE_URL}README.md`), { ref: "", anchor: "" }, "the contents on GitHub are the start page");
  assert.equal(guideLink("https://example.com/how-to/two.md"), null);
  assert.equal(guideLink("command:workbench.action.quit", "how-to/one"), null);
});

test("anchors are those of GitHub", () => {
  assert.equal(slug("Step 2: Get All Code (optional)"), "step-2-get-all-code-optional");
  assert.equal(slug("`argano.bml.authorName`"), "arganobmlauthorname");
  assert.deepEqual(headingsOf("# T\n\n## One\n\n```text\n## not a heading\n```\n\n### Two\n", true).map(({ id }) => id), ["one", "two"]);
});

test("a search needs every word, and a title counts more than a heading or the text", () => {
  assert.deepEqual(searchGuides(pages, "conflict").map(({ page }) => page.ref), ["how-to/one", "how-to/two", "user-guide/three"]);
  assert.deepEqual(searchGuides(pages, "deploy conflict").map(({ page }) => page.ref), ["how-to/two"]);
  assert.equal(searchGuides(pages, "keep mine")[0].line, "Choose Keep Mine or Use CPQ's.");
  assert.deepEqual(searchGuides(pages, "  "), []);
});

test("the link to a page is a command that VS Code can read", () => {
  const [, args] = guidePageCommand("how-to/one", "a").split("?");
  assert.deepEqual(JSON.parse(decodeURIComponent(args)), ["how-to/one", "a"]);
});
