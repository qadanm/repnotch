import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { cn } from '@/lib/utils';

// Sessions and Progress are two tabs of the same History destination. The
// direct /progress route stays intact as the second tab's own URL.
export async function HistoryTabs({ active }: { active: 'sessions' | 'progress' }) {
  const t = await getTranslations('machines.historyTabs');
  const tabs = [
    { id: 'sessions', href: '/history', label: t('sessions') },
    { id: 'progress', href: '/progress', label: t('progress') },
  ] as const;
  return (
    <nav
      aria-label={t('label')}
      className="inline-flex rounded-xl border border-border bg-secondary/60 p-1"
    >
      {tabs.map((tab) => (
        <Link
          key={tab.id}
          href={tab.href}
          aria-current={active === tab.id ? 'page' : undefined}
          className={cn(
            'inline-flex min-h-11 items-center rounded-lg px-4 text-sm font-semibold',
            active === tab.id
              ? 'bg-card text-foreground shadow-sm'
              : 'text-muted-foreground hover:text-foreground',
          )}
        >
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}
