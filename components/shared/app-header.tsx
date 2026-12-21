'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { LogoutButton } from '@/components/auth/logout-button';
import { LanguageSelector } from '@/components/shared/language-selector';
import { NavLinks } from '@/components/shared/nav-links';
import { OfflineIndicator } from '@/components/shared/offline-indicator';
import { RepnotchLogo } from '@/components/shared/repnotch-logo';
import { ThemeToggle } from '@/components/shared/theme-toggle';
import { UnsentSetsNotice } from '@/components/shared/unsent-sets-notice';

// App shell header. Standard screens show the full navigation; the Machine Day
// circuit uses a quieter header with a clear exit (the draft is kept on this
// device) and the same account, language, theme and sync controls so nothing
// becomes unreachable while logging.
export function AppHeader({ userId }: { userId: string | null }) {
  const pathname = usePathname();
  const t = useTranslations('navigation');
  const inCircuit = pathname === '/machines';

  if (inCircuit) {
    return (
      <header className="sticky top-0 z-30 border-b border-border bg-background/95 backdrop-blur">
        <div className="mx-auto flex w-full max-w-2xl flex-wrap items-center justify-between gap-x-3 gap-y-1 px-4 py-2 sm:px-6">
          <div className="flex items-center gap-2">
            <RepnotchLogo href="/" linkLabel="Repnotch" />
          </div>
          <div className="flex min-w-0 flex-wrap items-center justify-end gap-1">
            <OfflineIndicator userId={userId} />
            <UnsentSetsNotice userId={userId} />
            <LanguageSelector />
            <ThemeToggle />
            <Link
              href="/"
              className="inline-flex min-h-11 items-center rounded-lg border border-border px-3 text-sm font-semibold hover:bg-secondary"
            >
              {t('exit')}
            </Link>
            <LogoutButton />
          </div>
        </div>
      </header>
    );
  }

  return (
    <header className="sticky top-0 z-30 border-b border-border bg-background/95 backdrop-blur">
      <div className="mx-auto flex w-full max-w-5xl flex-wrap items-center justify-between gap-x-3 gap-y-1 px-4 py-2 sm:px-6">
        <RepnotchLogo href="/" linkLabel="Repnotch" />
        <div className="flex min-w-0 flex-wrap items-center justify-end gap-1">
          <OfflineIndicator userId={userId} />
          <UnsentSetsNotice userId={userId} />
          <LanguageSelector />
          <ThemeToggle />
          <LogoutButton />
        </div>
      </div>
      <div className="mx-auto w-full max-w-5xl">
        <NavLinks />
      </div>
    </header>
  );
}
