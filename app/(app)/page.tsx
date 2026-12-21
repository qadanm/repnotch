import Link from 'next/link';
import { Play, AlertCircle, Lightbulb } from 'lucide-react';
import { getFormatter, getLocale, getTranslations } from 'next-intl/server';
import { db } from '@/lib/db';
import { requireSession } from '@/lib/auth';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { getHomeInsight } from '@/lib/home-insight';
import { getTrainingDisplayName } from '@/i18n/training-names';
import { programDisplayName } from '@/lib/generated-sessions';
import { loadMachineSnapshot } from '@/lib/machines-server';
import { isSuggestedLiftDay, localDay, metersToMiles, weeklySummary } from '@/lib/machines';
import { TodayMachineActions } from '@/components/shared/today-machine-actions';
import { WeekStrip } from '@/app/(app)/machines/components/week-strip';

const DAY_KEYS = [
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
  'sunday',
] as const;

export default async function DashboardPage() {
  const t = await getTranslations('dashboard');
  const common = await getTranslations('common');
  const machineT = await getTranslations('machines');
  const format = await getFormatter();
  const locale = await getLocale();
  const session = await requireSession();

  const snapshot = await loadMachineSnapshot(session.userId);
  const now = new Date(snapshot.now);
  const summary = weeklySummary(
    snapshot.weekSessions.map((s) => ({ at: s.at, sets: s.sets, walkMeters: s.walkMeters })),
    now,
  );
  const todayKey = localDay(now);
  const todayWalkMeters = snapshot.weekSessions
    .filter((s) => localDay(new Date(s.at)) === todayKey)
    .reduce((total, s) => total + s.walkMeters, 0);
  const walkingDay = !isSuggestedLiftDay(now);
  const dateLabel = new Intl.DateTimeFormat(locale, {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  }).format(now);

  // Look for an unfinished session to offer resuming it.
  const inProgressSession = await db.session.findFirst({
    where: { userId: session.userId, finishedAt: null },
    orderBy: { startedAt: 'desc' },
    include: { workout: { select: { name: true } } },
  });

  const activeProgram = await db.program.findFirst({
    where: { userId: session.userId, isActive: true },
    include: {
      workouts: {
        orderBy: { order: 'asc' },
        include: { _count: { select: { exercises: true } } },
      },
    },
  });

  // Proactive coach insight (issue #237): the single highest-priority
  // deterministic signal (recommended deload / stalled lift / fresh PR /
  // on-track), composed from the existing derivations. Display-only, no LLM
  // call; null on a brand-new account with no history.
  const insight = await getHomeInsight(session.userId, new Date(), locale);

  return (
    <main className="flex-1 px-4 py-6 sm:px-6">
      <div className="mx-auto flex max-w-2xl flex-col gap-6">
        <div className="flex flex-col gap-1">
          <p className="rn-label">{dateLabel}</p>
          <h1 className="font-display text-[2.125rem] leading-[1.09] tracking-tight sm:text-[2.875rem] sm:leading-[1.06]">
            {machineT('header.todayLabel')}
          </h1>
        </div>

        <section
          aria-labelledby="machine-today-heading"
          className="overflow-hidden rounded-2xl border border-border bg-card"
        >
          <div className="grid sm:grid-cols-[minmax(0,1fr)_12rem]">
            <div className="flex min-w-0 flex-col gap-3 p-5 sm:p-6">
              <p className="rn-label flex items-center gap-2">
                <span
                  aria-hidden="true"
                  className="inline-block size-2.5 rounded-full bg-primary"
                />
                {machineT('today.eyebrow')}
              </p>
              <h2
                id="machine-today-heading"
                className="font-display text-[2.125rem] leading-[1.09] tracking-tight sm:text-[2.5rem] sm:leading-[1.06]"
              >
                {machineT('today.headline')}
              </h2>
              <p className="max-w-prose text-[15px] leading-relaxed text-muted-foreground">
                {machineT('today.body')}
              </p>
              <TodayMachineActions userId={session.userId} walkingDay={walkingDay} />
              <p className="text-xs text-muted-foreground">{machineT('today.noRequirements')}</p>
            </div>
            <div className="relative hidden min-h-56 sm:block">
              {/* eslint-disable-next-line @next/next/no-img-element -- static local editorial artwork */}
              <img
                src="/brand/selector.jpg"
                alt=""
                className="absolute inset-0 size-full object-cover object-[center_38%]"
              />
              <span className="absolute bottom-2 right-2 max-w-[10.5rem] bg-black/75 px-2 py-1 text-[10px] leading-tight text-white">
                {machineT('today.illustrationNote')}
              </span>
            </div>
          </div>
        </section>

        <section
          aria-label={machineT('nav')}
          className="rounded-xl border border-border bg-card p-4 sm:p-5"
        >
          <WeekStrip summary={summary} now={now} />
          <p className="mt-3 border-t border-border pt-3 text-sm font-semibold">
            {machineT('today.walkToday', {
              miles: metersToMiles(todayWalkMeters).toFixed(2),
            })}
          </p>
        </section>

        <section
          id="other-training"
          aria-labelledby="other-training-heading"
          className="flex scroll-mt-24 flex-col gap-4"
        >
          <div className="flex items-baseline justify-between gap-3 border-t border-border pt-5">
            <h2
              id="other-training-heading"
              className="shrink-0 font-display text-xl leading-tight tracking-tight"
            >
              {machineT('today.otherTraining')}
            </h2>
            <span className="min-w-0 truncate text-xs text-muted-foreground">{session.email}</span>
          </div>

          {inProgressSession ? (
            <Card className="border-primary/40 bg-primary/5">
              <CardHeader className="pb-3">
                <CardTitle className="text-base">{t('activeSession')}</CardTitle>
                <CardDescription>
                  {t('startedOn', {
                    name: inProgressSession.workout?.name
                      ? getTrainingDisplayName(inProgressSession.workout.name, locale)
                      : t('sessionFallback'),
                    date: format.dateTime(inProgressSession.startedAt, {
                      day: '2-digit',
                      month: '2-digit',
                      hour: '2-digit',
                      minute: '2-digit',
                    }),
                  })}
                </CardDescription>
              </CardHeader>
              <CardContent>
                <Button asChild className="min-h-tap w-full text-base">
                  <Link href={`/session/${inProgressSession.id}`}>{t('resumeSession')}</Link>
                </Button>
              </CardContent>
            </Card>
          ) : !activeProgram ? (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">{t('noActiveProgram')}</CardTitle>
                <CardDescription>{t('noActiveProgramDescription')}</CardDescription>
              </CardHeader>
              <CardContent>
                <div className="flex flex-wrap gap-2">
                  <Button asChild>
                    <Link href="/programs">{t('viewPrograms')}</Link>
                  </Button>
                  <Button asChild variant="outline">
                    <Link href="/session/new">{t('startEmpty')}</Link>
                  </Button>
                </div>
              </CardContent>
            </Card>
          ) : activeProgram.workouts.length === 0 ? (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">{t('emptyProgram')}</CardTitle>
                <CardDescription>
                  {t('emptyProgramDescription', {
                    name: programDisplayName(
                      activeProgram,
                      common('generatedSessionsProgram'),
                      (name) => getTrainingDisplayName(name, locale),
                    ),
                  })}
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="flex flex-wrap gap-2">
                  <Button asChild>
                    <Link href={`/programs/${activeProgram.id}`}>{t('configureProgram')}</Link>
                  </Button>
                  <Button asChild variant="outline">
                    <Link href="/session/new">{t('startEmpty')}</Link>
                  </Button>
                </div>
              </CardContent>
            </Card>
          ) : (
            <>
              <Card>
                <CardHeader className="pb-3">
                  <CardTitle className="text-base">{t('startSession')}</CardTitle>
                  <CardDescription>
                    {t('activeProgram', {
                      name: programDisplayName(
                        activeProgram,
                        common('generatedSessionsProgram'),
                        (name) => getTrainingDisplayName(name, locale),
                      ),
                    })}
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <Button asChild className="min-h-tap w-full text-base">
                    <Link href="/session/new">
                      <Play className="size-5" />
                      <span className="ml-2">{t('chooseSession')}</span>
                    </Link>
                  </Button>
                </CardContent>
              </Card>

              <div>
                <h3 className="mb-2 font-mono text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  {t('programSessions')}
                </h3>
                <ul className="flex flex-col gap-2">
                  {activeProgram.workouts.map((w) => {
                    const dayKey = w.dayOfWeek != null ? DAY_KEYS[w.dayOfWeek - 1] : null;
                    const day = dayKey ? common(`days.${dayKey}`) : null;
                    const empty = w._count.exercises === 0;
                    return (
                      <li key={w.id}>
                        <Card>
                          <CardContent className="flex items-center justify-between gap-3 p-3">
                            <div className="min-w-0">
                              <p className="truncate text-sm font-medium">
                                {getTrainingDisplayName(w.name, locale)}
                              </p>
                              <div className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
                                {day && <Badge variant="secondary">{day}</Badge>}
                                <span>
                                  {common('counts.exercises', { count: w._count.exercises })}
                                </span>
                                {empty && (
                                  <span className="flex items-center gap-1 text-amber-600">
                                    <AlertCircle className="size-3" />
                                    {common('states.empty')}
                                  </span>
                                )}
                              </div>
                            </div>
                          </CardContent>
                        </Card>
                      </li>
                    );
                  })}
                </ul>
              </div>
            </>
          )}

          {insight && (
            <Link href={insight.href} className="block">
              <Card className="transition-colors hover:bg-secondary/40">
                <CardHeader className="pb-3">
                  <CardTitle className="flex items-center gap-2 text-base">
                    <Lightbulb className="size-4 text-[#A8320B] dark:text-[#FF906D]" />
                    {insight.title}
                  </CardTitle>
                  <CardDescription>{insight.detail}</CardDescription>
                </CardHeader>
              </Card>
            </Link>
          )}
        </section>
      </div>
    </main>
  );
}
