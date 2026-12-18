import {
  COLORS,
  CONTENT_WIDTH,
  PAGE,
  createDoc,
  ensureSpace,
  fileName,
  finish,
  table,
  write,
  type Column,
} from '../../common/pdf/pdf';

/**
 * A report as a PDF file (spec §6.10 "Export CSV/PDF only for users with
 * report.export permission"). The same tables as the CSV, and like every report
 * it states its time zone, currency, date range and when it was generated.
 */

const TITLES: Record<string, string> = {
  operations: 'Operations report',
  quality: 'Quality report',
  financial: 'Financial report',
  receivables: 'Receivables report',
};

const NUMBER = /^[-−]?[\d,]+(\.\d+)?%?$/;

function cellText(v: unknown) {
  if (v === null || v === undefined || v === '') return '—';
  return String(v);
}

export async function reportPdf(
  name: string,
  company: string,
  meta: Record<string, string>,
  tables: { title: string; columns: string[]; rows: unknown[][] }[],
) {
  const title = TITLES[name] ?? `${name} report`;
  const doc = createDoc({ title: `${title} ${meta.from} to ${meta.to}`, author: company });
  const left = PAGE.margin;

  write(doc, company, left, PAGE.margin, {
    width: CONTENT_WIDTH,
    bold: true,
    size: 11,
    color: COLORS.muted,
  });
  write(doc, title, left, doc.y + 2, {
    width: CONTENT_WIDTH,
    bold: true,
    size: 18,
    color: COLORS.brand,
  });
  const facts = [
    `Dates: ${meta.from} to ${meta.to}`,
    `Time zone: ${meta.timeZone}`,
    `Currency: ${meta.currency}`,
    `Generated: ${meta.generatedAt}`,
  ];
  write(doc, facts.join('   ·   '), left, doc.y + 4, {
    width: CONTENT_WIDTH,
    size: 9,
    color: COLORS.muted,
  });
  let y = doc.y + 16;

  for (const t of tables) {
    const rows = t.rows.map((r) => r.map(cellText));
    y = ensureSpace(doc, y, 70);
    write(doc, t.title, left, y, { width: CONTENT_WIDTH, bold: true, size: 12 });
    y = doc.y + 4;
    if (rows.length === 0) {
      write(doc, 'Nothing in this period.', left, y, { width: CONTENT_WIDTH, color: COLORS.muted });
      y = doc.y + 18;
      continue;
    }
    // Numbers line up on the right; the first column (names) gets the most room.
    const columns: Column[] = t.columns.map((header, i) => {
      const numeric = rows.every((r) => r[i] === '—' || NUMBER.test(r[i]!));
      return {
        header,
        weight: i === 0 ? 3 : numeric ? 1.4 : 2.2,
        align: numeric && i > 0 ? 'right' : 'left',
      };
    });
    y = table(doc, y, columns, rows) + 18;
  }

  const buffer = await finish(
    doc,
    `${company} · ${title} · ${meta.from} to ${meta.to} (${meta.timeZone})`,
  );
  return { buffer, filename: `${fileName(name, meta.from!, 'to', meta.to!)}.pdf` };
}
