import { test } from "node:test";
import assert from "node:assert/strict";
import type { ParsedAttribute } from "../../src/shared/attributes.ts";
import {
  attributeMetadataStatus,
  formatAttributeTooltip,
  isMenuAttribute,
  typeGroups,
  usageTypeGroups,
} from "../../src/shared/attributes-explorer.ts";

function makeAttr(overrides: Partial<ParsedAttribute> & { variableName: string }): ParsedAttribute {
  return {
    label: overrides.label ?? overrides.variableName,
    description: overrides.description ?? "",
    userDefault: overrides.userDefault ?? null,
    variableName: overrides.variableName,
    type: overrides.type === undefined ? "Text" : overrides.type,
    usageType: overrides.usageType === undefined ? "General" : overrides.usageType,
    dateModified: overrides.dateModified ?? null,
    ...(overrides.menuItems !== undefined ? { menuItems: overrides.menuItems } : {}),
  };
}

test("attributeMetadataStatus classifies missing, invalid, and valid files", () => {
  assert.deepEqual(attributeMetadataStatus(null), { status: "missing" });
  assert.deepEqual(attributeMetadataStatus("{not-json"), { status: "invalid" });
  const ok = attributeMetadataStatus(
    JSON.stringify({
      processVarName: "oraclecpqo",
      transactionVarName: "transaction",
      transactionLineVarName: "transactionLine",
      transaction: [],
      transactionLine: [],
    }),
  );
  assert.equal(ok.status, "ok");
});

test("usageTypeGroups orders System first, General second, others A-Z, and missing as Other last", () => {
  const attrs = [
    makeAttr({ variableName: "z_t", usageType: "Zebra" }),
    makeAttr({ variableName: "n_t", usageType: null }),
    makeAttr({ variableName: "g_t", usageType: "General" }),
    makeAttr({ variableName: "a_t", usageType: "Alpha" }),
    makeAttr({ variableName: "s_t", usageType: "System" }),
  ];
  const groups = usageTypeGroups(attrs);
  assert.deepEqual(
    groups.map((g) => g.usageType),
    ["System", "General", "Alpha", "Zebra", "Other"],
  );
});

test("typeGroups orders types A-Z with Other last and sorts attributes by name or dateModified newest-first", () => {
  const attrs = [
    makeAttr({ variableName: "b_t", type: "Text", dateModified: "2024-01-10" }),
    makeAttr({ variableName: "a_t", type: "Text", dateModified: "2025-05-01" }),
    makeAttr({ variableName: "c_t", type: "Text", dateModified: null }),
    makeAttr({ variableName: "m_t", type: "Boolean", dateModified: "2024-06-01" }),
    makeAttr({ variableName: "u_t", type: null, dateModified: "2024-06-01" }),
  ];

  const byName = typeGroups(attrs, "name");
  assert.deepEqual(
    byName.map((g) => g.type),
    ["Boolean", "Text", "Other"],
  );
  assert.deepEqual(
    byName[1].attributes.map((a) => a.variableName),
    ["a_t", "b_t", "c_t"],
  );

  const byDate = typeGroups(attrs, "dateModified");
  assert.deepEqual(
    byDate[1].attributes.map((a) => a.variableName),
    ["a_t", "b_t", "c_t"],
  );

  const tieAttrs = [
    makeAttr({ variableName: "old_t", type: "Text", dateModified: "2023-01-01" }),
    makeAttr({ variableName: "new_t", type: "Text", dateModified: "2025-06-15" }),
    makeAttr({ variableName: "none_t", type: "Text", dateModified: null }),
  ];
  assert.deepEqual(
    typeGroups(tieAttrs, "dateModified")[0].attributes.map((a) => a.variableName),
    ["new_t", "old_t", "none_t"],
  );
});

test("isMenuAttribute detects Menu type and formatAttributeTooltip includes key metadata fields", () => {
  const menu = makeAttr({
    variableName: "status_t",
    label: "Status",
    description: "Current quote status",
    type: "Menu",
    usageType: "System",
    userDefault: "draft",
    dateModified: "2025-02-01",
    menuItems: [{ displayText: "Draft", value: "draft" }],
  });
  assert.equal(isMenuAttribute(menu), true);
  assert.equal(isMenuAttribute(makeAttr({ variableName: "x_t", type: "Text" })), false);

  const tip = formatAttributeTooltip(menu);
  assert.match(tip, /status_t/);
  assert.match(tip, /Current quote status/);
  assert.match(tip, /draft/);
  assert.match(tip, /2025-02-01/);
});
