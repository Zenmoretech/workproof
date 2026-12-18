import {
  COLORS,
  CONTENT_WIDTH,
  PAGE,
  createDoc,
  ensureSpace,
  fileName,
  finish,
  grouped,
  table,
  textHeight,
  write,
} from '../../common/pdf/pdf';

/**
 * The invoice as a PDF file (spec §5 invoice detail: "line items, tax, total,
 * payments, balance, downloadable document"). Same content as the printable
 * page in the web app. Labels in English or Tamil, the app's two languages.
 */

export type PdfLanguage = 'en' | 'ta';

const LABELS = {
  en: {
    invoice: 'Invoice',
    issued: 'Issued',
    due: 'Due',
    billTo: 'Bill to',
    job: 'For job',
    item: 'Item',
    quantity: 'Quantity',
    unitPrice: 'Unit price',
    discount: 'Discount',
    tax: 'Tax',
    amount: 'Amount',
    subtotal: 'Subtotal',
    discountTotal: 'Discounts',
    taxTotal: 'Tax',
    total: 'Total',
    paid: 'Paid',
    balance: 'Balance due',
    payments: 'Payments',
    paidOn: 'Paid on',
    method: 'Method',
    reference: 'Reference',
    reversed: 'Reversed',
    terms: 'Terms',
    notes: 'Notes',
    voided: 'Voided',
    generated: 'Generated',
    status: {
      ISSUED: 'Issued',
      PARTIALLY_PAID: 'Partly paid',
      PAID: 'Paid',
      OVERDUE: 'Overdue',
      VOID: 'Void',
      DRAFT: 'Draft',
    } as Record<string, string>,
    methods: {
      CASH: 'Cash',
      BANK_TRANSFER: 'Bank transfer',
      CARD: 'Card',
      CHEQUE: 'Cheque',
      ONLINE: 'Online',
      OTHER: 'Other',
    } as Record<string, string>,
  },
  ta: {
    invoice: 'விலைப்பட்டியல்',
    issued: 'வழங்கிய தேதி',
    due: 'செலுத்த வேண்டிய தேதி',
    billTo: 'பெறுநர்',
    job: 'வேலைக்காக',
    item: 'உருப்படி',
    quantity: 'அளவு',
    unitPrice: 'அலகு விலை',
    discount: 'தள்ளுபடி',
    tax: 'வரி',
    amount: 'தொகை',
    subtotal: 'துணை மொத்தம்',
    discountTotal: 'தள்ளுபடிகள்',
    taxTotal: 'வரி',
    total: 'மொத்தம்',
    paid: 'செலுத்தப்பட்டது',
    balance: 'செலுத்த வேண்டிய மீதி',
    payments: 'கட்டணங்கள்',
    paidOn: 'செலுத்திய தேதி',
    method: 'முறை',
    reference: 'குறிப்பு',
    reversed: 'திருப்பப்பட்டது',
    terms: 'நிபந்தனைகள்',
    notes: 'குறிப்புகள்',
    voided: 'செல்லாததாக்கப்பட்டது',
    generated: 'உருவாக்கப்பட்டது',
    status: {
      ISSUED: 'வழங்கப்பட்டது',
      PARTIALLY_PAID: 'பகுதி செலுத்தப்பட்டது',
      PAID: 'செலுத்தப்பட்டது',
      OVERDUE: 'தாமதமானது',
      VOID: 'செல்லாதது',
      DRAFT: 'வரைவு',
    } as Record<string, string>,
    methods: {
      CASH: 'பணம்',
      BANK_TRANSFER: 'வங்கிப் பரிமாற்றம்',
      CARD: 'அட்டை',
      CHEQUE: 'காசோலை',
      ONLINE: 'இணையவழி',
      OTHER: 'மற்றவை',
    } as Record<string, string>,
  },
};

export interface InvoiceForPdf {
  number: string | null;
  status: string;
  currency: string;
  customer: { name: string; billingAddress: string | null };
  job: { number: string; title: string } | null;
  subtotal: string;
  discountTotal: string;
  taxTotal: string;
  total: string;
  amountPaid: string;
  balanceDue: string;
  issuedAt: string | null;
  dueAt: string | null;
  voidReason: string | null;
  terms: string | null;
  notes: string | null;
  lines: {
    description: string;
    quantity: string;
    unitPrice: string;
    discountPercent: string;
    taxRate: string;
    total: string;
  }[];
  payments: {
    amount: string;
    method: string;
    reference: string | null;
    paidAt: string;
    reversed: boolean;
  }[];
}

export interface CompanyForPdf {
  name: string;
  countryCode: string;
  timezone: string;
}

/** A calendar date (YYYY-MM-DD) in the company's time zone. */
function day(iso: string | null, timezone: string) {
  if (!iso) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
  return new Intl.DateTimeFormat('en-CA', { timeZone: timezone }).format(new Date(iso));
}

function stamp(d: Date, timezone: string) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(d);
  return `${parts.replace(',', '')} (${timezone})`;
}

function percent(v: string) {
  return Number(v) ? `${v}%` : '—';
}

