import { test } from "node:test";
import assert from "node:assert/strict";
import { checkRewrite } from "../../src/shared/script-review-checks.ts";
import { DEFAULT_OPTIONS } from "../../src/shared/options.ts";
import { catalog, metaJson, utilPath } from "../helpers/script.ts";

const path = utilPath("calc_t");
const meta = metaJson("calc_t", { parameters: [{ name: "price", type: "Float", description: "" }] });

const check = (original: string, rewrite: string) => checkRewrite({ path, original, rewrite, meta, catalog, options: DEFAULT_OPTIONS });

const ORIGINAL = 'total = price * 2.0;\nlabel = "ok";\nreturn label;\n';

test("a rewrite that changes nothing the rules care about has no errors and no warnings", () => {
  const result = check(ORIGINAL, 'total = price * 2.0;\nlabel = "ok";\nreturn label;\n');
  assert.deepEqual(result, { errors: [], warnings: [] });
});

test("a syntax error in the rewrite is reported with its line, so Apply can be blocked", () => {
  const result = check(ORIGINAL, 'total = price * 2.0\nlabel = "ok";\nreturn label;\n');
  assert.equal(result.errors.length, 1);
  assert.match(result.errors[0], /^Line 1: /);
  assert.match(result.errors[0], /;/);
});

test("a problem the original already had is not blamed on the rewrite", () => {
  const original = 'unused = 1;\nreturn "ok";\n';
  const rewrite = 'unused = 1;\nreturn "fine";\n';
  assert.deepEqual(check(original, rewrite), { errors: [], warnings: [] });
});

test("a problem that only the rewrite has is listed as a warning with its line", () => {
  const result = check(ORIGINAL, 'total = price * 2.0;\nlabel = "ok";\nreturn label + missingName;\n');
  assert.equal(result.errors.length, 0);
  assert.equal(result.warnings.length, 1);
  assert.match(result.warnings[0], /Line 3: /);
  assert.match(result.warnings[0], /missingName/);
});

test("a util or commerce call the original did not make is reported", () => {
  const result = check(ORIGINAL, 'total = price * 2.0;\nlabel = util.helper(total);\nreturn label;\n');
  assert.ok(result.warnings.some((w) => /util\.helper/.test(w) && /new call/i.test(w)), result.warnings.join(" | "));
});

test("a call the original already made is not new", () => {
  const original = 'label = util.helper(price);\nreturn label;\n';
  const rewrite = 'label = util.helper(price);\nreturn label;\n';
  assert.equal(check(original, rewrite).warnings.filter((w) => /new call/i.test(w)).length, 0);
});
