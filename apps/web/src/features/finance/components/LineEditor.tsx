'use client';

import { Plus, Trash2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { currencyDecimals, documentLine, documentTotals } from '@workproof/shared';
import { Button } from '@/components/ui/button';
import type { TaxRate } from '../types';

export interface EditableLine {
  key: string;
  description: string;
  quantity: string;
  unitPrice: string;
  discountPercent: string;
  taxRate: string;
}

export const blankLine = (taxRate = '0'): EditableLine => ({
  key: crypto.randomUUID(),
  description: '',
  quantity: '1',
  unitPrice: '',
  discountPercent: '0',
  taxRate,
});

const isNum = (v: string) => /^\d{1,12}(\.\d{1,4})?$/.test(v.trim());

/** A line's numbers with blank fields as 0 (a half-typed line must not break the preview). */
const numbers = (l: EditableLine) => ({
  quantity: l.quantity.trim() || '0',
  unitPrice: l.unitPrice.trim() || '0',
  discountPercent: l.discountPercent.trim() || '0',
  taxRate: l.taxRate.trim() || '0',
});
const previewable = (l: EditableLine) => Object.values(numbers(l)).every(isNum);

/** The lines as the API expects them (blank lines dropped). */
export function linesForApi(lines: EditableLine[]) {
  return lines
    .filter((l) => l.description.trim())
    .map((l) => ({
      description: l.description.trim(),
      quantity: l.quantity.trim(),
      unitPrice: l.unitPrice.trim() || '0',
      discountPercent: l.discountPercent.trim() || '0',
      taxRate: l.taxRate.trim() || '0',
    }));
}

/**
 * Quote and invoice lines (spec §6.9): description, quantity, rate, discount and
 * tax. Totals are previewed with the same exact decimal maths the server uses,
 * so what you see is what is saved.
 */
export function LineEditor({
  lines,
  onChange,
  currency,
  taxRates,
}: {
  lines: EditableLine[];
  onChange: (lines: EditableLine[]) => void;
  currency: string;
  taxRates: TaxRate[];
}) {
  const t = useTranslations('finance.lines');
  const decimals = currencyDecimals(currency);
  const totals = documentTotals(
    lines
      .filter((l) => l.description.trim() && previewable(l))
      .map((l) => documentLine(numbers(l), decimals)),
    decimals,
  );
  const set = (key: string, patch: Partial<EditableLine>) =>
    onChange(lines.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const control = 'h-touch w-full rounded-xl border border-input bg-card px-2 text-base';
  const current = taxRates.filter((r) => r.current);

  return (
    <fieldset className="space-y-3">
      <legend className="text-sm font-semibold">{t('title')}</legend>
      {lines.map((l, n) => {
        const amounts = previewable(l) ? documentLine(numbers(l), decimals) : null;
        return (
          <div
            key={l.key}
            className="grid gap-2 rounded-md border p-3 sm:grid-cols-12"
            data-testid="line"
          >
            <label className="space-y-1 text-xs font-medium sm:col-span-4">
              <span>{t('description', { n: n + 1 })}</span>
              <input
                value={l.description}
                onChange={(e) => set(l.key, { description: e.target.value })}
                maxLength={500}
                className={control}
              />
            </label>
            <label className="space-y-1 text-xs font-medium sm:col-span-2">
              <span>{t('quantity')}</span>
              <input
                value={l.quantity}
                inputMode="decimal"
                onChange={(e) => set(l.key, { quantity: e.target.value })}
                className={control}
              />
            </label>
            <label className="space-y-1 text-xs font-medium sm:col-span-2">
              <span>{t('unitPrice')}</span>
              <input
                value={l.unitPrice}
                inputMode="decimal"
                onChange={(e) => set(l.key, { unitPrice: e.target.value })}
                className={control}
              />
            </label>
            <label className="space-y-1 text-xs font-medium sm:col-span-1">
              <span>{t('discount')}</span>
              <input
                value={l.discountPercent}
                inputMode="decimal"
                onChange={(e) => set(l.key, { discountPercent: e.target.value })}
                className={control}
              />
            </label>
            <label className="space-y-1 text-xs font-medium sm:col-span-2">
              <span>{t('tax')}</span>
              {current.length > 0 ? (
                <select
                  value={l.taxRate}
                  onChange={(e) => set(l.key, { taxRate: e.target.value })}
                  className={control}
                >
                  <option value="0">{t('noTax')}</option>
                  {current.map((r) => (
                    <option key={r.id} value={r.ratePercent}>
                      {r.name} {r.ratePercent}%
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  value={l.taxRate}
                  inputMode="decimal"
                  onChange={(e) => set(l.key, { taxRate: e.target.value })}
                  className={control}
                />
              )}
            </label>
            <div className="flex items-end justify-between gap-2 sm:col-span-1 sm:flex-col sm:items-end">
              <span className="text-sm font-medium tabular-nums">{amounts?.total ?? '—'}</span>
              <Button
                variant="outline"
                className="h-9 px-2"
                aria-label={t('remove', { n: n + 1 })}
                onClick={() => onChange(lines.filter((x) => x.key !== l.key))}
              >
                <Trash2 aria-hidden className="size-4" />
              </Button>
            </div>
          </div>
        );
      })}
      <Button
        variant="outline"
        onClick={() => onChange([...lines, blankLine(current[0]?.ratePercent ?? '0')])}
      >
        <Plus aria-hidden className="size-4" />
        {t('add')}
      </Button>
      <dl
        className="ml-auto grid max-w-xs grid-cols-2 gap-1 text-sm tabular-nums"
        aria-label={t('totals')}
      >
        <dt>{t('subtotal')}</dt>
        <dd className="text-right">{totals.subtotal}</dd>
        <dt>{t('discountTotal')}</dt>
        <dd className="text-right">−{totals.discount}</dd>
        <dt>{t('taxTotal')}</dt>
        <dd className="text-right">{totals.tax}</dd>
        <dt className="font-semibold">{t('total')}</dt>
        <dd className="text-right font-semibold">
          {totals.total} {currency}
        </dd>
      </dl>
    </fieldset>
  );
}