export async function invoicePdf(
  invoice: InvoiceForPdf,
  company: CompanyForPdf,
  lang: PdfLanguage = 'en',
  now = new Date(),
) {
  const L = LABELS[lang];
  const number = invoice.number ?? '';
  const doc = createDoc({ title: `${L.invoice} ${number}`.trim(), author: company.name });
  const left = PAGE.margin;
  const half = CONTENT_WIDTH / 2;

  // Heading: company on the left, invoice facts on the right.
  write(doc, company.name, left, PAGE.margin, { width: half - 8, bold: true, size: 16 });
  write(doc, company.countryCode, left, doc.y + 2, { width: half - 8, color: COLORS.muted });
  const companyBottom = doc.y;

  const right = left + half;
  write(doc, `${L.invoice} ${number}`, right, PAGE.margin, {
    width: half,
    align: 'right',
    bold: true,
    size: 18,
    color: COLORS.brand,
  });
  const facts = [
    `${L.issued}: ${day(invoice.issuedAt, company.timezone)}`,
    ...(invoice.dueAt ? [`${L.due}: ${day(invoice.dueAt, company.timezone)}`] : []),
    L.status[invoice.status] ?? invoice.status,
  ];
  for (const f of facts) write(doc, f, right, doc.y + 2, { width: half, align: 'right' });
  let y = Math.max(companyBottom, doc.y) + 18;

  if (invoice.status === 'VOID') {
    write(doc, `${L.voided}${invoice.voidReason ? `: ${invoice.voidReason}` : ''}`, left, y, {
      width: CONTENT_WIDTH,
      bold: true,
      color: '#b42318',
    });
    y = doc.y + 10;
  }

  // Bill to and job.
  write(doc, L.billTo, left, y, { bold: true, size: 9, color: COLORS.muted });
  write(doc, invoice.customer.name, left, doc.y + 2, { width: half - 8, bold: true });
  if (invoice.customer.billingAddress)
    write(doc, invoice.customer.billingAddress, left, doc.y + 1, { width: half - 8 });
  const billBottom = doc.y;
  if (invoice.job) {
    write(doc, L.job, right, y, { width: half, bold: true, size: 9, color: COLORS.muted });
    write(doc, `${invoice.job.number} ${invoice.job.title}`, right, doc.y + 2, { width: half });
  }
  y = Math.max(billBottom, doc.y) + 18;

  // Lines.
  y = table(
    doc,
    y,
    [
      { header: L.item, weight: 4.4 },
      { header: L.quantity, weight: 1.3, align: 'right' },
      { header: L.unitPrice, weight: 1.9, align: 'right' },
      { header: L.discount, weight: 1.9, align: 'right' },
      { header: L.tax, weight: 1.1, align: 'right' },
      { header: L.amount, weight: 2, align: 'right' },
    ],
    invoice.lines.map((l) => [
      l.description,
      l.quantity,
      grouped(l.unitPrice),
      percent(l.discountPercent),
      percent(l.taxRate),
      grouped(l.total),
    ]),
  );

  // Totals, right-aligned under the table.
  const totals: [string, string, boolean][] = [
    [L.subtotal, grouped(invoice.subtotal), false],
    [L.discountTotal, `−${grouped(invoice.discountTotal)}`, false],
    [L.taxTotal, grouped(invoice.taxTotal), false],
    [L.total, `${grouped(invoice.total)} ${invoice.currency}`, true],
    [L.paid, grouped(invoice.amountPaid), false],
    [L.balance, `${grouped(invoice.balanceDue)} ${invoice.currency}`, true],
  ];
  y = ensureSpace(doc, y + 10, totals.length * 16 + 10);
  const labelX = left + CONTENT_WIDTH * 0.45;
  const labelW = CONTENT_WIDTH * 0.3;
  const valueX = labelX + labelW;
  const valueW = CONTENT_WIDTH * 0.25;
  for (const [label, value, strong] of totals) {
    const h = Math.max(textHeight(doc, label, { width: labelW, bold: strong }), 12);
    write(doc, label, labelX, y, { width: labelW, bold: strong });
    write(doc, value, valueX, y, { width: valueW, align: 'right', bold: strong });
    y += h + 4;
  }

  // Payments.
  if (invoice.payments.length) {
    y = ensureSpace(doc, y + 14, 60);
    write(doc, L.payments, left, y, { bold: true, size: 11 });
    y = table(
      doc,
      doc.y + 4,
      [
        { header: L.paidOn, weight: 2 },
        { header: L.method, weight: 2.5 },
        { header: L.reference, weight: 4 },
        { header: L.amount, weight: 2, align: 'right' },
      ],
      invoice.payments.map((p) => [
        day(p.paidAt, company.timezone),
        L.methods[p.method] ?? p.method,
        `${p.reference ?? ''}${p.reversed ? ` (${L.reversed})` : ''}`.trim() || '—',
        grouped(p.amount),
      ]),
    );
  }

  // Terms and notes.
  for (const [label, text] of [
    [L.terms, invoice.terms],
    [L.notes, invoice.notes],
  ] as const) {
    if (!text) continue;
    y = ensureSpace(doc, y + 14, 40);
    write(doc, label, left, y, { bold: true, size: 9, color: COLORS.muted });
    write(doc, text, left, doc.y + 2, { width: CONTENT_WIDTH });
    y = doc.y;
  }

  const buffer = await finish(
    doc,
    `${company.name} · ${L.generated} ${stamp(now, company.timezone)}`,
  );
  return { buffer, filename: `${fileName('invoice', number || 'draft')}.pdf` };
}
