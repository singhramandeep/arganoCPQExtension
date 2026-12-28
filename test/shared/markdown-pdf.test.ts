import assert from "node:assert/strict";
import { test } from "node:test";
import { markdownPdf } from "../../src/shared/markdown-pdf.ts";

const DOCUMENT = `# Developer document: sum\\_c

_Written by Test on 2026-12-29._

## Contents

- [Segments](#segments)

## Dependencies

| Touchpoint | Used here |
|---|---|
| Parameters | \`a (Integer)\` |

## Segments

### 1. Loop: Add

Lines 1 to 60

\`\`\`bml
${Array.from({ length: 60 }, (_, i) => `x = x + ${i};`).join("\n")}
\`\`\`

- **What it does:** Adds *all* values
  - deeper

See [the script](../a.bml) and [Oracle](https://docs.oracle.com/).
`;

/** The text of the PDF as it is written, without the way it is split. */
const textOf = (pdf: Uint8Array): string => [...Buffer.from(pdf).toString("latin1").matchAll(/\(((?:\\.|[^\\()])*)\) Tj/g)].map((m) => m[1].replace(/\\(.)/g, "$1")).join("\n");

test("the PDF has the text of the document without Markdown, and its whole code", () => {
  const pdf = markdownPdf(DOCUMENT, { fallbackTitle: "sum_c", place: "Acme / DEV" });
  assert.equal(Buffer.from(pdf.slice(0, 5)).toString("latin1"), "%PDF-");
  const text = textOf(pdf);
  for (const part of ["Developer document: sum_c", "Acme / DEV", "a (Integer)", "1. Loop: Add", "What it does: Adds all values", "deeper", "See the script and Oracle (https://docs.oracle.com/)."]) assert.ok(text.includes(part), part);
  for (let i = 0; i < 60; i++) assert.ok(text.includes(`x = x + ${i};`), `line ${i}`);
  assert.doesNotMatch(text, /Contents|\*\*|\.\.\/a\.bml/);
  assert.doesNotMatch(text, /cannot be printed/);
});

test("characters that cannot be printed are question marks, and the first page says so", () => {
  const text = textOf(markdownPdf("Größe", { fallbackTitle: "x", place: "" }));
  assert.match(text, /Gr\?\?e/);
  assert.match(text, /cannot be printed/);
});
