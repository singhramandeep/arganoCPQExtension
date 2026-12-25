import { mock, test } from "node:test";
import assert from "node:assert/strict";
import { steadyState } from "../../src/client/steady-state.ts";

/** Global storage as VS Code keeps it: one object for all keys, and what was stored comes back later over it. */
function vscodeStorage() {
  let value: Record<string, unknown> = {};
  const echoes: Record<string, unknown>[] = [];
  return {
    state: {
      get: (key: string, fallback?: unknown) => value[key] ?? fallback,
      update: async (key: string, next: unknown) => {
        value = { ...value, [key]: next };
        echoes.push(value);
      },
    } as never,
    /** The oldest change comes back. */
    echo: () => void (value = echoes.shift() ?? value),
    stored: () => value,
  };
}

test("a value that was just written is read back, also while an older one comes back over it", async () => {
  const { state, echo, stored } = vscodeStorage();
  const steady = steadyState(state);
  await steady.update("record", { processes: null });
  await steady.update("record", { processes: 1 });
  echo();
  assert.deepEqual(stored(), { record: { processes: null } }, "VS Code itself gives the old value now");
  assert.deepEqual(steady.get("record"), { processes: 1 });
});

test("writing another key while an older value is back does not store that older value", async () => {
  const { state, echo, stored } = vscodeStorage();
  const steady = steadyState(state);
  await steady.update("a", 1);
  await steady.update("a", 2);
  echo();
  await steady.update("b", 3);
  assert.deepEqual(stored(), { a: 2, b: 3 });
});

test("later on the storage counts again, so a change from another window is seen", async () => {
  mock.timers.enable({ apis: ["Date"], now: 1000 });
  try {
    const { state } = vscodeStorage();
    const steady = steadyState(state);
    await steady.update("a", "here");
    await (state as { update: (key: string, value: unknown) => Promise<void> }).update("a", "other window");
    assert.equal(steady.get("a"), "here");
    mock.timers.tick(5000);
    assert.equal(steady.get("a"), "other window");
  } finally {
    mock.timers.reset();
  }
});

test("defaults, removed values and changed objects behave as in VS Code", async () => {
  const { state } = vscodeStorage();
  const steady = steadyState(state);
  assert.equal(steady.get("a", "none"), "none");
  const value = { list: [1] };
  await steady.update("a", value);
  value.list.push(2);
  assert.deepEqual(steady.get("a"), { list: [1] });
  await steady.update("a", undefined);
  assert.equal(steady.get("a", "none"), "none");
  assert.equal(steadyState(state), steady, "one object for one storage");
});
