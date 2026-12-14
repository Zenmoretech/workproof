'use client';

import { Mic, Sparkles } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useId, useRef, useState } from 'react';
import { Alert } from '@/components/shared/Alert';
import { Button } from '@/components/ui/button';
import { useHydrated } from '@/components/ui/form';
import { ApiError, api } from '@/lib/api-client';
import { AiBadge } from './AiBadge';

export interface JobDraft {
  title: string | null;
  description: string | null;
  priority: string;
  jobTypeId: string | null;
  customerId: string | null;
  siteId: string | null;
  day: string | null;
  start: string | null;
  end: string | null;
  tasks: string[];
}
interface DraftReply {
  draft: JobDraft;
  customer: { id: string; name: string } | null;
  heard: { customerName: string | null; siteAddress: string | null; jobType: string | null };
  customerCandidates: { id: string; name: string }[];
  notice: string;
  model: string;
}

/* The browser's own dictation, where it has one (Chrome, Edge, Safari). */
type Recognition = {
  lang: string;
  interimResults: boolean;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onend: (() => void) | null;
  onerror: (() => void) | null;
  start: () => void;
  stop: () => void;
};
function recognition(): Recognition | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as Record<string, (new () => Recognition) | undefined>;
  const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
  return Ctor ? new Ctor() : null;
}

/**
 * "Voice or message to draft job" (spec §16: the user confirms all extracted
 * fields). Fills in the form below; nothing is saved until the person saves.
 */
export function JobDraftPanel({
  onDraft,
}: {
  onDraft: (d: JobDraft, customer: { id: string; name: string } | null) => void;
}) {
  const t = useTranslations('ai.jobDraft');
  const locale = useLocale();
  const id = useId();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reply, setReply] = useState<DraftReply | null>(null);
  const [listening, setListening] = useState(false);
  const rec = useRef<Recognition | null>(null);

  const hydrated = useHydrated();
  const canListen = hydrated && !!recognition();

  function listen() {
    if (listening) {
      rec.current?.stop();
      return;
    }
    const r = recognition();
    if (!r) return;
    r.lang = locale === 'ta' ? 'ta-LK' : 'en-GB';
    r.interimResults = false;
    r.onresult = (e) => {
      const said = Array.from(e.results)
        .map((x) => x[0]?.transcript ?? '')
        .join(' ');
      setText((before) => (before ? `${before} ${said}` : said));
    };
    r.onend = () => setListening(false);
    r.onerror = () => setListening(false);
    rec.current = r;
    setListening(true);
    r.start();
  }

  async function draft() {
    setBusy(true);
    setError(null);
    try {
      const r = await api.post<DraftReply>('/ai/job-draft', { text });
      setReply(r);
      onDraft(r.draft, r.customer);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('error'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      className="space-y-3 rounded-xl border border-primary/30 bg-accent/40 p-4"
      aria-labelledby={`${id}-h`}
    >
      <h2 id={`${id}-h`} className="flex items-center gap-2 text-base font-semibold">
        <Sparkles aria-hidden className="size-4" />
        {t('title')}
      </h2>
      <label htmlFor={`${id}-text`} className="block text-sm text-muted-foreground">
        {t('hint')}
      </label>
      <textarea
        id={`${id}-text`}
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={3}
        maxLength={2000}
        placeholder={t('placeholder')}
        className="w-full rounded-xl border border-input bg-card px-3 py-2 text-base"
      />
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="outline"
          disabled={busy || text.trim().length < 3}
          aria-busy={busy}
          onClick={() => void draft()}
        >
          {t('fill')}
        </Button>
        {canListen && (
          <Button type="button" variant="outline" aria-pressed={listening} onClick={listen}>
            <Mic aria-hidden className="size-4" />
            {listening ? t('stop') : t('speak')}
          </Button>
        )}
      </div>
      {canListen && <p className="text-xs text-muted-foreground">{t('dictationNote')}</p>}
      {error && <Alert tone="info" title={error} />}
      {reply && (
        <div className="space-y-1 rounded-md border-l-4 border-primary bg-card p-3 text-sm">
          <AiBadge>{t('label', { model: reply.model })}</AiBadge>
          <p>{t('check')}</p>
          {reply.heard.customerName && !reply.draft.customerId && (
            <p>
              {reply.customerCandidates.length
                ? t('customerChoose', {
                    name: reply.heard.customerName,
                    options: reply.customerCandidates.map((c) => c.name).join(', '),
                  })
                : t('customerUnknown', { name: reply.heard.customerName })}
            </p>
          )}
          {reply.heard.siteAddress && !reply.draft.siteId && (
            <p>{t('siteUnknown', { address: reply.heard.siteAddress })}</p>
          )}
        </div>
      )}
    </section>
  );
}
