// What the details of a user show: every stored property once, and every form in which CPQ can send a value.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readUser } from "../../src/shared/cpq-users.ts";
import { detailRows, userSections } from "../../src/shared/user-details.ts";

test("the sections have every property that is stored, and say when one is not known", () => {
  const user = readUser({ login: "ann", firstName: "Ann", jobTitle: null, lastLogin: "" }, "_host")!;
  const rows = userSections(user, "Acme").flatMap((section) => section.rows);
  // The groups and access permissions have lists of their own.
  assert.equal(rows.length, Object.keys(user).length - 2);
  const value = (title: string): string | undefined => rows.find(([name]) => name === title)?.[1];
  assert.deepEqual(["First name", "Last name", "Job title", "Last login", "Company"].map(value), ["Ann", "Not known", "(empty)", "Never", "Acme"]);
});

test("all details: words with their code, lists, parts, empty values, and no links", () => {
  const details = {
    login: "ann", fax: null, proxy: false, status: { value: 1, displayValue: "Active" }, address: { city: "Austin", lines: ["a", "b"] },
    groups: { items: [{ variableName: "sales" }], hasMore: true }, none: { items: [] }, links: [{ href: "https://x.example.com" }],
  };
  assert.deepEqual(detailRows(details), [
    ["login", "ann"], ["fax", "(empty)"], ["proxy", "false"], ["status", "Active (1)"], ["address > city", "Austin"], ["address > lines 1", "a"], ["address > lines 2", "b"],
    ["groups 1 > variableName", "sales"], ["groups", "CPQ has more of these than it sent."], ["none", "(empty)"],
  ]);
});
