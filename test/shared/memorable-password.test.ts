// Memorable passwords for CPQ users: the word list, the format and the warnings for a typed one.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { randomInt } from "node:crypto";
import { readFileSync } from "node:fs";
import { generatePassword, passwordWarnings } from "../../src/shared/memorable-password.ts";

const read = (path: string): string => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");
const WORDS = JSON.parse(read("resources/password-words.json")) as string[];

/** Random numbers that the test decides, one after the other. */
const numbers = (...values: number[]) => (): number => values.shift() ?? assert.fail("asked for too many random numbers");

/** One letter more, less or different: such words are easily confused. */
function differByOneLetter(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  let same = 0;
  while (same < short.length && short[same] === long[same]) same++;
  return short.slice(same + (short.length === long.length ? 1 : 0)) === long.slice(same + 1);
}

describe("the word list", () => {
  it("has at least 2,048 words, each one once", () => {
    assert.ok(WORDS.length >= 2048, `${WORDS.length} words`);
    assert.equal(new Set(WORDS).size, WORDS.length);
  });

  it("has only short words in small letters, in alphabetical order", () => {
    assert.deepEqual(WORDS.filter((word) => !/^[a-z]{4,8}$/.test(word)), []);
    assert.deepEqual(WORDS, [...WORDS].sort());
  });

  it("has no two words that differ by one letter, and no plural of another word", () => {
    const close = WORDS.flatMap((a, i) => WORDS.slice(i + 1).filter((b) => differByOneLetter(a, b)).map((b) => `${a}/${b}`));
    assert.deepEqual(close, []);
    const known = new Set(WORDS);
    assert.deepEqual(WORDS.filter((word) => known.has(word.replace(/es$/, "")) && word.endsWith("es")), []);
    assert.deepEqual(WORDS.filter((word) => word.endsWith("ies") && known.has(word.replace(/ies$/, "y"))), []);
  });

  it("has no word that sounds like another common word", () => {
    const soundAlike = "bare bear board bread break cellar cereal council desert flour flower hair hole horse knight mail meat medal metal morning pair peace piece plane rain road root sail scene stair steel sweet tail time waist weather week whale wood write".split(" ");
    assert.deepEqual(soundAlike.filter((word) => WORDS.includes(word)), []);
  });

  it("is in the package, by its exact name", () => {
    assert.ok(read(".vscodeignore").split(/\r?\n/).includes("!resources/password-words.json"));
  });
});

describe("generatePassword", () => {
  const at = (word: string): number => WORDS.indexOf(word);

  it("joins four words with capitals and a number of two digits with hyphens", () => {
    assert.equal(generatePassword(WORDS, numbers(at("river"), at("candle"), at("forest"), at("tiger"), 42)), "River-Candle-Forest-Tiger-42");
  });

  it("can give every word of the list and every number from 10 to 99", () => {
    const first = generatePassword(WORDS, (min) => min);
    const last = generatePassword(WORDS, (_min, max) => max - 1);
    assert.deepEqual([first, last], ["Abacus-Abacus-Abacus-Abacus-10", "Zucchini-Zucchini-Zucchini-Zucchini-99"]);
  });

  it("gives 1,000 different passwords of four words of the list, a number and a sign", () => {
    const known = new Set(WORDS);
    const passwords = Array.from({ length: 1000 }, () => generatePassword(WORDS, randomInt));
    assert.equal(new Set(passwords).size, 1000);
    for (const password of passwords) {
      assert.match(password, /^(?:[A-Z][a-z]+-){4}[1-9][0-9]$/);
      assert.ok(password.split("-").slice(0, 4).every((word) => known.has(word.toLowerCase())), password);
    }
  });

  it("refuses a list that is too short to be safe", () => {
    assert.throws(() => generatePassword(WORDS.slice(0, 2047), randomInt), /2047 words/);
  });

  it("uses no Math.random", () => {
    assert.doesNotMatch(read("src/shared/memorable-password.ts"), /Math\s*\.\s*random/);
  });
});

describe("passwordWarnings", () => {
  const JONES = { login: "jjones", firstName: "Mary Ann", lastName: "O'Neill" };
  const SHORT = "The password is shorter than 12 characters.";
  const LOGIN = "The password holds the login.";
  const NAME = "The password holds the name of the user.";

  const CASES: [what: string, password: string, expected: string[]][] = [
    ["12 characters are enough", "qwzx-8351-kp", []],
    ["11 characters are not", "qwzx-8351-k", [SHORT]],
    ["an emoji is one character", "qwzx-8351-😀", [SHORT]],
    ["the login, in any letters", "xx-JJones-2027", [LOGIN]],
    ["a part of the first name", "summer-mary-2027", [NAME]],
    ["the last name as it is written", "summer-o'neill-27", [NAME]],
    ["the last name without its sign", "summer-oneill-27", [NAME]],
    ["the first name without its space", "summer-MaryAnn-27", [NAME]],
    ["everything at once", "jjones-Mary", [SHORT, LOGIN, NAME]],
  ];
  for (const [what, password, expected] of CASES) it(what, () => assert.deepEqual(passwordWarnings(password, JONES), expected));

  it("nothing is typed yet: no warning", () => {
    assert.deepEqual(passwordWarnings("", JONES), []);
  });

  it("an empty login or name, and one of two letters, are in no password", () => {
    assert.deepEqual(passwordWarnings("qwzx-8351-kp", { login: "", firstName: "", lastName: "" }), []);
    assert.deepEqual(passwordWarnings("bolt-8351-kp", { login: "", firstName: "Bo", lastName: "Li" }), []);
  });

  it("finds a name with accents however it was typed", () => {
    assert.deepEqual(passwordWarnings("summer-rene\u0301-2027", { login: "", firstName: "Ren\u00e9", lastName: "" }), [NAME]);
  });

  it("never repeats the password", () => {
    assert.ok(passwordWarnings("jjones-Mary", JONES).every((text) => !text.includes("jjones")));
  });
});
