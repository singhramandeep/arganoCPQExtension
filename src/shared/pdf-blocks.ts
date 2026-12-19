// Pure-TypeScript PDF 1.4 structured layout blocks: banners, KPI cards, bordered tables (with repeating headers),
// section headings, detail cards, and shaded monospace code boxes. Zero external dependencies.

export type Rgb = readonly [number, number, number];
export type PdfFont = "F1" | "F2" | "F3";

export interface PdfTableColumn {
  header: string;
  /** Fraction of content width (all columns should sum to ~1). */
  width: number;
  align?: "left" | "right";
}

export interface PdfTableCell {
  text: string;
  color?: Rgb;
  bold?: boolean;
}

export type PdfBlock =
  | { kind: "banner"; title: string; subtitle: string; meta: readonly string[]; bg: Rgb; accent: Rgb }
  | { kind: "kpiRow"; items: readonly { label: string; value: string; accent: Rgb; bg: Rgb }[] }
  | { kind: "section"; title: string; color: Rgb; accent: Rgb }
  | { kind: "paragraph"; text: string; color?: Rgb; font?: PdfFont; size?: number; indent?: number; gapAfter?: number }
  | {
      kind: "table";
      columns: readonly PdfTableColumn[];
      rows: readonly (readonly (string | PdfTableCell)[])[];
      headerBg: Rgb;
      stripeBg: Rgb;
      border: Rgb;
      textColor: Rgb;
    }
  | {
      kind: "cardHeader";
      title: string;
      badges: readonly { text: string; bg: Rgb; fg: Rgb }[];
      subtitle: string;
      accent: Rgb;
      bg: Rgb;
      titleColor: Rgb;
      subColor: Rgb;
    }
  | { kind: "codeBox"; label: string; lines: readonly string[]; bg: Rgb; accent: Rgb; labelColor: Rgb; codeColor: Rgb };

export interface StyledPdfMeta {
  title?: string;
  author?: string;
  headerText?: string;
  footerLeft?: string;
}

export const PAGE_W = 612;
export const PAGE_H = 792;
export const MARGIN_X = 42;
export const MARGIN_TOP = 50;
export const MARGIN_BOTTOM = 48;
export const CONTENT_W = PAGE_W - MARGIN_X * 2;

const WHITE: Rgb = [1, 1, 1];
const MUTED: Rgb = [0.45, 0.5, 0.56];
const RULE: Rgb = [0.85, 0.88, 0.92];

const fmt = (n: number): string => Number(n.toFixed(3)).toString();
const rgbFill = (c: Rgb): string => `${fmt(c[0])} ${fmt(c[1])} ${fmt(c[2])} rg`;
const rgbStroke = (c: Rgb): string => `${fmt(c[0])} ${fmt(c[1])} ${fmt(c[2])} RG`;

export function sanitizeAscii(text: string): string {
  return text
    .replace(/[\u2014\u2013]/g, "-")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u2022/g, "*")
    .replace(/\u00D7/g, "x")
    .replace(/[^\x20-\x7E]/g, " ");
}

export function escapePdfString(text: string): string {
  return sanitizeAscii(text).replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
}

export function wrapText(text: string, maxChars: number): string[] {
  if (text.length <= maxChars) return [text];
  const out: string[] = [];
  let rest = text;
  while (rest.length > maxChars) {
    let split = rest.lastIndexOf(" ", maxChars);
    if (split < Math.floor(maxChars * 0.4)) split = maxChars;
    out.push(rest.slice(0, split));
    rest = rest.slice(split).trimStart();
  }
  if (rest.length > 0) out.push(rest);
  return out;
}

function charWidth(font: PdfFont, size: number): number {
  return font === "F3" ? size * 0.6 : font === "F2" ? size * 0.55 : size * 0.51;
}

function drawText(cmds: string[], x: number, y: number, text: string, font: PdfFont, size: number, color: Rgb): void {
  if (text === "") return;
  cmds.push(`${rgbFill(color)} BT /${font} ${size} Tf ${fmt(x)} ${fmt(y)} Td (${escapePdfString(text)}) Tj ET`);
}

function drawRect(cmds: string[], x: number, y: number, w: number, h: number, fill?: Rgb, stroke?: Rgb): void {
  const op = fill && stroke ? "B" : fill ? "f" : "S";
  if (fill) cmds.push(rgbFill(fill));
  if (stroke) cmds.push(`0.6 w ${rgbStroke(stroke)}`);
  cmds.push(`${fmt(x)} ${fmt(y)} ${fmt(w)} ${fmt(h)} re ${op}`);
}

function drawLine(cmds: string[], x1: number, y1: number, x2: number, y2: number, color: Rgb, width = 0.6): void {
  cmds.push(`${fmt(width)} w ${rgbStroke(color)} ${fmt(x1)} ${fmt(y1)} m ${fmt(x2)} ${fmt(y2)} l S`);
}

