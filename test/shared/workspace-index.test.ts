import { test } from "node:test";
import assert from "node:assert/strict";
import { WorkspaceIndex } from "../../src/shared/workspace-index.ts";

const dev = "/ws/acme/dev";
const test1 = "/ws/acme/test1";
const other = "/ws/globex/dev";
const util = (root: string, name: string) => `${root}/developerTools/bmlLibrary/${name}/${name}.bml`;
const utilMeta = (root: string, name: string) => `${root}/developerTools/bmlLibrary/${name}/${name}-meta.json`;
const commerce = (root: string, process: string, name: string) =>
  `${root}/commerceAndDocuments/processDefinition/${process}/transaction/libraries/${name}/${name}.bml`;
const meta = (name: string) => JSON.stringify({ name, variableName: name, description: "", libraryFunctions: [], returnType: "String", parameters: [{ name: "p", type: "String" }] });

function build(): WorkspaceIndex {
  const index = new WorkspaceIndex();
  index.upsertFile(util(dev, "helper"), "return 1;");
  index.upsertFile(utilMeta(dev, "helper"), meta("helper"));
  index.upsertFile(util(dev, "caller"), "x = util.helper(1); y = commerce.step(); return x;");
  index.upsertFile(util(test1, "helper"), "return 2;");
  index.upsertFile(util(other, "helper"), "return 3;");
  index.upsertFile(commerce(dev, "oraclecpqo", "step"), "return util.helper(2);");
  index.upsertFile(commerce(dev, "otherproc", "step"), "return \"x\";");
  return index;
}

test("entries group a script's code and meta file", () => {
  const index = build();
  const entry = index.entry(util(dev, "helper"));
  assert.equal(entry?.location.varName, "helper");
  assert.equal(entry?.meta?.parameters[0].name, "p");
  assert.equal(index.entry(utilMeta(dev, "helper"))?.codePath, util(dev, "helper"));
});

test("references resolve only inside the same customer/environment", () => {
  const index = build();
  const fromDev = index.resolve(util(dev, "caller"), "util", "helper");
  assert.equal(fromDev?.codePath, util(dev, "helper"));
  const fromTest = index.resolve(util(test1, "helper"), "util", "helper");
  assert.equal(fromTest?.codePath, util(test1, "helper"));
  assert.equal(index.resolve(util(test1, "helper"), "util", "caller"), undefined, "caller exists only in dev");
  assert.equal(index.resolve(util(other, "helper"), "util", "caller"), undefined);
});

test("commerce libraries resolve inside the caller's process", () => {
  const index = build();
  const fromCommerce = index.resolve(commerce(dev, "otherproc", "step"), "commerce", "step");
  assert.equal(fromCommerce?.location.process, "otherproc");
  const fromUtil = index.resolve(util(dev, "caller"), "commerce", "step");
  assert.ok(fromUtil !== undefined, "util callers see commerce scripts of their environment");
});

test("a marker directory defines the root", () => {
  const index = new WorkspaceIndex();
  index.setMarkerDirs(["/ws/acme"]);
  index.upsertFile(util(dev, "a"), "return 1;");
  index.upsertFile(util(test1, "a"), "return 2;");
  index.upsertFile(util(dev, "b"), "return util.a();");
  const resolved = index.resolve(util(dev, "b"), "util", "a");
  assert.ok(resolved !== undefined, "same root: resolves (first match)");
  assert.equal(index.roots().length, 1);
});

test("referencesTo lists call sites in the same environment only", () => {
  const index = build();
  const target = index.entry(util(dev, "helper"));
  assert.ok(target);
  const refs = index.referencesTo(target);
  assert.deepEqual(refs.map((r) => r.path).sort(), [commerce(dev, "oraclecpqo", "step"), util(dev, "caller")].sort());
  assert.ok(refs.every((r) => r.name === "helper" && r.kind === "util"));
});

test("removeFile drops scripts and updates resolution", () => {
  const index = build();
  index.removeFile(util(dev, "helper"));
  index.removeFile(utilMeta(dev, "helper"));
  assert.equal(index.resolve(util(dev, "caller"), "util", "helper"), undefined);
});

test("invalid meta is kept with errors rather than dropped", () => {
  const index = new WorkspaceIndex();
  index.upsertFile(util(dev, "broken"), "return 1;");
  index.upsertFile(utilMeta(dev, "broken"), "{oops");
  const entry = index.entry(util(dev, "broken"));
  assert.equal(entry?.meta, null);
  assert.ok((entry?.metaErrors.length ?? 0) > 0);
});

test("parseOf caches per text version and works for loose .bml files", () => {
  const index = new WorkspaceIndex();
  index.upsertFile("/loose/x.bml", "a = 1;");
  const first = index.parseOf("/loose/x.bml");
  assert.equal(index.parseOf("/loose/x.bml"), first);
  index.upsertFile("/loose/x.bml", "a = 2;");
  assert.notEqual(index.parseOf("/loose/x.bml"), first);
});

test("resolution is case-insensitive as a fallback", () => {
  const index = build();
  assert.equal(index.resolve(util(dev, "caller"), "util", "HELPER")?.codePath, util(dev, "helper"));
});
