// The password part of a page: generate, judge, copy, and that it keeps no password (decision 68, acceptance X and Y).
import { output, reset, seen } from "../helpers/vscode-stub.ts";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, test } from "node:test";

const { chosenPassword, PasswordPart } = await import("../../src/client/password-part.ts");

const RESOURCES = join(import.meta.dirname, "../../resources");
const TYPED = "nora-Secret";
let posted: { type: string; value?: string }[];
const partWith = (resources = RESOURCES) => new PasswordPart({ resources, output, post: async (message) => void posted.push(message as { type: string }), user: () => ({ login: "nora", firstName: "Nora", lastName: "Novak" }) });

beforeEach(() => {
  reset();
  posted = [];
});

test("a generated password has four words of the list, a number and a sign, and each click gives another one (X)", async () => {
  const part = partWith();
  const words = new Set(JSON.parse(readFileSync(join(RESOURCES, "password-words.json"), "utf8")) as string[]);
  for (let i = 0; i < 20; i++) assert.equal(await part.receive({ type: "generatePassword" }), true);
  const values = posted.map(({ type, value = "" }) => (assert.equal(type, "password"), value));
  assert.equal(new Set(values).size, 20);
  for (const value of values) {
    const [, text, number] = /^((?:[A-Z][a-z]+-){4})(\d\d)$/.exec(value) ?? [];
    assert.ok(number, value);
    assert.ok(text.slice(0, -1).split("-").every((word) => words.has(word.toLowerCase())), value);
  }
  const source = readFileSync(join(import.meta.dirname, "../../src/client/password-part.ts"), "utf8");
  assert.match(source, /import \{ randomInt \} from "node:crypto"/);
  assert.match(source, /generatePassword\([^;]*, randomInt\)/);
  assert.doesNotMatch(source, /Math\s*\.\s*random/);
});

test("a password is needed twice, and one that is easy to guess has warnings", async () => {
  const part = partWith();
  assert.match(part.problem ?? "", /Type a password or select Generate/);
  await part.receive({ type: "judgePassword", first: TYPED, second: "" });
  assert.match(part.problem ?? "", /not the same/);
  await part.receive({ type: "judgePassword", first: TYPED, second: TYPED });
  assert.equal(part.problem, null);
  assert.match(part.warnings.join(" "), /shorter than 12.*holds the login.*holds the name/);
  part.reset();
  assert.deepEqual([part.problem === null, part.warnings], [false, []]);
});

test("the part never keeps the password, and copies only what the page sends (Y)", async () => {
  const part = partWith();
  await part.receive({ type: "judgePassword", first: TYPED, second: TYPED });
  await part.receive({ type: "copyPassword", value: TYPED });
  assert.equal(seen.clipboard, TYPED);
  assert.doesNotMatch(JSON.stringify([part.problem, part.warnings, part.parts(), posted, seen.messages, seen.logs]), /Secret/);
  assert.ok(!Object.values(part).some((value) => JSON.stringify(value)?.includes("Secret")));
  assert.equal(await part.receive({ type: "other" }), false);
});

test("the password of a message counts only when it is there twice", () => {
  const read = (password: unknown) => chosenPassword({ password });
  assert.deepEqual(read({ first: TYPED, second: TYPED, isEmailed: true }), { value: TYPED, isEmailed: true });
  assert.equal(read({ first: TYPED, second: TYPED, isEmailed: "yes" })?.isEmailed, false);
  for (const wrong of [undefined, null, "x", {}, { first: "", second: "" }, { first: TYPED, second: "x" }, { first: 1, second: 1 }]) assert.equal(read(wrong), null);
});

test("without the words the user is told to type a password", async () => {
  assert.equal(await partWith(join(RESOURCES, "nowhere")).receive({ type: "generatePassword" }), true);
  assert.deepEqual(posted, []);
  assert.match(seen.messages[0], /Type a password instead/);
  assert.match(seen.logs[0], /words for passwords/);
});