class PageCursor {
  readonly pages: string[][] = [];
  cmds: string[] = [];
  y = PAGE_H - MARGIN_TOP;

  flush(): void {
    if (this.cmds.length > 0) this.pages.push(this.cmds);
    this.cmds = [];
    this.y = PAGE_H - MARGIN_TOP - 14;
  }

  ensure(height: number): void {
    if (this.y - height < MARGIN_BOTTOM) this.flush();
  }
}

function renderBanner(c: PageCursor, b: Extract<PdfBlock, { kind: "banner" }>): void {
  const h = 58 + b.meta.length * 12;
  c.ensure(h + 10);
  const bottom = c.y - h;
  drawRect(c.cmds, MARGIN_X, bottom, CONTENT_W, h, b.bg);
  drawRect(c.cmds, MARGIN_X, bottom, CONTENT_W, 4, b.accent);
  drawText(c.cmds, MARGIN_X + 14, c.y - 22, b.title, "F2", 16, WHITE);
  drawText(c.cmds, MARGIN_X + 14, c.y - 38, b.subtitle, "F1", 10, [0.82, 0.9, 0.98]);
  b.meta.forEach((line, i) => drawText(c.cmds, MARGIN_X + 14, c.y - 54 - i * 12, line, "F1", 8.5, [0.78, 0.86, 0.95]));
  c.y = bottom - 12;
}

function renderKpiRow(c: PageCursor, b: Extract<PdfBlock, { kind: "kpiRow" }>): void {
  const gap = 8;
  const h = 44;
  c.ensure(h + 10);
  const cardW = (CONTENT_W - gap * (b.items.length - 1)) / b.items.length;
  const bottom = c.y - h;
  b.items.forEach((item, i) => {
    const x = MARGIN_X + i * (cardW + gap);
    drawRect(c.cmds, x, bottom, cardW, h, item.bg, RULE);
    drawRect(c.cmds, x, bottom + h - 3, cardW, 3, item.accent);
    drawText(c.cmds, x + 8, bottom + 20, item.value, "F2", 15, item.accent);
    drawText(c.cmds, x + 8, bottom + 7, item.label, "F1", 7.5, MUTED);
  });
  c.y = bottom - 14;
}

function renderSection(c: PageCursor, b: Extract<PdfBlock, { kind: "section" }>): void {
  c.ensure(54);
  drawText(c.cmds, MARGIN_X, c.y - 12, b.title, "F2", 12.5, b.color);
  drawLine(c.cmds, MARGIN_X, c.y - 17, MARGIN_X + CONTENT_W, c.y - 17, b.accent, 1.2);
  c.y -= 26;
}

function renderParagraph(c: PageCursor, b: Extract<PdfBlock, { kind: "paragraph" }>): void {
  const font = b.font ?? "F1";
  const size = b.size ?? 9.5;
  const indent = b.indent ?? 0;
  const color = b.color ?? [0.15, 0.2, 0.26];
  const maxChars = Math.max(20, Math.floor((CONTENT_W - indent) / charWidth(font, size)));
  const leading = Math.round(size * 1.4);
  for (const part of wrapText(b.text, maxChars)) {
    c.ensure(leading);
    drawText(c.cmds, MARGIN_X + indent, c.y - size, part, font, size, color);
    c.y -= leading;
  }
  c.y -= b.gapAfter ?? 4;
}

function drawTableHeader(c: PageCursor, b: Extract<PdfBlock, { kind: "table" }>, colWidths: readonly number[]): void {
  const h = 20;
  c.ensure(h + 18);
  const bottom = c.y - h;
  drawRect(c.cmds, MARGIN_X, bottom, CONTENT_W, h, b.headerBg);
  let x = MARGIN_X;
  b.columns.forEach((col, i) => {
    const w = colWidths[i];
    const tx = col.align === "right" ? x + w - 6 - col.header.length * charWidth("F2", 8.5) : x + 6;
    drawText(c.cmds, Math.max(x + 4, tx), bottom + 6.5, col.header, "F2", 8.5, WHITE);
    x += w;
  });
  c.y = bottom;
}

function renderTable(c: PageCursor, b: Extract<PdfBlock, { kind: "table" }>): void {
  const colWidths = b.columns.map((col) => col.width * CONTENT_W);
  drawTableHeader(c, b, colWidths);
  b.rows.forEach((row, rIdx) => {
    const cells = row.map((raw, i) => {
      const cell: PdfTableCell = typeof raw === "string" ? { text: raw } : raw;
      const font: PdfFont = cell.bold ? "F2" : "F1";
      const maxChars = Math.max(8, Math.floor((colWidths[i] - 12) / charWidth(font, 8.5)));
      return { cell, font, lines: wrapText(cell.text, maxChars) };
    });
    const maxLines = Math.max(1, ...cells.map((cl) => cl.lines.length));
    const rowH = maxLines * 11 + 8;
    if (c.y - rowH < MARGIN_BOTTOM) {
      c.flush();
      drawTableHeader(c, b, colWidths);
    }
    const bottom = c.y - rowH;
    drawRect(c.cmds, MARGIN_X, bottom, CONTENT_W, rowH, rIdx % 2 === 1 ? b.stripeBg : WHITE, b.border);
    let x = MARGIN_X;
    cells.forEach(({ cell, font, lines }, i) => {
      const w = colWidths[i];
      const color = cell.color ?? b.textColor;
      lines.forEach((line, lIdx) => {
        const tx = b.columns[i].align === "right" ? x + w - 6 - line.length * charWidth(font, 8.5) : x + 6;
        drawText(c.cmds, Math.max(x + 4, tx), c.y - 12 - lIdx * 11, line, font, 8.5, color);
      });
      x += w;
    });
    c.y = bottom;
  });
  c.y -= 12;
}

