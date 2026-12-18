import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import PDFDocument from 'pdfkit';

/**
 * PDF building blocks for downloadable documents (spec §5 "downloadable
 * document", §6.10 "Export CSV/PDF"). Noto Sans fonts are embedded (only the
 * characters used), so English, Tamil and Sinhala text all print correctly
 * whatever the reader has installed. Fonts: assets/fonts (SIL Open Font License).
 */

export type Doc = PDFKit.PDFDocument;
type Script = 'latin' | 'tamil' | 'sinhala';

const FONT_FILES: Record<Script, { regular: string; bold: string }> = {
  latin: { regular: 'NotoSans-Regular.ttf', bold: 'NotoSans-Bold.ttf' },
  tamil: { regular: 'NotoSansTamil-Regular.ttf', bold: 'NotoSansTamil-Bold.ttf' },
  sinhala: { regular: 'NotoSansSinhala-Regular.ttf', bold: 'NotoSansSinhala-Bold.ttf' },
};

/** Finds assets/fonts both from the built server (dist/) and from the source (src/common/pdf/). */
function fontDir() {
  const candidates = [
    fileURLToPath(new URL('../assets/fonts/', import.meta.url)),
    fileURLToPath(new URL('../../../assets/fonts/', import.meta.url)),
    resolve(process.cwd(), 'assets/fonts'),
    resolve(process.cwd(), 'apps/api/assets/fonts'),
  ];
  const dir = candidates.find((d) => existsSync(join(d, FONT_FILES.latin.regular)));
  if (!dir) throw new Error('PDF fonts not found (apps/api/assets/fonts)');
  return dir;
}

let fonts: Map<string, Buffer> | null = null;
function loadFonts() {
  if (fonts) return fonts;
  const dir = fontDir();
  const loaded = new Map<string, Buffer>();
  for (const [script, files] of Object.entries(FONT_FILES)) {
    loaded.set(`${script}`, readFileSync(join(dir, files.regular)));
    loaded.set(`${script}-bold`, readFileSync(join(dir, files.bold)));
  }
  fonts = loaded;
  return loaded;
}

export const PAGE = { margin: 48, width: 595.28, height: 841.89 } as const; // A4 in points
export const CONTENT_WIDTH = PAGE.width - PAGE.margin * 2;
export const COLORS = { text: '#1f2933', muted: '#5f6b7a', rule: '#d5dbe1', brand: '#0a6a8f' };

/** A new A4 document with the fonts registered. Pages are buffered so footers can number them. */
export function createDoc(info: { title: string; author: string }): Doc {
  const doc = new PDFDocument({
    size: 'A4',
    margin: PAGE.margin,
    bufferPages: true,
    info: { Title: info.title, Author: info.author, Creator: 'WorkProof', Producer: 'WorkProof' },
  });
  for (const [name, data] of loadFonts()) doc.registerFont(name, data);
  doc.font('latin').fontSize(10).fillColor(COLORS.text);
  return doc;
}

function scriptOf(ch: string): Script | null {
  const c = ch.codePointAt(0)!;
  if (c >= 0x0b80 && c <= 0x0bff) return 'tamil';
  if (c >= 0x0d80 && c <= 0x0dff) return 'sinhala';
  // Spaces and joiners belong to whichever script surrounds them.
  if (/\s/.test(ch) || c === 0x200c || c === 0x200d) return null;
  return 'latin';
}

/** Splits text into runs that each use one font. */
export function scriptRuns(text: string): { script: Script; text: string }[] {
  const runs: { script: Script; text: string }[] = [];
  let pending = '';
  for (const ch of text) {
    const s = scriptOf(ch);
    const last = runs[runs.length - 1];
    if (s === null) {
      if (last) last.text += ch;
      else pending += ch;
    } else if (last && last.script === s) {
      last.text += ch;
    } else {
      runs.push({ script: s, text: pending + ch });
      pending = '';
    }
  }
  if (pending) runs.push({ script: 'latin', text: pending });
  // The PDF text engine (fontkit) gives the joined Sinhala ra-sign a width, leaving a
  // gap ("ශ්‍රී"). Without the joiner the word reads the same and lays out cleanly.
  for (const r of runs) if (r.script === 'sinhala') r.text = r.text.replace(/\u200d/g, '');
  return runs;
}

/** The font for measuring a whole string: the script most of it uses. */
function mainScript(text: string): Script {
  const runs = scriptRuns(text);
  if (runs.length === 0) return 'latin';
  const counts = new Map<Script, number>();
  for (const r of runs) counts.set(r.script, (counts.get(r.script) ?? 0) + r.text.length);
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]![0];
}

export interface TextOptions {
  width?: number;
  align?: 'left' | 'right' | 'center';
  bold?: boolean;
  size?: number;
  color?: string;
}

function fontName(script: Script, bold?: boolean) {
  return bold ? `${script}-bold` : script;
}

/** Height the text will take at this width. */
export function textHeight(doc: Doc, text: string, o: TextOptions = {}) {
  doc.font(fontName(mainScript(text), o.bold)).fontSize(o.size ?? 10);
  return doc.heightOfString(text || ' ', { width: o.width });
}

/**
 * Writes text that may mix English, Tamil and Sinhala, switching fonts per run.
 * With x/y given, starts there; otherwise continues at the current position.
 * Line breaks in the text are kept.
 */
