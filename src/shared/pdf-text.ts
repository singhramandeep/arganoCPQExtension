// What the PDFs of the extension share: the colours, the characters they can print, and boxes of code that fit on a page. Pure.

import type { PdfBlock, Rgb } from "./pdf-writer.ts";

/** What the fonts of the PDF have; the writer turns these typographic characters into plain ones. */
const CAN_PRINT = /[\x20-\x7E\t\r\n\u2013\u2014\u2018\u2019\u201C\u201D\u2022\u00D7]/;

export const forPdf = (text: string): string => [...text.replace(/\t/g, "  ")].map((char) => (CAN_PRINT.test(char) ? char : "?")).join("");

/** The characters that a PDF would show as "?", each once. */
export const unprintableIn = (text: string): string[] => [...new Set(text)].filter((char) => !CAN_PRINT.test(char));

/** The lines of the question before a PDF that cannot print these characters. */
export const unprintableText = (missing: readonly string[]): string =>
  `They would be "?" in the PDF: ${missing.slice(0, 20).join(" ")}${missing.length > 20 ? " ..." : ""}\n\nMarkdown shows them all.`;

export const PDF_COLORS = {
  navy: [0.039, 0.133, 0.251],
  blue: [0, 0.467, 0.784],
  ice: [0.941, 0.961, 0.98],
  border: [0.81, 0.85, 0.9],
  text: [0.118, 0.161, 0.231],
  muted: [0.392, 0.455, 0.545],
  amber: [0.706, 0.325, 0.035],
  green: [0.082, 0.502, 0.239],
} as const satisfies Record<string, Rgb>;

export const NOT_PRINTED_NOTE = 'Some characters cannot be printed in this PDF and are shown as "?". The Markdown version has them.';

/** A box of code cannot go over the end of a page. */
const BOX_LINES = 25;
/** The writer breaks a line of code after about this many characters. */
const BOX_WIDTH = 100;

/** Pieces that fit on a page, also when one line is very long. */
function boxes(lines: readonly string[]): string[][] {
  const pieces = lines.flatMap((line) => {
    const text = forPdf(line);
    return text.length <= BOX_WIDTH ? [text] : Array.from({ length: Math.ceil(text.length / BOX_WIDTH) }, (_, i) => text.slice(i * BOX_WIDTH, (i + 1) * BOX_WIDTH));
  });
  return Array.from({ length: Math.ceil(pieces.length / BOX_LINES) }, (_, i) => pieces.slice(i * BOX_LINES, (i + 1) * BOX_LINES));
}

export const codeBoxes = (label: string, lines: readonly string[], accent: Rgb): PdfBlock[] =>
  boxes(lines).map((part, at) => ({ kind: "codeBox", label: at === 0 ? label : `${label} (continued)`, lines: part, bg: PDF_COLORS.ice, accent, labelColor: PDF_COLORS.muted, codeColor: PDF_COLORS.text }));
