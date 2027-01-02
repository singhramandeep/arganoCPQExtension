// What the scripts that try the calls for users may show of an answer of CPQ: field names, JSON types, counts, the codes of
// status and type with their words, and messages without the values that are known to be personal. Never a value or a body.

export type Json = Record<string, unknown>;
export const isObject = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value);
/** The list in an answer, or in a part of it such as `groups`. Null when there is none. */
export const itemsOf = (value: unknown): Json[] | null => (isObject(value) && Array.isArray(value.items) ? value.items.filter(isObject) : null);

const REMOVED = "[removed]";
/** Codes, and what links to other parts of the answer. Everything else that is a text counts as personal. */
const NOT_PERSONAL = new Set(["value", "displayValue", "type", "status", "links", "icon", "languageCode", "currencyCode"]);
/** Parts of a name such as `test.user` that say nothing about a person, and that messages need. */
const COMMON_WORDS = new Set("access admin and already cannot com company does email error exist field for from group groups has invalid length login must name not password required status test than that the this type user users value with".split(" "));
/** Fields in Oracle's documentation that could also be the name of something on a site. */
const FIELDS = new Set(("accessPermissions checked company count currency dateAdded dateFormat dateModified email emailPassword enabledForSso externalSsoId fax firstName groups hasAccess hasMore items jobTitle label language lastLogin lastName limit links login loginName name numberFormat oauthClientId offset op operations password path phone readOnly segments status timeZone title totalResults type units value variableName displayValue").split(" "));
const DATE = /^\d{4}-\d\d-\d\d[T ]/;

const escaped = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The values that were seen in an answer, typed or sent. */
export class PersonalValues {
  private readonly values = new Set<string>();
  private readonly words = new Set<string>();

  learn(value: unknown): void {
    if (typeof value === "string") this.learnText(value.trim());
    else if (Array.isArray(value)) value.forEach((item) => this.learn(item));
    else if (isObject(value)) Object.entries(value).forEach(([key, item]) => (NOT_PERSONAL.has(key) && !isObject(item) ? undefined : this.learn(item)));
  }

  private learnText(text: string): void {
    if (text === "" || text === "_host" || DATE.test(text)) return;
    this.values.add(text.toLowerCase()).add(encodeURIComponent(text).toLowerCase());
    for (const word of text.toLowerCase().split(/[^\p{L}\p{N}]+/u)) if (word.length > 2 && !COMMON_WORDS.has(word)) this.words.add(word);
  }

  has(text: string): boolean {
    return this.values.has(text.toLowerCase());
  }

  remove(text: string): string {
    const lower = text.toLowerCase();
    const found = [...new Set([...this.values, ...this.words])].filter((value) => lower.includes(value)).sort((a, b) => b.length - a.length);
    let clean = text;
    for (const value of found) {
      // A short value, or one part of a name, counts only as a whole word: "ann" is not in "cannot".
      const isWhole = value.length < 5 || !this.values.has(value);
      clean = clean.replace(new RegExp(isWhole ? `(?<![\\p{L}\\p{N}])${escaped(value)}(?![\\p{L}\\p{N}])` : escaped(value), "giu"), REMOVED);
    }
    return clean;
  }
}

/** URLs and emails, also those that are not known. Safe for every line of a report. */
export const withoutLinks = (text: string): string => text.replace(/\b[a-z][a-z\d+.-]*:\/\/[^\s"'<>,)]+/gi, REMOVED).replace(/[^\s@"'<>(,;:]+@[^\s@"'<>),;:]+/g, REMOVED);

/** Also hosts and long numbers. Only for texts of CPQ, because a count or a path of fields can look like one. */
export function withoutAddresses(text: string): string {
  return withoutLinks(text)
    .replace(/\b(?:[a-z\d-]+\.)+(?:com|net|org|io|cloud|local|internal|example|[a-z]{2})\b/gi, REMOVED)
    .replace(/\d{5,}/g, REMOVED);
}

