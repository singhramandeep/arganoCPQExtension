// What a file of a CPQ task is, and what can be done with it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { canCopy, COPY_LIMIT, sizeText, taskFileContent } from "../../src/shared/task-files.ts";
import { createZip } from "../../src/shared/zip.ts";

const bytes = (text: string): Uint8Array => new TextEncoder().encode(text);

test("a text file, and a file that is no text", () => {
  const text = taskFileContent("run.log", "text/plain", bytes("done"));
  assert.deepEqual([text.isZip, text.saveName, text.parts.map(({ name, isText }) => [name, isText])], [false, "run.log", [["run.log", true]]]);
  assert.equal(taskFileContent("x.bin", "application/octet-stream", new Uint8Array([0, 1, 2])).parts[0].isText, false);
});

test("the files of a zip, each judged by its own bytes", () => {
  const zip = createZip([{ path: "a/prices.csv", data: bytes("Größe;1") }, { path: "logo.png", data: new Uint8Array([0x89, 0x50, 0xff, 0xfe]) }]);
  const content = taskFileContent("datatable_1", "application/zip", zip);
  assert.equal(content.saveName, "datatable_1.zip");
  assert.deepEqual(content.parts.map(({ name, isText }) => [name, isText]), [["a/prices.csv", true], ["logo.png", false]]);
});

test("a zip that cannot be read can still be saved", () => {
  assert.deepEqual(taskFileContent("a.zip", "application/zip", new Uint8Array([0x50, 0x4b, 1, 2])), { isZip: true, saveName: "a.zip", parts: [] });
});

test("only text up to the limit can be copied", () => {
  assert.equal(canCopy({ name: "a", isText: true, data: new Uint8Array(COPY_LIMIT) }), true);
  assert.equal(canCopy({ name: "a", isText: true, data: new Uint8Array(COPY_LIMIT + 1) }), false);
  assert.equal(canCopy({ name: "a", isText: false, data: new Uint8Array(1) }), false);
  assert.deepEqual([12, 2048, 1.5 * 1024 * 1024].map(sizeText), ["12 B", "2 KB", "1.5 MB"]);
});
