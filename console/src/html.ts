// HTML that is safe by default: every value in html`…` becomes text, unless it is HTML that html`…` made. Names, machines and
// scripts come from users, so nothing else may write to the page.

export class Html {
  readonly text: string;
  constructor(text: string) {
    this.text = text;
  }
}

type Value = Html | string | number | false | null | undefined | readonly (Html | false | null | undefined)[];

export const escape = (value: string): string => value.replace(/[&<>"'`]/g, (char) => `&#${char.charCodeAt(0)};`);

function textOf(value: Value): string {
  if (value === null || value === undefined || value === false) return "";
  if (value instanceof Html) return value.text;
  if (typeof value === "string" || typeof value === "number") return escape(String(value));
  return value.map(textOf).join("");
}

export const html = (parts: TemplateStringsArray, ...values: Value[]): Html => new Html(parts.map((part, at) => `${part}${at < values.length ? textOf(values[at]) : ""}`).join(""));
