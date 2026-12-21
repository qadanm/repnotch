'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { cn } from '@/lib/utils';

const LINKS = [
  { href: '/', label: 'home' },
  { href: '/machines', label: 'machines' },
  { href: '/history', label: 'history' },
  { href: '/progress', label: 'progress' },
  { href: '/coach', label: 'coach' },
  { href: '/chat', label: 'chat' },
  { href: '/programs', label: 'programs' },
  { href: '/exercises', label: 'catalog' },
  { href: '/settings', label: 'settings' },
] as const;

// Calm horizontal navigation. It scrolls inside its own row on narrow screens
// so every section stays reachable without wrapping into a wall of links or
// pushing the page sideways. The active item is marked by weight, colour and
// an underline, never by colour alone.
export function NavLinks() {
  const pathname = usePathname();
  const locale = useLocale();
  const t = useTranslations('navigation');
  return (
    <nav aria-label={t('sections')} className="rn-rule border-t bg-background/95 px-2 sm:px-4">
      <ul className="-mx-0.5 flex items-center gap-0.5 overflow-x-auto px-0.5 py-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {LINKS.map((link) => {
          const active = link.href === '/' ? pathname === '/' : pathname.startsWith(link.href);
          return (
            <li key={link.href} className="shrink-0">
              <Link
                href={link.href}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'relative inline-flex min-h-11 items-center rounded-lg px-3 text-sm font-medium',
                  locale === 'zh-CN' && 'whitespace-nowrap',
                  active
                    ? 'bg-secondary font-semibold text-foreground after:absolute after:inset-x-3 after:bottom-1 after:h-[3px] after:rounded-full after:bg-primary'
                    : 'text-muted-foreground hover:bg-secondary/60 hover:text-foreground',
                )}
              >
                {t(link.label)}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