const withoutQuotes = (text: string): string =>
  text.replace(/(?<![\p{L}\p{N}])(["'`‘“])([^"'`’”]{1,200})["'`’”]/gu, (all, _quote: string, inside: string) => (FIELDS.has(inside) ? all : REMOVED));

const MESSAGE_FIELDS = ["title", "detail", "message", "error", "errorMessage", "error_description"];
const LIST_FIELDS = ["o:errorDetails", "errorDetails", "errors"];

function messagesIn(body: Json): string[] {
  const own = MESSAGE_FIELDS.map((field) => body[field]).filter((text): text is string => typeof text === "string" && text.trim() !== "");
  const inLists = LIST_FIELDS.flatMap((field) => (Array.isArray(body[field]) ? body[field] : [])).filter(isObject);
  return [...own, ...inLists.flatMap((item) => MESSAGE_FIELDS.map((field) => item[field]).filter((text): text is string => typeof text === "string"))];
}

/** What CPQ says about a refusal. Null when the answer has no message in a field that is known. */
export function problemText(body: unknown, personal: PersonalValues): string | null {
  const messages = isObject(body) ? [...new Set(messagesIn(body))] : [];
  if (messages.length === 0) return null;
  const clean = withoutQuotes(withoutAddresses(personal.remove(messages.join(": ")))).replace(/<[^>]*>/g, " ").replace(/\s+/g, " ");
  return clean.replace(/\[removed\](?:[\s.-]*\[removed\])+/g, REMOVED).slice(0, 300).trim();
}

export const jsonType = (value: unknown): string => (value === null ? "null" : Array.isArray(value) ? "array" : typeof value);

/** The name of a field, unless it is no plain name or could be a value. */
export const fieldName = (key: string, personal: PersonalValues): string => (FIELDS.has(key) || (/^[A-Za-z_][\w:-]{0,60}$/.test(key) && !personal.has(key)) ? key : "(other field)");

/** One line for each field: its path, JSON types and how often it was there. The links of Oracle are left out. */
export function shapeLines(values: readonly unknown[], personal: PersonalValues): string[] {
  const fields = new Map<string, { types: Set<string>; count: number }>();
  const add = (path: string, value: unknown): void => {
    const short = path.replace(/(?:segments\.items\[\]\.)+(?=segments\.items\[\])/g, "");
    const field = fields.get(short) ?? { types: new Set<string>(), count: 0 };
    field.types.add(jsonType(value));
    field.count++;
    fields.set(short, field);
    if (Array.isArray(value)) value.forEach((item) => add(`${path}[]`, item));
    else if (isObject(value)) addFields(`${path}.`, value);
  };
  const addFields = (before: string, value: Json): void => {
    for (const [key, item] of Object.entries(value)) if (key !== "links") add(before + fieldName(key, personal), item);
  };
  values.filter(isObject).forEach((value) => addFields("", value));
  return [...fields].sort(([a], [b]) => (a < b ? -1 : 1)).map(([path, { types, count }]) => `${path}: ${[...types].sort().join(" | ")} (${count})`);
}

/** One code of CPQ, such as `number 1 = Active`. Only for status and type. */
export function codeText(code: unknown): string {
  if (code === undefined) return "not sent";
  const show = (value: unknown): string => (typeof value === "string" || typeof value === "number" || typeof value === "boolean" ? withoutAddresses(String(value)).slice(0, 60) : "");
  if (!isObject(code)) return `${jsonType(code)} ${show(code)}`.trim();
  return `${jsonType(code.value)} ${show(code.value)} = ${typeof code.displayValue === "string" ? show(code.displayValue) : "no word"}`;
}

export function countLines(texts: readonly string[]): string[] {
  const counts = new Map<string, number>();
  for (const text of texts) counts.set(text, (counts.get(text) ?? 0) + 1);
  return [...counts].map(([text, count]) => `${text} (${count})`);
}

export const codeLines = (items: readonly Json[], field: "status" | "type"): string[] => countLines(items.map((item) => codeText(item[field])));
