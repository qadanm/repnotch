'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { Dumbbell, History, Home, MoreHorizontal } from 'lucide-react';
import { cn } from '@/lib/utils';

const EXTRA_PATHS = ['/more', '/settings', '/programs', '/coach', '/chat', '/exercises'];

function activeTab(pathname: string): 'today' | 'train' | 'history' | 'more' {
  if (pathname === '/') return 'today';
  if (pathname === '/machines' || pathname.startsWith('/machines/')) return 'train';
  if (pathname === '/history' || pathname.startsWith('/history/') || pathname === '/progress') {
    return 'history';
  }
  if (EXTRA_PATHS.some((path) => pathname === path || pathname.startsWith(`${path}/`))) {
    return 'more';
  }
  return 'more';
}

// Four visible phone destinations. Every extra upstream feature stays reachable
// from More; the active destination is marked by weight, colour, an icon and a
// signal line, never colour alone.
export function MobileTabBar() {
  const pathname = usePathname();
  const t = useTranslations('navigation');
  const active = activeTab(pathname);
  const tabs = [
    { id: 'today', href: '/', label: t('today'), icon: Home },
    { id: 'train', href: '/machines', label: t('train'), icon: Dumbbell },
    { id: 'history', href: '/history', label: t('history'), icon: History },
    { id: 'more', href: '/more', label: t('more'), icon: MoreHorizontal },
  ] as const;
  return (
    <nav
      aria-label={t('sections')}
      className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-card pb-[env(safe-area-inset-bottom)] lg:hidden"
    >
      <ul className="mx-auto grid max-w-xl grid-cols-4">
        {tabs.map((tab) => {
          const isActive = active === tab.id;
          const Icon = tab.icon;
          return (
            <li key={tab.id}>
              <Link
                href={tab.href}
                aria-current={isActive ? 'page' : undefined}
                className={cn(
                  'relative flex min-h-16 flex-col items-center justify-center gap-0.5 px-2 text-xs font-medium',
                  isActive
                    ? 'font-semibold text-foreground before:absolute before:inset-x-5 before:top-0 before:h-[3px] before:rounded-b-full before:bg-[hsl(var(--signal))]'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                <Icon className="size-5" aria-hidden="true" />
                <span>{tab.label}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
