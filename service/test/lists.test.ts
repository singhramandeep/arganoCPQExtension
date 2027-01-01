// The database keeps its own copy of the lists of the contract, because SQL cannot read TypeScript.

import assert from "node:assert/strict";
import { test } from "node:test";
import * as contract from "../../src/shared/service-contract.ts";
import { TestDatabase } from "./database.ts";

test("the lists in the database are those of the contract", async () => {
  const { db } = await TestDatabase.open();
  for (const [list, expected] of [["permissions", contract.PERMISSIONS], ["editors", contract.EDITORS], ["reasons", contract.REASON_CODES]] as const) {
    const { rows } = await db.query<{ items: string[] }>("select access.allowed($1) as items", [list]);
    assert.deepEqual([...rows[0].items].sort(), [...expected].sort(), list);
  }
});
