import type { Request, Response } from 'express';
import { z } from 'zod';

/** ?lang=en|ta: the language of a document's labels (the app's two languages). */
export const pdfQuery = z.object({ lang: z.enum(['en', 'ta']).default('en') });
export const langOf = (req: Request) => (req.valid!.query as z.infer<typeof pdfQuery>).lang;

/** Sends a generated PDF as a download. Documents hold customer data: never cached by shared caches. */
export function sendPdf(res: Response, pdf: { buffer: Buffer; filename: string }) {
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${pdf.filename}"`);
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('Content-Length', String(pdf.buffer.length));
  return res.end(pdf.buffer);
}
