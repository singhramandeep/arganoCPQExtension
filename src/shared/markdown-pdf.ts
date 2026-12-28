// Turns a saved developer document (Markdown) into a PDF, without a model. Pure.

import { Lexer } from "marked";
import type { Token, Tokens } from "marked";
import { codeBoxes, forPdf, NOT_PRINTED_NOTE, PDF_COLORS, unprintableIn } from "./pdf-text.ts";
import { buildStyledPdfDocument } from "./pdf-writer.ts";
import type { PdfBlock } from "./pdf-writer.ts";

const { navy, blue, ice, border, text: ink, muted, amber } = PDF_COLORS;

/** The text without its Markdown. A link keeps its address only when it leads to the web: a path means nothing in a PDF. */
function inline(tokens: readonly Token[] | undefined): string {
  return (tokens ?? [])
    .map((token): string => {
      if (token.type === "br") return " ";
      const words = "tokens" in token && token.tokens !== undefined ? inline(token.tokens) : "text" in token ? String(token.text) : "";
      return token.type === "link" && /^https?:/i.test(String(token.href)) && token.href !== words ? `${words} (${String(token.href)})` : words;
    })
    .join("");
}

const words = (text: string): string => forPdf(text.replace(/\s+/g, " ").trim());

function tableBlock({ header, rows }: Tokens.Table): PdfBlock {
  const cells = [header, ...rows].map((row) => row.map((cell) => words(inline(cell.tokens))));
  // A column gets room by its longest text, but every column stays readable.
  const lengths = header.map((_, at) => Math.min(60, Math.max(12, ...cells.map((row) => row[at]?.length ?? 0))));
  const total = lengths.reduce((sum, length) => sum + length, 0);
  return {
    kind: "table",
    columns: cells[0].map((title, at) => ({ header: title, width: lengths[at] / total })),
    rows: cells.slice(1).map((row) => row.map((text, at) => (at === 0 ? { text, bold: true } : text))),
    headerBg: navy,
    stripeBg: ice,
    border,
    textColor: ink,
  };
}

function listBlocks({ items, ordered }: Tokens.List, depth = 0): PdfBlock[] {
  return items.flatMap((item, at): PdfBlock[] => {
    const lists = item.tokens.filter((token): token is Tokens.List => token.type === "list");
    const own = words(inline(item.tokens.filter((token) => token.type !== "list")));
    return [{ kind: "paragraph", text: `${ordered ? `${at + 1}.` : "\u2022"} ${own}`, color: ink, indent: 10 + depth * 12 }, ...lists.flatMap((list) => listBlocks(list, depth + 1))];
  });
}

/** The blocks after the title. The contents list is left out: its links do not work in a PDF. */
function blocksOf(tokens: readonly Token[]): PdfBlock[] {
  let isContents = false;
  let line = "";
  return tokens.flatMap((token): PdfBlock[] => {
    if (token.type === "heading") {
      const { depth, tokens: title } = token as Tokens.Heading;
      const heading = words(inline(title));
      isContents = depth === 2 && heading === "Contents";
      line = heading;
      if (depth === 1 || isContents) return [];
      return depth === 2 ? [{ kind: "section", title: heading, color: navy, accent: blue }] : [{ kind: "paragraph", text: heading, color: navy, font: "F2", size: 11, gapAfter: 4 }];
    }
    if (isContents) return [];
    if (token.type === "code") return codeBoxes(line === "" ? "Code" : line, String((token as Tokens.Code).text).split("\n"), blue);
    if (token.type === "table") return [tableBlock(token as Tokens.Table)];
    if (token.type === "list") return listBlocks(token as Tokens.List);
    if (token.type === "blockquote") return blocksOf((token as Tokens.Blockquote).tokens);
    if (token.type !== "paragraph" && token.type !== "text") return [];
    const { tokens: parts, text } = token as Tokens.Paragraph;
    const paragraph = words(parts === undefined ? text : inline(parts));
    line = paragraph.length <= 80 ? paragraph : line;
    const isNote = parts?.length === 1 && parts[0].type === "em";
    return paragraph === "" ? [] : [{ kind: "paragraph", text: paragraph, color: isNote ? muted : ink }];
  });
}

/** `place` is the customer and environment, or empty. */
export function markdownPdf(markdown: string, { fallbackTitle, place }: { fallbackTitle: string; place: string }): Uint8Array {
  const tokens = new Lexer({ gfm: true }).lex(markdown.replace(/\r\n/g, "\n"));
  const first = tokens.find((token): token is Tokens.Heading => token.type === "heading" && (token as Tokens.Heading).depth === 1);
  const title = first === undefined ? forPdf(fallbackTitle) : words(inline(first.tokens));
  const missing: PdfBlock[] = unprintableIn(markdown).length === 0 ? [] : [{ kind: "paragraph", text: NOT_PRINTED_NOTE, color: amber }];
  const blocks: PdfBlock[] = [{ kind: "banner", title, subtitle: forPdf(place), meta: [], bg: navy, accent: blue }, ...missing, ...blocksOf(tokens)];
  return buildStyledPdfDocument(blocks, { title, headerText: title, footerLeft: "Oracle CPQ BML Workbench" });
}
