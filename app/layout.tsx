import type { Metadata, Viewport } from 'next';
import localFont from 'next/font/local';
import { NextIntlClientProvider } from 'next-intl';
import { getLocale, getMessages, getTranslations } from 'next-intl/server';
import { Toaster } from '@/components/ui/sonner';
import { ThemeProvider } from '@/components/shared/theme-provider';
import { PwaUpdateManager } from '@/components/shared/pwa-update-manager';
import { getViewerTimeZone } from '@/lib/viewer-time-zone-server';
import './globals.css';

// Bundled Space Grotesk Bold (SIL OFL 1.1, notice kept beside the font). No
// remote font request: the app works offline and self-hosted without a CDN.
const spaceGrotesk = localFont({
  src: './fonts/SpaceGrotesk-Bold.ttf',
  weight: '700',
  style: 'normal',
  display: 'swap',
  variable: '--font-display',
  fallback: ['ui-sans-serif', 'system-ui', 'sans-serif'],
});

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('common.metadata');

  return {
    title: {
      default: 'Repnotch',
      template: '%s · Repnotch',
    },
    description: t('description'),
    applicationName: 'Repnotch',
    manifest: '/manifest.json',
    appleWebApp: {
      capable: true,
      statusBarStyle: 'black-translucent',
      title: 'Repnotch',
    },
    icons: {
      icon: [
        { url: '/icons/favicon-16.png', sizes: '16x16', type: 'image/png' },
        { url: '/icons/favicon-32.png', sizes: '32x32', type: 'image/png' },
        { url: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
        { url: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
      ],
      apple: '/icons/apple-touch-icon.png',
    },
  };
}

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#F6F5EF' },
    { media: '(prefers-color-scheme: dark)', color: '#141716' },
  ],
  width: 'device-width',
  initialScale: 1,
  // Keep pinch zoom and text enlargement available (WCAG 1.4.4); layouts
  // must tolerate zoomed / enlarged text without horizontal scrolling.
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const locale = await getLocale();
  const messages = await getMessages();
  const timeZone = await getViewerTimeZone();

  return (
    <html lang={locale} suppressHydrationWarning className={spaceGrotesk.variable}>
      <body className="min-h-screen bg-background font-sans text-foreground antialiased">
        <NextIntlClientProvider messages={messages} timeZone={timeZone}>
          <ThemeProvider>
            <PwaUpdateManager />
            {children}
            <Toaster richColors position="top-center" />
          </ThemeProvider>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
