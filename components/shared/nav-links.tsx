'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useTranslations } from 'next-intl';
import {
  BarChart3,
  BookOpen,
  ClipboardList,
  Dumbbell,
  History,
  Home,
  Lightbulb,
  MessageSquare,
  MoreHorizontal,
  Settings,
} from 'lucide-react';
import { cn } from '@/lib/utils';

const LINKS = [
  { href: '/', label: 'today', icon: Home, exact: true },
  { href: '/machines', label: 'train', icon: Dumbbell },
  { href: '/history', label: 'history', icon: History },
  { href: '/progress', label: 'progress', icon: BarChart3 },
  { href: '/programs', label: 'programs', icon: ClipboardList },
  { href: '/coach', label: 'coach', icon: Lightbulb },
  { href: '/chat', label: 'chat', icon: MessageSquare },
  { href: '/exercises', label: 'catalog', icon: BookOpen },
  { href: '/settings', label: 'settings', icon: Settings },
  { href: '/more', label: 'more', icon: MoreHorizontal },
] as const;

export function isNavLinkActive(pathname: string, href: string, exact = false): boolean {
  if (exact || href === '/') return pathname === href;
  if (href === '/history') return pathname.startsWith('/history');
  return pathname === href || pathname.startsWith(`${href}/`);
}

// Desktop named rail: every destination is visible with a text label, so no
// row is clipped or silently scrolled off-screen.
export function NavLinks() {
  const pathname = usePathname();
  const t = useTranslations('navigation');
  return (
    <nav aria-label={t('sections')} className="px-3">
      <ul className="flex flex-col gap-1">
        {LINKS.map((link) => {
          const active = isNavLinkActive(pathname, link.href, 'exact' in link);
          const Icon = link.icon;
          return (
            <li key={link.href}>
              <Link
                href={link.href}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'relative flex min-h-11 items-center gap-3 rounded-lg px-3 text-sm font-medium',
                  active
                    ? 'bg-secondary font-semibold text-foreground before:absolute before:inset-y-2 before:left-0 before:w-[3px] before:rounded-full before:bg-[hsl(var(--signal))]'
                    : 'text-muted-foreground hover:bg-secondary/60 hover:text-foreground',
                )}
              >
                <Icon className="size-[18px] shrink-0" aria-hidden="true" />
                <span className="truncate">{t(link.label)}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
