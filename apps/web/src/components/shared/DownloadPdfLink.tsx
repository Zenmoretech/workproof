import { FileDown } from 'lucide-react';

/**
 * A link that downloads a PDF document from the API (spec §5 "downloadable
 * document", §6.10). A plain link: the browser sends the session cookie and
 * saves the file.
 */
export function DownloadPdfLink({ href, label }: { href: string; label: string }) {
  return (
    <a
      href={href}
      download
      data-testid="download-pdf"
      className="inline-flex h-touch items-center gap-2 rounded-md border px-4 text-sm font-medium hover:bg-muted"
    >
      <FileDown aria-hidden className="size-4" />
      {label}
    </a>
  );
}
