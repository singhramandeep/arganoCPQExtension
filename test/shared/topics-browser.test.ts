import { test } from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import {
  TOPIC_URI_SCHEME,
  listBundledTopics,
  topicFileNameFromUriPath,
} from "../../src/shared/topics-browser.ts";

test("listBundledTopics loads bundled topics in numbered order with parsed titles", () => {
  const topics = listBundledTopics(resolve("resources/topics"));
  assert.ok(topics.length >= 30, "expected bundled topics");
  assert.ok(topics[0].fileName.startsWith("01-"));
  assert.ok(topics[0].title.length > 0);
  const sortedNames = [...topics.map((t) => t.fileName)].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  assert.deepEqual(topics.map((t) => t.fileName), sortedNames);
});

test("topicFileNameFromUriPath accepts single .md filenames and rejects traversal", () => {
  assert.equal(TOPIC_URI_SCHEME, "argano-bml-topic");
  assert.equal(topicFileNameFromUriPath("/01-syntax.md"), "01-syntax.md");
  assert.equal(topicFileNameFromUriPath("21-strings-split-join.md"), "21-strings-split-join.md");
  assert.equal(topicFileNameFromUriPath("/../package.json"), null);
  assert.equal(topicFileNameFromUriPath("/sub/01-syntax.md"), null);
  assert.equal(topicFileNameFromUriPath("/not-markdown.txt"), null);
});
