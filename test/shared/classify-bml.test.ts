import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { classifyBmlSource } from "../../src/shared/classify-bml.ts";

describe("classifyBmlSource", () => {
  it("classifies as commerce when a known commerce attribute from metadata is used", () => {
    const code = 'total = netPrice_t * 1.1;\nreturn total;';
    const res = classifyBmlSource(code, new Set(["netPrice_t", "discount_l"]));
    assert.equal(res.kind, "commerce");
    assert.deepEqual(res.matchedAttributes, ["netPrice_t"]);
  });

  it("matches known commerce attributes case-insensitively", () => {
    const code = 'x = NETPRICE_T;';
    const res = classifyBmlSource(code, new Set(["netPrice_t"]));
    assert.equal(res.kind, "commerce");
    assert.equal(res.matchedAttributes.length, 1);
  });

  it("classifies as util when no commerce attributes from metadata are used", () => {
    const code = 'rs = bmql("SELECT PartNumber FROM Parts WHERE Active = \'Y\'");\nreturn rs;';
    const res = classifyBmlSource(code, new Set(["netPrice_t", "discount_l"]));
    assert.equal(res.kind, "util");
    assert.deepEqual(res.matchedAttributes, []);
  });

  it("falls back to _t/_l suffix detection when metadata attributes have not been fetched", () => {
    const res = classifyBmlSource("x = customAmount_t;", new Set());
    assert.equal(res.kind, "commerce");
    assert.deepEqual(res.matchedAttributes, ["customAmount_t"]);

    const utilRes = classifyBmlSource("x = amount + 1;", new Set());
    assert.equal(utilRes.kind, "util");
  });
});
