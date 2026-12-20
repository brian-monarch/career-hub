/**
 * Styled .docx and .pdf files from a resume or cover letter saved as text, in the same look as his
 * resume files: navy name and headings, terracotta tagline, sage rules and bullets, stone dates.
 * Both libraries load only when a download is asked for.
 */
import { headerOf, parseLetter, parseResume, titleCase, type Block, type Header, type Run } from "@shared/docLayout";
import type { Doc } from "./data";

const NAVY = "1B2A41";
const SAGE = "6E8B6E";
const TERRA = "B86A4B";
const STONE = "5E646B";
const INK = "222222";

export type ExportFormat = "docx" | "pdf";

/** Layout blocks for a document. Letters borrow the name and contact line from the base resume. */
export function blocksFor(doc: Pick<Doc, "kind" | "content">, baseText?: string | null): Block[] {
  const text = doc.content ?? "";
  if (doc.kind === "cover_letter") return parseLetter(text, headerOf(baseText) ?? null);
  return parseResume(text);
}

/** "Brian Monarch - Resume - Alteryx v3.pdf" */
export function exportName(doc: Pick<Doc, "kind" | "company_name">, header: Header | null, format: ExportFormat, version?: number): string {
  const who = header ? titleCase(header.name) : "Resume";
  const what = doc.kind === "cover_letter" ? "Cover Letter" : "Resume";
  const parts = [who, what, doc.company_name].filter(Boolean).join(" - ");
  return `${parts}${version ? ` v${version}` : ""}.${format}`.replace(/[\\/:*?"<>|]+/g, "");
}

export async function exportDoc(doc: Doc, format: ExportFormat, opts: { baseText?: string | null; version?: number } = {}) {
  if (!doc.content) throw new Error("This version has no text to export.");
  const blocks = blocksFor(doc, opts.baseText);
  const header = doc.kind === "cover_letter" ? headerOf(opts.baseText) : headerOf(doc.content);
  const name = exportName(doc, header, format, opts.version);
  const letter = doc.kind === "cover_letter";
  const blob = format === "docx" ? await toDocx(blocks, letter) : await toPdf(blocks, letter, name);
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/* ───────────── .docx ───────────── */

async function toDocx(blocks: Block[], letter: boolean): Promise<Blob> {
  const { AlignmentType, BorderStyle, Document, LevelFormat, Packer, Paragraph, TabStopType, TextRun } = await import("docx");
  const F = "Calibri";
  const B = letter ? 22 : 21; // half-points
  const run = (text: string, o: Record<string, unknown> = {}) => new TextRun({ text, font: F, size: B, color: INK, ...o });
  const runs = (rs: Run[]) => rs.map((r) => run(r.text, r.bold ? { bold: true } : {}));
  const RIGHT = 10080;
  const kids: InstanceType<typeof Paragraph>[] = [];
  const hasContactAfter = (i: number) => blocks[i + 1]?.t === "contact";

  blocks.forEach((b, i) => {
    switch (b.t) {
      case "name":
        kids.push(new Paragraph({ spacing: { after: 20 }, children: [new TextRun({ text: b.text.toUpperCase(), font: F, size: letter ? 36 : 40, bold: true, color: NAVY, characterSpacing: 60 })] }));
        break;
      case "tagline":
        kids.push(new Paragraph({ spacing: { after: 60 }, children: [new TextRun({ text: b.text, font: F, size: 22, bold: true, color: TERRA })] }));
        break;
      case "contact":
        kids.push(
          new Paragraph({
            spacing: { after: letter ? 240 : hasContactAfter(i) ? 0 : 80 },
            border: hasContactAfter(i) ? undefined : { bottom: { style: BorderStyle.SINGLE, size: 12, color: NAVY, space: 6 } },
            children: [run(b.text, { color: STONE, size: 20 })],
          }),
        );
        break;
      case "section":
        kids.push(
          new Paragraph({
            spacing: { before: 200, after: 80 },
            keepNext: true,
            border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: SAGE, space: 2 } },
            children: [new TextRun({ text: b.text.toUpperCase(), font: F, size: 22, bold: true, color: NAVY, characterSpacing: 40 })],
          }),
        );
        break;
      case "employer":
        kids.push(
          new Paragraph({
            spacing: { before: 60, after: 0 },
            keepNext: true,
            tabStops: [{ type: TabStopType.RIGHT, position: RIGHT }],
            children: [new TextRun({ text: b.title.toUpperCase(), font: F, size: 22, bold: true, color: TERRA, characterSpacing: 30 }), new TextRun({ text: b.right ? `\t${b.right}` : "", font: F, size: 20, color: STONE })],
          }),
        );
        break;
      case "role":
        kids.push(
          new Paragraph({
            spacing: { before: 140, after: 30 },
            keepNext: true,
            tabStops: [{ type: TabStopType.RIGHT, position: RIGHT }],
            children: [new TextRun({ text: b.title, font: F, size: 22, bold: true, color: NAVY }), new TextRun({ text: b.right ? `\t${b.right}` : "", font: F, size: 20, color: STONE })],
          }),
        );
        break;
      case "scope":
        kids.push(new Paragraph({ keepNext: true, spacing: { after: 50, line: 264 }, children: [run(b.text, { italics: true, color: STONE })] }));
        break;
      case "bullet":
        kids.push(new Paragraph({ numbering: { reference: "b", level: 0 }, spacing: { after: 40, line: 259 }, children: runs(b.runs) }));
        break;
      case "para":
        kids.push(new Paragraph({ spacing: letter ? { after: 160, line: 276 } : { after: 60, line: 264 }, children: runs(b.runs) }));
        break;
    }
  });

  const margin = letter ? { top: 1296, bottom: 1296, left: 1296, right: 1296 } : { top: 1008, bottom: 1008, left: 1080, right: 1080 };
  const doc = new Document({
    creator: "Monarch Career Hub",
    styles: { default: { document: { run: { font: F, size: B, color: INK } } } },
    numbering: {
      config: [
        {
          reference: "b",
          levels: [{ level: 0, format: LevelFormat.BULLET, text: "▪", alignment: AlignmentType.LEFT, style: { run: { color: SAGE }, paragraph: { indent: { left: 300, hanging: 220 } } } }],
        },
      ],
    },
    sections: [{ properties: { page: { size: { width: 12240, height: 15840 }, margin } }, children: kids }],
  });
  return Packer.toBlob(doc);
}

/* ───────────── .pdf ───────────── */

const rgb = (hex: string): [number, number, number] => [parseInt(hex.slice(0, 2), 16), parseInt(hex.slice(2, 4), 16), parseInt(hex.slice(4, 6), 16)];

/** The PDF's built-in fonts cover Windows-1252 only; swap the few characters outside it. */
function pdfSafe(s: string): string {
  return s
    .replace(/[▪■●◦]/g, "•")
    .replace(/≈/g, "~")
    .replace(/[≥]/g, ">=")
    .replace(/[≤]/g, "<=")
    .replace(/→/g, "->")
    .replace(/[\u2009\u202f\u00a0]/g, " ")
    .replace(/[^\u0000-\u00ff\u2013\u2014\u2018\u2019\u201c\u201d\u2022\u2026\u20ac]/g, "");
}

async function toPdf(blocks: Block[], letter: boolean, title: string): Promise<Blob> {
  const { jsPDF } = await import("jspdf");
  const pdf = new jsPDF({ unit: "pt", format: "letter" });
  pdf.setProperties({ title: title.replace(/\.pdf$/, ""), creator: "Monarch Career Hub" });
  const W = 612;
  const H = 792;
  const M = letter ? 64.8 : 54; // 0.9" letters, 0.75" resumes
  const TOP = letter ? 64.8 : 50;
  const BOTTOM = H - (letter ? 64.8 : 50);
  const BODY = letter ? 10.5 : 9.5;
  const LH = letter ? 1.38 : 1.27;
  let y = TOP;

  const font = (style: "normal" | "bold" | "italic", size: number, color: string) => {
    pdf.setFont("helvetica", style);
    pdf.setFontSize(size);
    pdf.setTextColor(...rgb(color));
  };
  const ensure = (h: number) => {
    if (y + h > BOTTOM) {
      pdf.addPage();
      y = TOP;
    }
  };
  /** Wraps runs (with bold spans) to the width and returns the lines as positioned pieces. */
  const layout = (rs: Run[], size: number, width: number, style: "normal" | "italic" = "normal") => {
    const lines: { x: number; text: string; bold: boolean }[][] = [[]];
    let x = 0;
    for (const r of rs) {
      const st = r.bold ? "bold" : style;
      pdf.setFont("helvetica", st);
      pdf.setFontSize(size);
      for (const word of pdfSafe(r.text).split(/(\s+)/)) {
        if (!word) continue;
        const space = /^\s+$/.test(word);
        const w = pdf.getTextWidth(space ? " " : word);
        if (!space && x + w > width && x > 0) {
          lines.push([]);
          x = 0;
        }
        if (space && x === 0) continue;
        lines[lines.length - 1].push({ x, text: space ? " " : word, bold: !!r.bold });
        x += w;
      }
    }
    return lines;
  };
  const drawLines = (lines: ReturnType<typeof layout>, left: number, size: number, color: string, style: "normal" | "italic" = "normal") => {
    for (const line of lines) {
      ensure(size * LH);
      // Draw runs of same-style words as one string, so the PDF's own spacing is used within them.
      const merged: { x: number; text: string; bold: boolean }[] = [];
      for (const p of line) {
        const last = merged[merged.length - 1];
        if (last && last.bold === p.bold) last.text += p.text;
        else merged.push({ ...p });
      }
      for (const piece of merged) {
        font(piece.bold ? "bold" : style, size, color);
        pdf.text(piece.text, left + piece.x, y + size);
      }
      y += size * LH;
    }
  };
  const rule = (color: string, width: number) => {
    pdf.setDrawColor(...rgb(color));
    pdf.setLineWidth(width);
    pdf.line(M, y, W - M, y);
  };
  const headerRow = (left: string, right: string, size: number, color: string, upper = false) => {
    ensure(size * LH + BODY * LH * 2); // keep a header with at least two lines under it
    font("bold", size, color);
    const t = pdfSafe(upper ? left.toUpperCase() : left);
    const rw = right ? (pdf.setFont("helvetica", "normal"), pdf.setFontSize(size - 1), pdf.getTextWidth(pdfSafe(right))) : 0;
    font("bold", size, color);
    const lines = pdf.splitTextToSize(t, W - 2 * M - rw - 12) as string[];
    lines.forEach((ln, k) => {
      font("bold", size, color);
      pdf.text(ln, M, y + size);
      if (k === 0 && right) {
        font("normal", size - 1, STONE);
        pdf.text(pdfSafe(right), W - M, y + size, { align: "right" });
      }
      y += size * LH;
    });
  };

  blocks.forEach((b, i) => {
    switch (b.t) {
      case "name":
        font("bold", letter ? 18 : 20, NAVY);
        pdf.setCharSpace(1.2);
        pdf.text(pdfSafe(b.text.toUpperCase()), M, y + 18);
        pdf.setCharSpace(0);
        y += letter ? 26 : 28;
        break;
      case "tagline":
        drawLines(layout([{ text: b.text, bold: true }], 11, W - 2 * M), M, 11, TERRA);
        y += 2;
        break;
      case "contact": {
        drawLines(layout([{ text: b.text }], 10, W - 2 * M), M, 10, STONE);
        if (blocks[i + 1]?.t !== "contact") {
          y += 4;
          if (!letter) rule(NAVY, 1.2);
          y += letter ? 18 : 8;
        }
        break;
      }
      case "section":
        y += 8;
        ensure(10.5 * LH + 6 + BODY * LH * 2);
        font("bold", 10.5, NAVY);
        pdf.setCharSpace(0.8);
        pdf.text(pdfSafe(b.text.toUpperCase()), M, y + 10.5);
        pdf.setCharSpace(0);
        y += 10.5 * LH + 1;
        rule(SAGE, 0.6);
        y += 5;
        break;
      case "employer":
        y += 2;
        headerRow(b.title, b.right, 10.5, TERRA, true);
        break;
      case "role":
        y += 5;
        headerRow(b.title, b.right, 10.5, NAVY);
        break;
      case "scope":
        drawLines(layout([{ text: b.text }], BODY, W - 2 * M, "italic"), M, BODY, STONE, "italic");
        y += 2;
        break;
      case "bullet": {
        const indent = 15;
        const lines = layout(b.runs, BODY, W - 2 * M - indent);
        ensure(BODY * LH);
        pdf.setFillColor(...rgb(SAGE));
        pdf.rect(M + 3, y + BODY * 0.42, 3.2, 3.2, "F");
        drawLines(lines, M + indent, BODY, INK);
        y += 1.5;
        break;
      }
      case "para":
        drawLines(layout(b.runs, BODY, W - 2 * M), M, BODY, INK);
        y += letter ? 9 : 2;
        break;
    }
  });
  return pdf.output("blob");
}
