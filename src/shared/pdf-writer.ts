// Pure-TypeScript multi-page PDF 1.4 writer (Helvetica, Helvetica-Bold, Courier; zero dependencies).

export interface PdfLine {
  text: string;
  font: "F1" | "F2" | "F3";
  size: number;
  indent?: number;
  gapAfter?: number;
}

const PAGE_W = 612;
const PAGE_H = 792;
const MARGIN_X = 48;
const MARGIN_TOP = 54;
const MARGIN_BOTTOM = 54;

function sanitizeAscii(text: string): string {
  return text
    .replace(/[\u2014\u2013]/g, "-")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u2022/g, "*")
    .replace(/\u00D7/g, "x")
    .replace(/[^\x20-\x7E]/g, " ");
}

function escapePdfString(text: string): string {
  return sanitizeAscii(text).replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
}

function wrapText(text: string, maxChars: number): string[] {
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

function buildPages(lines: readonly PdfLine[]): string[] {
  const pages: string[][] = [];
  let current: string[] = [];
  let y = PAGE_H - MARGIN_TOP;

  const flush = () => {
    if (current.length > 0) pages.push(current);
    current = [];
    y = PAGE_H - MARGIN_TOP;
  };

  for (const item of lines) {
    const indent = item.indent ?? 0;
    const availW = PAGE_W - MARGIN_X * 2 - indent;
    const charW = item.font === "F3" ? item.size * 0.6 : item.size * 0.52;
    const maxChars = Math.max(20, Math.floor(availW / charW));
    const wrapped = item.text === "" ? [""] : wrapText(item.text, maxChars);
    const leading = Math.round(item.size * 1.38);

    for (const part of wrapped) {
      if (y - leading < MARGIN_BOTTOM) flush();
      if (part !== "") {
        current.push(`BT /${item.font} ${item.size} Tf ${MARGIN_X + indent} ${y} Td (${escapePdfString(part)}) Tj ET`);
      }
      y -= leading;
    }
    y -= item.gapAfter ?? 0;
  }
  if (current.length > 0 || pages.length === 0) pages.push(current);

  return pages.map((cmds, i) => {
    const footer = `BT /F1 8 Tf ${MARGIN_X} 28 Td (Page ${i + 1} of ${pages.length}) Tj ET`;
    return [...cmds, footer].join("\n");
  });
}

/** Builds a valid PDF 1.4 document from styled text lines. */
export function buildPdfDocument(lines: readonly PdfLine[], meta: { title?: string; author?: string } = {}): Uint8Array {
  const pageStreams = buildPages(lines);
  const objects: string[] = [];
  const addObj = (body: string): number => {
    objects.push(body);
    return objects.length;
  };

  const catalogId = addObj(""); // placeholder 1
  const pagesId = addObj(""); // placeholder 2
  const f1 = addObj("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
  const f2 = addObj("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>");
  const f3 = addObj("<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>");

  const pageIds: number[] = [];
  for (const stream of pageStreams) {
    const contentId = addObj(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
    const pageId = addObj(
      `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] /Resources << /Font << /F1 ${f1} 0 R /F2 ${f2} 0 R /F3 ${f3} 0 R >> >> /Contents ${contentId} 0 R >>`,
    );
    pageIds.push(pageId);
  }

  objects[catalogId - 1] = `<< /Type /Catalog /Pages ${pagesId} 0 R >>`;
  objects[pagesId - 1] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pageIds.length} >>`;

  const infoParts: string[] = [];
  if (meta.title) infoParts.push(`/Title (${escapePdfString(meta.title)})`);
  if (meta.author) infoParts.push(`/Author (${escapePdfString(meta.author)})`);
  const infoId = infoParts.length > 0 ? addObj(`<< ${infoParts.join(" ")} >>`) : null;

  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [0];
  for (let i = 0; i < objects.length; i++) {
    offsets.push(pdf.length);
    pdf += `${i + 1} 0 obj\n${objects[i]}\nendobj\n`;
  }
  const xrefPos = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  }
  const infoRef = infoId !== null ? ` /Info ${infoId} 0 R` : "";
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R${infoRef} >>\nstartxref\n${xrefPos}\n%%EOF\n`;
  return new TextEncoder().encode(pdf);
}
