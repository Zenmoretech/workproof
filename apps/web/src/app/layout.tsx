import type { Metadata, Viewport } from 'next';
import { Noto_Sans_Tamil, Plus_Jakarta_Sans } from 'next/font/google';
import { NextIntlClientProvider } from 'next-intl';
import { getLocale } from 'next-intl/server';
import type { ReactNode } from 'react';
import { BrowserErrorReporting } from '@/components/shared/BrowserErrorReporting';
import { ServiceWorkerRegister } from '@/components/shared/ServiceWorkerRegister';
import { siteUrl } from '@/lib/site-url';
import './globals.css';

// Self-hosted at build time (no requests to Google from the browser; CSP font-src 'self').
const jakarta = Plus_Jakarta_Sans({
  subsets: ['latin'],
  variable: '--font-jakarta',
  display: 'swap',
});
const tamil = Noto_Sans_Tamil({
  subsets: ['tamil'],
  variable: '--font-tamil',
  display: 'swap',
});

export const metadata: Metadata = {
  // Full addresses for link previews, the sitemap and the preview image.
  metadataBase: new URL(siteUrl()),
  title: { default: 'WorkProof', template: '%s · WorkProof' },
  description: 'Every Job. Every Action. Every Proof.',
  applicationName: 'WorkProof',
  openGraph: { type: 'website', siteName: 'WorkProof' },
  twitter: { card: 'summary_large_image' },
  icons: {
    icon: [
      { url: '/icons/icon.svg', type: 'image/svg+xml' },
      { url: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
    ],
    apple: '/icons/apple-touch-icon.png',
  },
  appleWebApp: { capable: true, title: 'WorkProof', statusBarStyle: 'default' },
};

export const viewport: Viewport = {
  themeColor: '#0a6a8f',
  width: 'device-width',
  initialScale: 1,
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  const locale = await getLocale();

  return (
    <html lang={locale} className={`${jakarta.variable} ${tamil.variable}`}>
      <body className="min-h-dvh">
        <NextIntlClientProvider>{children}</NextIntlClientProvider>
        <ServiceWorkerRegister />
        <BrowserErrorReporting />
      </body>
    </html>
  );
}
