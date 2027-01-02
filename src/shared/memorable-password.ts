// Passwords for CPQ users that are easy to remember, such as River-Candle-Forest-Tiger-42, and the warnings for a typed one.
// The caller passes crypto.randomInt in. Never use another source of random numbers here, and never log a password.
// The words are in resources/password-words.json. They were written for this extension, not taken from a published list.

/** A whole number from `min` up to, but not including, `max`, as `crypto.randomInt` gives it. */
export type RandomInt = (min: number, max: number) => number;

/** The user that gets the password. A value that is not known yet is empty. */
export interface PasswordUser {
  login: string;
  firstName: string;
  lastName: string;
}

const WORD_COUNT = 4;

/** With fewer words a password is too easy to guess. */
const MIN_WORDS = 2048;

/** The sign of the password: it stands between the words and before the number. */
const SIGN = "-";

const MIN_TYPED_LENGTH = 12;

/** A shorter name, such as Li, is in many passwords by chance. */
const MIN_NAME_LENGTH = 3;

const capitalized = (word: string): string => word[0].toUpperCase() + word.slice(1);

/** Each word is drawn on its own, so the same word can come twice: leaving that out would make the password easier to guess. */
export function generatePassword(words: readonly string[], randomInt: RandomInt): string {
  if (words.length < MIN_WORDS) throw new Error(`The word list has ${words.length} words, and a password needs at least ${MIN_WORDS} to choose from.`);
  const chosen = Array.from({ length: WORD_COUNT }, () => capitalized(words[randomInt(0, words.length)]));
  return [...chosen, randomInt(10, 100)].join(SIGN);
}

/** Why what was typed twice cannot be used, or null. */
export function passwordProblem(first: string, second: string): string | null {
  if (first === "") return "Type a password or select Generate.";
  return first === second ? null : "The two passwords are not the same.";
}

const comparable = (text: string): string => text.normalize("NFC").toLowerCase().trim();

/** `Mary Ann` is found as it is written, as `maryann`, and as `mary` or `ann` alone. */
function formsOfName(name: string): string[] {
  const written = comparable(name);
  const parts = written.split(/[^\p{L}\p{N}]+/u);
  return [written, parts.join(""), ...parts];
}

/** What is weak about a password that the user typed. They are warnings: CPQ decides what it accepts. */
export function passwordWarnings(password: string, user: PasswordUser): string[] {
  if (password === "") return [];
  const typed = comparable(password);
  const holds = (text: string): boolean => text.length >= MIN_NAME_LENGTH && typed.includes(text);
  return [
    ...([...password].length < MIN_TYPED_LENGTH ? [`The password is shorter than ${MIN_TYPED_LENGTH} characters.`] : []),
    ...(holds(comparable(user.login)) ? ["The password holds the login."] : []),
    ...([user.firstName, user.lastName].flatMap(formsOfName).some(holds) ? ["The password holds the name of the user."] : []),
  ];
}