export function write(
  doc: Doc,
  text: string,
  x: number | null,
  y: number | null,
  o: TextOptions = {},
) {
  doc.fontSize(o.size ?? 10).fillColor(o.color ?? COLORS.text);
  const startX = x ?? doc.x;
  (text || ' ').split(/\r?\n/).forEach((para, i) => {
    writeParagraph(doc, para || ' ', startX, i === 0 && y !== null ? y : doc.y, o);
  });
}

function writeParagraph(doc: Doc, text: string, x: number, y: number, o: TextOptions) {
  const runs = scriptRuns(text);
  const align = o.align ?? 'left';
  const base = { width: o.width, align, lineGap: 1 } as const;
  if (runs.length === 1) {
    doc.font(fontName(runs[0]!.script, o.bold)).text(runs[0]!.text, x, y, base);
    return;
  }
  // Mixed scripts are drawn as one continued line of runs. pdfkit only left-aligns
  // continued text, so a short right- or centre-aligned line is shifted by hand.
  let startX = x;
  let width = o.width;
  if (align !== 'left' && o.width) {
    const total = runs.reduce(
      (sum, r) => sum + doc.font(fontName(r.script, o.bold)).widthOfString(r.text),
      0,
    );
    if (total <= o.width) {
      startX = x + (align === 'right' ? o.width - total : (o.width - total) / 2);
      width = total + 1;
    }
  }
  runs.forEach((r, i) => {
    doc.font(fontName(r.script, o.bold));
    const opts = { width, align: 'left' as const, lineGap: 1, continued: i < runs.length - 1 };
    if (i === 0) doc.text(r.text, startX, y, opts);
    else doc.text(r.text, opts);
  });
  // Later paragraphs start back at the left edge of the block.
  doc.x = x;
}

/** Thousands separators for display; the amount itself is unchanged. */
export function grouped(amount: string) {
  const negative = amount.startsWith('-');
  const [whole, cents] = (negative ? amount.slice(1) : amount).split('.');
  const n = Number(whole).toLocaleString('en-US');
  return `${negative ? '-' : ''}${n}${cents !== undefined ? `.${cents}` : ''}`;
}

export function rule(doc: Doc, y: number, color: string = COLORS.rule) {
  doc
    .moveTo(PAGE.margin, y)
    .lineTo(PAGE.width - PAGE.margin, y)
    .lineWidth(0.6)
    .strokeColor(color)
    .stroke();
}

const BOTTOM = PAGE.height - PAGE.margin - 24; // room for the footer

/** Starts a new page when fewer than `needed` points are left. Returns the y to continue at. */
export function ensureSpace(doc: Doc, y: number, needed: number) {
  if (y + needed <= BOTTOM) return y;
  doc.addPage();
  return PAGE.margin;
}

export interface Column {
  header: string;
  /** Share of the content width (the shares are scaled to fill it). */
  weight: number;
  align?: 'left' | 'right';
}

/** A table that breaks across pages and repeats its header row. Returns the y below it. */
export function table(doc: Doc, startY: number, columns: Column[], rows: string[][]) {
  const total = columns.reduce((s, c) => s + c.weight, 0);
  const widths = columns.map((c) => (c.weight / total) * CONTENT_WIDTH);
  const pad = 4;
  const size = 9;

  const header = (y: number) => {
    const h = Math.max(
      ...columns.map((c, i) =>
        textHeight(doc, c.header, { width: widths[i]! - pad * 2, bold: true, size }),
      ),
    );
    let x = PAGE.margin;
    columns.forEach((c, i) => {
      write(doc, c.header, x + pad, y + pad, {
        width: widths[i]! - pad * 2,
        align: c.align,
        bold: true,
        size,
        color: COLORS.muted,
      });
      x += widths[i]!;
    });
    const bottom = y + h + pad * 2;
    rule(doc, bottom, COLORS.text);
    return bottom;
  };

  let y = header(ensureSpace(doc, startY, 40));
  for (const row of rows) {
    const h = Math.max(
      ...row.map((cell, i) => textHeight(doc, cell, { width: widths[i]! - pad * 2, size })),
    );
    if (y + h + pad * 2 > BOTTOM) {
      doc.addPage();
      y = header(PAGE.margin);
    }
    let x = PAGE.margin;
    row.forEach((cell, i) => {
      write(doc, cell, x + pad, y + pad, {
        width: widths[i]! - pad * 2,
        align: columns[i]?.align,
        size,
      });
      x += widths[i]!;
    });
    y += h + pad * 2;
    rule(doc, y);
  }
  return y;
}

/** "Page 2 of 3" and a footer line on every page, then the finished file. */
export function finish(doc: Doc, footer: string): Promise<Buffer> {
  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i++) {
    doc.switchToPage(i);
    // Writing below the bottom margin must not add pages.
    const bottom = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    const y = PAGE.height - PAGE.margin + 6;
    rule(doc, y - 6);
    write(doc, footer, PAGE.margin, y, {
      width: CONTENT_WIDTH * 0.75,
      size: 8,
      color: COLORS.muted,
    });
    doc
      .font('latin')
      .fontSize(8)
      .fillColor(COLORS.muted)
      .text(`${i + 1} / ${range.count}`, PAGE.margin, y, { width: CONTENT_WIDTH, align: 'right' });
    doc.page.margins.bottom = bottom;
  }
  return new Promise((resolvePdf, reject) => {
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolvePdf(Buffer.concat(chunks)));
    doc.on('error', reject);
    doc.end();
  });
}

/** A safe file name: letters, digits, dots and dashes only. */
export function fileName(...parts: string[]) {
  return parts
    .join('-')
    .replace(/[^A-Za-z0-9.-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}
