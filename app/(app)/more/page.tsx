import Link from 'next/link';
import type { Metadata } from 'next';
import { getFormatter, getTranslations } from 'next-intl/server';
import { requireSession } from '@/lib/auth';
import { ensureLegacyReviews } from '@/lib/native/reviews';
import { db } from '@/lib/db';
import {
  BarChart3,
  BookOpen,
  ChevronRight,
  ClipboardList,
  Lightbulb,
  MessageSquare,
  Settings,
} from 'lucide-react';
import { LogoutButton } from '@/components/auth/logout-button';
import { LanguageSelector } from '@/components/shared/language-selector';
import { ThemeToggle } from '@/components/shared/theme-toggle';

export const metadata: Metadata = { title: 'More' };

const TRAINING_LINKS = [
  { href: '/progress', key: 'progress', icon: BarChart3 },
  { href: '/programs', key: 'programs', icon: ClipboardList },
  { href: '/coach', key: 'coach', icon: Lightbulb },
  { href: '/chat', key: 'chat', icon: MessageSquare },
  { href: '/exercises', key: 'catalog', icon: BookOpen },
] as const;

// Every upstream function stays one tap away without crowding Today or the
// active workout. Preferences and account controls live here on phones; the
// desktop rail repeats them so nothing is hidden on wide screens.
export default async function MorePage() {
  const t = await getTranslations('navigation');
  const dashboardT = await getTranslations('dashboard');
  const format = await getFormatter();
  const session = await requireSession();
  // Inherited legacy session runner: keep an unfinished generic workout
  // reachable here instead of crowding Today.
  await ensureLegacyReviews(session.userId).catch(() => {});
  const nativeReviewCount = await db.nativeHealthReview.count({
    where: { userId: session.userId, state: 'open' },
  });
  const inProgressSession = await db.session.findFirst({
    where: { userId: session.userId, finishedAt: null },
    orderBy: { startedAt: 'desc' },
    select: { id: true, startedAt: true },
  });
  return (
    <main className="flex-1 px-4 py-6 sm:px-6">
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-6">
        <header className="flex flex-col gap-1">
          <h1 className="font-display text-[2rem] leading-[1.06] tracking-tight sm:text-[2.5rem]">
            {t('moreTitle')}
          </h1>
          <p className="text-[15px] text-muted-foreground">{t('moreSubtitle')}</p>
        </header>

        {inProgressSession ? (
          <section aria-labelledby="more-active-session-heading" className="grid gap-2">
            <h2 id="more-active-session-heading" className="rn-label">
              {dashboardT('activeSession')}
            </h2>
            <Link
              href={`/session/${inProgressSession.id}`}
              className="flex min-h-14 items-center justify-between gap-3 rounded-[20px] border border-border bg-card px-4 py-3 text-base font-semibold hover:bg-secondary/60"
            >
              <span className="min-w-0">
                <span className="block">{dashboardT('resumeSession')}</span>
                <span className="block text-xs font-normal text-muted-foreground">
                  {dashboardT('startedOn', {
                    name: dashboardT('sessionFallback'),
                    date: format.dateTime(inProgressSession.startedAt, {
                      day: '2-digit',
                      month: '2-digit',
                      hour: '2-digit',
                      minute: '2-digit',
                    }),
                  })}
                </span>
              </span>
              <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            </Link>
          </section>
        ) : null}

        <section aria-labelledby="more-training-heading" className="grid gap-2">
          <h2 id="more-training-heading" className="rn-label">
            {t('moreTraining')}
          </h2>
          <ul className="overflow-hidden rounded-[20px] border border-border bg-card">
            {TRAINING_LINKS.map((link) => {
              const Icon = link.icon;
              return (
                <li key={link.href} className="border-b border-border last:border-b-0">
                  <Link
                    href={link.href}
                    className="flex min-h-14 items-center gap-3 px-4 py-3 text-base font-semibold hover:bg-secondary/60"
                  >
                    <Icon className="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
                    <span className="min-w-0 flex-1">{t(link.key)}</span>
                    <ChevronRight className="size-4 text-muted-foreground" aria-hidden="true" />
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>

        <section aria-labelledby="more-setup-heading" className="grid gap-2">
          <h2 id="more-setup-heading" className="rn-label">
            {t('morePreferences')}
          </h2>
          <ul className="overflow-hidden rounded-[20px] border border-border bg-card">
            <li className="border-b border-border">
              <Link
                href="/more/preferences"
                className="flex min-h-14 items-center gap-3 px-4 py-3 text-base font-semibold hover:bg-secondary/60"
              >
                <ClipboardList
                  className="size-5 shrink-0 text-muted-foreground"
                  aria-hidden="true"
                />
                <span className="min-w-0 flex-1">
                  {(await getTranslations('machines.preferences'))('openFromMore')}
                </span>
                <ChevronRight className="size-4 text-muted-foreground" aria-hidden="true" />
              </Link>
            </li>
            <li className="border-b border-border">
              <Link
                href="/settings"
                className="flex min-h-14 items-center gap-3 px-4 py-3 text-base font-semibold hover:bg-secondary/60"
              >
                <Settings className="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
                <span className="min-w-0 flex-1">{t('settings')}</span>
                <ChevronRight className="size-4 text-muted-foreground" aria-hidden="true" />
              </Link>
            </li>
            {nativeReviewCount > 0 && (
              <li>
                <Link
                  href="/settings#health-reviews"
                  className="flex min-h-14 items-center gap-3 px-4 py-3 text-base font-semibold hover:bg-secondary/60"
                >
                  <span className="min-w-0 flex-1">
                    {(await getTranslations('machines.nativeReviews'))('title')}
                  </span>
                  <span
                    data-testid="more-review-count"
                    className="rounded-full bg-[hsl(var(--signal))] px-2 py-0.5 text-xs font-bold text-[hsl(var(--signal-foreground))]"
                  >
                    {nativeReviewCount}
                  </span>
                  <ChevronRight className="size-4 text-muted-foreground" aria-hidden="true" />
                </Link>
              </li>
            )}
          </ul>
        </section>

        <section
          aria-labelledby="more-app-heading"
          className="grid gap-3 rounded-[20px] border border-border bg-card p-4"
        >
          <h2 id="more-app-heading" className="rn-label">
            {t('moreAccount')}
          </h2>
          <div className="flex flex-wrap items-center gap-2">
            <ThemeToggle />
            <LanguageSelector />
            <LogoutButton />
          </div>
          <p className="text-sm leading-relaxed text-muted-foreground">{t('morePrivacy')}</p>
        </section>
      </div>
    </main>
  );
}
