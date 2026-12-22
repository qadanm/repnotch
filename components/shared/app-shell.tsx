'use client';

import { usePathname } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { LogoutButton } from '@/components/auth/logout-button';
import { LanguageSelector } from '@/components/shared/language-selector';
import { MobileTabBar } from '@/components/shared/mobile-tab-bar';
import { NavLinks } from '@/components/shared/nav-links';
import { OfflineIndicator } from '@/components/shared/offline-indicator';
import { RepnotchLogo } from '@/components/shared/repnotch-logo';
import { ThemeToggle } from '@/components/shared/theme-toggle';
import { UnsentSetsNotice } from '@/components/shared/unsent-sets-notice';

// Standard signed-in shell. `/machines` is intentionally excluded: the tracker
// owns an immersive in-workout chrome (Exit, progress, Plan) and renders its
// own idle navigation when no draft exists.
export function AppShell({
  userId,
  children,
}: {
  userId: string | null;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const t = useTranslations('navigation');
  const isImmersiveRoute = pathname === '/machines';

  if (isImmersiveRoute) {
    return <div className="flex min-h-screen min-w-0 flex-1 flex-col">{children}</div>;
  }

  return (
    <>
      <aside className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col border-r border-border bg-card px-3 py-5 lg:flex">
        <div className="px-3">
          <RepnotchLogo href="/" linkLabel="Repnotch" />
        </div>
        <div className="mt-7 min-h-0 flex-1 overflow-y-auto">
          <NavLinks />
        </div>
        <div className="mt-4 grid gap-2 border-t border-border px-2 pt-3">
          <div className="flex flex-wrap items-center gap-1">
            <ThemeToggle />
            <LanguageSelector />
            <OfflineIndicator userId={userId} />
          </div>
          <UnsentSetsNotice userId={userId} />
          <LogoutButton />
        </div>
      </aside>

      <div className="flex min-h-screen min-w-0 flex-1 flex-col pb-[calc(4rem+env(safe-area-inset-bottom,0px))] lg:pb-0">
        <header className="sticky top-0 z-30 border-b border-border bg-background/95 px-4 py-2 backdrop-blur lg:hidden">
          <div className="mx-auto flex w-full max-w-3xl items-center justify-between gap-2">
            <RepnotchLogo href="/" linkLabel="Repnotch" />
            <div className="flex min-w-0 items-center justify-end gap-1">
              <OfflineIndicator userId={userId} />
              <UnsentSetsNotice userId={userId} />
              <span className="sr-only">{t('sections')}</span>
            </div>
          </div>
        </header>
        {children}
        <MobileTabBar />
      </div>
    </>
  );
}
