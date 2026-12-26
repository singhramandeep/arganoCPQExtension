// The review of a search result holds customer code and stays in memory. All names here are made up.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import type { Uri } from "vscode";
import { env, output, reset } from "../helpers/vscode-stub.ts";
import type { StoredReview } from "../../src/shared/script-review-store.ts";

const vscode = await import("vscode");
const { isKeptInMemory, writeSavedReview } = await import("../../src/client/script-review-store-io.ts");

beforeEach(() => reset());

test("the review of a search result is never written to a file", async () => {
  const file = vscode.Uri.file(join(env, "all-code", "Util Library Function", "trim.bml"));
  const result = { ...file, scheme: "argano-bml-result", fsPath: file.fsPath } as Uri;
  assert.equal(isKeptInMemory(file), false);
  assert.equal(isKeptInMemory(result), true);
  assert.match((await writeSavedReview(result, {} as StoredReview, output)) ?? "", /stays in memory/);
  assert.equal(existsSync(join(env, "metadata", "script-reviews.json")), false);
});
