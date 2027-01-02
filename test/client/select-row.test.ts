// Selecting the row of a script while the Explorer is painted again.
import { test } from "node:test";
import assert from "node:assert/strict";
import { selectRow } from "../../src/client/select-row.ts";
import type { RowView } from "../../src/client/select-row.ts";
import type { BmlTreeNode } from "../../src/client/bml-tree-view.ts";

const row: BmlTreeNode = { kind: "script", label: "total", path: "/total" };

/** Selects the row only from the given try on; before that it fails, or does nothing. */
function viewThatWorksAt(attempt: number, isRefused: boolean): RowView & { tries: number } {
  const view = {
    tries: 0,
    selection: [] as BmlTreeNode[],
    reveal: async (node: BmlTreeNode) => {
      if (++view.tries >= attempt) view.selection = [node];
      else if (isRefused) throw new Error("Cannot resolve tree item");
    },
  };
  return view;
}

test("a selection that is refused or lost is tried again, and stops when the row is selected", async () => {
  for (const isRefused of [true, false]) {
    const view = viewThatWorksAt(3, isRefused);
    assert.equal(await selectRow(view, () => row, 0), true);
    assert.equal(view.tries, 3);
  }
});

test("a row without a path is known by its ID, and two rows without either are never the same", async () => {
  const user = (rowId?: string): BmlTreeNode => ({ kind: "cpqUser", label: "Same name", rowId });
  const selecting = (selected: BmlTreeNode): RowView => ({ selection: [selected], reveal: async () => undefined });
  assert.equal(await selectRow(selecting(user("a")), () => user("a"), 0), true);
  assert.equal(await selectRow(selecting(user("b")), () => user("a"), 0), false);
  assert.equal(await selectRow(selecting(user()), () => user(), 0), false);
  assert.equal(await selectRow(selecting(user("a")), () => row, 0), false);
});

test("it gives up after some tries, and does nothing for a script without a row", async () => {
  const view = viewThatWorksAt(99, true);
  assert.equal(await selectRow(view, () => row, 0), false);
  assert.equal(view.tries, 5);
  assert.equal(await selectRow(view, () => null, 0), false);
  assert.equal(view.tries, 5);
});