function renderCardHeader(c: PageCursor, b: Extract<PdfBlock, { kind: "cardHeader" }>): void {
  const h = 34;
  c.ensure(h + 28);
  const bottom = c.y - h;
  drawRect(c.cmds, MARGIN_X, bottom, CONTENT_W, h, b.bg, RULE);
  drawRect(c.cmds, MARGIN_X, bottom, 4, h, b.accent);
  drawText(c.cmds, MARGIN_X + 12, c.y - 14, b.title, "F2", 10.5, b.titleColor);
  let bx = MARGIN_X + 18 + b.title.length * charWidth("F2", 10.5);
  for (const badge of b.badges) {
    const bw = badge.text.length * charWidth("F2", 7.2) + 10;
    if (bx + bw < MARGIN_X + CONTENT_W - 6) {
      drawRect(c.cmds, bx, c.y - 16.5, bw, 12, badge.bg);
      drawText(c.cmds, bx + 5, c.y - 13, badge.text, "F2", 7.2, badge.fg);
      bx += bw + 6;
    }
  }
  drawText(c.cmds, MARGIN_X + 12, bottom + 6, b.subtitle, "F1", 8.5, b.subColor);
  c.y = bottom - 6;
}

function renderCodeBox(c: PageCursor, b: Extract<PdfBlock, { kind: "codeBox" }>): void {
  const maxChars = Math.max(30, Math.floor((CONTENT_W - 24) / charWidth("F3", 7.8)));
  const wrapped = b.lines.flatMap((line) => wrapText(line, maxChars));
  const boxH = wrapped.length * 10.5 + 10;
  c.ensure(16 + Math.min(boxH, 120));
  drawText(c.cmds, MARGIN_X + 8, c.y - 10, b.label, "F2", 8.5, b.labelColor);
  c.y -= 14;
  if (c.y - boxH < MARGIN_BOTTOM) c.flush();
  const bottom = c.y - boxH;
  drawRect(c.cmds, MARGIN_X + 8, bottom, CONTENT_W - 8, boxH, b.bg, RULE);
  drawRect(c.cmds, MARGIN_X + 8, bottom, 2.5, boxH, b.accent);
  wrapped.forEach((line, i) => drawText(c.cmds, MARGIN_X + 16, c.y - 12 - i * 10.5, line, "F3", 7.8, b.codeColor));
  c.y = bottom - 6;
}

/** Renders structured blocks into per-page PDF 1.4 content streams with running headers and page numbers. */
export function buildStyledPages(blocks: readonly PdfBlock[], meta: StyledPdfMeta = {}): string[] {
  const c = new PageCursor();
  for (const b of blocks) {
    if (b.kind === "banner") renderBanner(c, b);
    else if (b.kind === "kpiRow") renderKpiRow(c, b);
    else if (b.kind === "section") renderSection(c, b);
    else if (b.kind === "paragraph") renderParagraph(c, b);
    else if (b.kind === "table") renderTable(c, b);
    else if (b.kind === "cardHeader") renderCardHeader(c, b);
    else if (b.kind === "codeBox") renderCodeBox(c, b);
  }
  if (c.cmds.length > 0 || c.pages.length === 0) c.pages.push(c.cmds);

  return c.pages.map((cmds, i) => {
    const chrome: string[] = [];
    if (i > 0 && meta.headerText) {
      drawText(chrome, MARGIN_X, PAGE_H - 30, meta.headerText, "F1", 8, MUTED);
      drawLine(chrome, MARGIN_X, PAGE_H - 34, MARGIN_X + CONTENT_W, PAGE_H - 34, RULE);
    }
    drawLine(chrome, MARGIN_X, 34, MARGIN_X + CONTENT_W, 34, RULE);
    if (meta.footerLeft) drawText(chrome, MARGIN_X, 22, meta.footerLeft, "F1", 7.5, MUTED);
    const pageLabel = `Page ${i + 1} of ${c.pages.length}`;
    drawText(chrome, MARGIN_X + CONTENT_W - pageLabel.length * charWidth("F1", 8), 22, pageLabel, "F1", 8, MUTED);
    return [...chrome, ...cmds].join("\n");
  });
}
