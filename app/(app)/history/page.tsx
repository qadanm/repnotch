import { getLocale, getTimeZone, getTranslations } from 'next-intl/server';
import { CalendarDays } from 'lucide-react';
import { db } from '@/lib/db';
import { requireSession } from '@/lib/auth';
import { EmptyState } from '@/components/ui/empty-state';
import { applyBodyweight, totalVolume } from '@/lib/stats';
import { formatWeight } from '@/lib/units';
import { cardioDistanceUnit, formatDistance, formatDuration } from '@/lib/cardio';
import { HistoryFilters } from '@/components/history/history-filters';
import { HistoryTabs } from '@/components/history/history-tabs';
import { LogPastWorkoutButton } from '@/components/history/log-past-workout-button';
import {
  HistoryCalendar,
  type HistoryCalendarSession,
} from '@/components/history/history-calendar';
import { HistoryZoneSync } from '@/components/history/history-zone-sync';
import { getExerciseDisplayName } from '@/i18n/exercise-names';
import { getTrainingDisplayName } from '@/i18n/training-names';
import { programDisplayName } from '@/lib/generated-sessions';
import { parseExerciseMachineKey } from '@/lib/machines';
import {
  dateKeyInTimeZone,
  formatMonthKey,
  getMonthDateKeyBounds,
  getMonthQueryRange,
  historyMonthOrFilter,
  historySessionDateKey,
  parseMonthKey,
  resolveCalendarTimeZone,
} from '@/lib/history-calendar';

interface SearchParams {
  programId?: string;
  month?: string;
  day?: string;
  tz?: string;
}

export default async function HistoryPage(props: { searchParams: Promise<SearchParams> }) {
  const t = await getTranslations('history');
  const detailT = await getTranslations('history.detail');
  const cardioT = await getTranslations('machines.cardio');
  const common = await getTranslations('common');
  const locale = await getLocale();
  const cardioLabels = {
    walk: cardioT('walk'),
    treadmill: cardioT('treadmill'),
    bike: cardioT('bike'),
    elliptical: cardioT('elliptical'),
  } as const;
  const generatedLabel = common('generatedSessionsProgram');
  const localize = (name: string) => getTrainingDisplayName(name, locale);
  const searchParams = await props.searchParams;
  const timeZone = resolveCalendarTimeZone(searchParams.tz, await getTimeZone());
  const auth = await requireSession();
  const month = parseMonthKey(searchParams.month, new Date(), timeZone);
  const monthKey = formatMonthKey(month);
  const monthRange = getMonthQueryRange(month);
  const monthKeys = getMonthDateKeyBounds(month);
  const programFilter = searchParams.programId ? { programId: searchParams.programId } : {};

  const [sessions, programs, user, totalHistoryCount, workouts, gyms] = await Promise.all([
    db.session.findMany({
      where: {
        userId: auth.userId,
        finishedAt: { not: null },
        ...programFilter,
        OR: historyMonthOrFilter(month),
      },
      orderBy: [{ startedAt: 'asc' }, { id: 'asc' }],
      include: {
        workout: { select: { name: true } },
        program: { select: { name: true, kind: true } },
        gym: { select: { name: true } },
        exercises: { orderBy: { order: 'asc' }, select: { exerciseId: true } },
        sets: {
          select: {
            weight: true,
            reps: true,
            isWarmup: true,
            durationSec: true,
            distanceM: true,
            avgHr: true,
            maxHr: true,
            speedKmh: true,
            inclinePct: true,
            resistanceLevel: true,
            enteredWeight: true,
            enteredUnit: true,
            enteredDistance: true,
            enteredDistanceUnit: true,
            cardioActivity: true,
            gymEquipmentId: true,
            equipmentNameSnapshot: true,
            completedAt: true,
            exercise: {
              select: {
                id: true,
                usesBodyweight: true,
                name: true,
                category: true,
                machineKey: true,
              },
            },
          },
        },
      },
    }),
    db.program.findMany({
      where: { userId: auth.userId },
      orderBy: [{ isActive: 'desc' }, { startDate: 'desc' }],
      select: { id: true, name: true, kind: true },
    }),
    db.user.findUnique({
      where: { id: auth.userId },
      select: { bodyweight: true, unit: true, distanceUnit: true, activeGymId: true },
    }),
    db.session.count({
      where: { userId: auth.userId, finishedAt: { not: null } },
    }),
    // The workouts "Log a past workout" offers (issue #389): the active
    // program's first.
    db.workout.findMany({
      where: { program: { userId: auth.userId } },
      orderBy: [{ program: { isActive: 'desc' } }, { programId: 'asc' }, { order: 'asc' }],
      select: { id: true, name: true, program: { select: { name: true, kind: true } } },
    }),
    db.gym.findMany({
      where: { userId: auth.userId },
      orderBy: { name: 'asc' },
      select: { id: true, name: true },
    }),
  ]);

  const unit = user?.unit ?? 'KG';
  const distanceUnit = cardioDistanceUnit(user);
  // Exclude adjacent days fetched by the padded instant range; date-only rows
  // stay on their exact stored localDate bounds above.
  const monthSessions = sessions.filter((session) =>
    historySessionDateKey(
      {
        startedAt: session.startedAt,
        localDate: session.localDate,
        datePrecision: session.datePrecision,
      },
      timeZone,
    ).startsWith(`${monthKey}-`),
  );

  const calendarSessions: HistoryCalendarSession[] = monthSessions.map((session) => {
    const working = session.sets.filter((set) => !set.isWarmup);
    const enrichedSets = applyBodyweight(
      session.sets.map((set) => ({
        weight: set.weight,
        reps: set.reps,
        isWarmup: set.isWarmup,
        durationSec: set.durationSec,
        usesBodyweight: set.exercise.usesBodyweight,
      })),
      user?.bodyweight,
    );
    const cardioSets = working.filter(
      (set) =>
        set.exercise.category === 'CARDIO' || (set.durationSec != null && set.durationSec > 0),
    );
    const isCardio = working.length > 0 && cardioSets.length === working.length;
    const isMachineImport = Boolean(session.importKey?.startsWith('machines:'));
    const isMachineStrength =
      isMachineImport && session.sets.some((set) => set.exercise.category !== 'CARDIO');
    const durationMin = session.finishedAt
      ? Math.round((session.finishedAt.getTime() - session.startedAt.getTime()) / 60000)
      : null;
    const cardioDurationSec = cardioSets.reduce((sum, set) => sum + (set.durationSec ?? 0), 0);
    const cardioAvgHr = cardioSets.find((set) => set.avgHr != null)?.avgHr ?? null;
    const explicitActivities = cardioSets
      .map((set) => set.cardioActivity)
      .filter(
        (value): value is 'walk' | 'treadmill' | 'bike' | 'elliptical' =>
          value === 'walk' || value === 'treadmill' || value === 'bike' || value === 'elliptical',
      );
    const explicitActivity =
      explicitActivities.length === cardioSets.length && new Set(explicitActivities).size === 1
        ? explicitActivities[0]
        : null;

    // Machine list truth: frozen station order, exact-equipment groups and
    // typed load primary (display conversion labelled, never substituted).
    let machineSummary: string | null = null;
    let detailLine: string | null = null;
    if (isMachineStrength) {
      const rank = new Map(session.exercises.map((entry, index) => [entry.exerciseId, index]));
      const ordered = [...session.sets].sort((a, b) => {
        const rankA = rank.get(a.exercise.id) ?? Number.MAX_SAFE_INTEGER;
        const rankB = rank.get(b.exercise.id) ?? Number.MAX_SAFE_INTEGER;
        if (rankA !== rankB) return rankA - rankB;
        if (a.isWarmup !== b.isWarmup) return a.isWarmup ? 1 : -1;
        return a.completedAt.getTime() - b.completedAt.getTime();
      });
      const groups = new Map<
        string,
        { label: string; first: (typeof ordered)[number] | null; count: number }
      >();
      for (const set of ordered) {
        if (set.exercise.category === 'CARDIO') continue;
        const snapshot = set.equipmentNameSnapshot?.trim() || null;
        const key = set.gymEquipmentId
          ? `eq:${set.gymEquipmentId}`
          : `unknown:${set.exercise.id}:${snapshot ?? ''}`;
        const label = snapshot || getExerciseDisplayName(set.exercise.name, locale);
        const group = groups.get(key);
        if (!group) {
          groups.set(key, { label, first: set.isWarmup ? null : set, count: 1 });
        } else {
          group.count += 1;
          if (!group.first && !set.isWarmup) group.first = set;
        }
      }
      const displayUnit = unit === 'KG' ? 'kg' : 'lb';
      const loadText = (set: (typeof ordered)[number]) => {
        const typed =
          set.enteredWeight && (set.enteredUnit === 'lb' || set.enteredUnit === 'kg')
            ? `${set.enteredWeight} ${set.enteredUnit}`
            : null;
        if (typed) {
          if (set.enteredUnit !== displayUnit) {
            const converted = formatWeight(set.weight, unit, { decimals: 1, locale });
            return `${typed} (${detailT('convertedValue', { value: converted })}) × ${set.reps}`;
          }
          return `${typed} × ${set.reps}`;
        }
        return `${formatWeight(set.weight, unit, { decimals: 1, locale })} × ${set.reps}`;
      };
      const summaries = [...groups.values()]
        .filter((group) => group.first != null)
        .map((group) => `${group.label} · ${loadText(group.first!)}`);
      machineSummary = summaries.length > 0 ? summaries.join(' · ') : null;
      detailLine = [session.gym?.name, detailT('machineCount', { count: groups.size })]
        .filter(Boolean)
        .join(' · ');
    }

    // Cardio list truth: typed distance stays primary; a display-unit
    // conversion is marked with ≈. Generic imported names are never retagged.
    let cardioDistanceLabel: string | null = null;
    if (isCardio) {
      const typedSet = cardioSets.find(
        (set) =>
          set.enteredDistance &&
          (set.enteredDistanceUnit === 'mi' || set.enteredDistanceUnit === 'km'),
      );
      if (typedSet) {
        const typedUnit = typedSet.enteredDistanceUnit as 'mi' | 'km';
        const typed = `${typedSet.enteredDistance} ${typedUnit}`;
        if (typedUnit !== distanceUnit) {
          const meters =
            typedSet.distanceM ??
            Number(typedSet.enteredDistance) * (typedUnit === 'mi' ? 1609.344 : 1000);
          const converted = formatDistance(meters, distanceUnit);
          cardioDistanceLabel = `${typed} (${detailT('convertedValue', { value: converted })})`;
        } else {
          cardioDistanceLabel = typed;
        }
      } else {
        const total = cardioSets.reduce((sum, set) => sum + (set.distanceM ?? 0), 0);
        cardioDistanceLabel = total > 0 ? formatDistance(total, distanceUnit) : null;
      }
    }

    const cardioName = explicitActivity
      ? cardioLabels[explicitActivity]
      : cardioSets[0]?.exercise.name
        ? getExerciseDisplayName(cardioSets[0].exercise.name, locale)
        : isMachineImport
          ? detailT('cardioTitle')
          : t('cardio');

    const title = session.workout?.name
      ? getTrainingDisplayName(session.workout.name, locale)
      : isCardio
        ? cardioName
        : isMachineStrength
          ? working.length >= 16
            ? detailT('machineWorkoutTitle')
            : detailT('partialMachineWorkoutTitle')
          : session.program?.kind === 'GENERATED_SESSIONS'
            ? common('generatedSession')
            : t('freeSession');

    let artId: string | null = null;
    let artKind: 'machine' | 'cardio' | null = null;
    if (isCardio) {
      if (explicitActivity) {
        artId = `cardio-${explicitActivity}`;
        artKind = 'cardio';
      } else if (isMachineImport && cardioSets[0]?.exercise.name === 'Walking') {
        artId = 'cardio-walk';
        artKind = 'cardio';
      } else {
        artKind = 'cardio';
      }
    } else if (isMachineStrength) {
      const firstKnown = session.sets.find(
        (set) => set.exercise.category !== 'CARDIO' && set.gymEquipmentId,
      );
      const parsed = firstKnown
        ? parseExerciseMachineKey(firstKnown.exercise.machineKey ?? null)
        : null;
      if (parsed) {
        artId = `${parsed.station}-${parsed.variant}`;
        artKind = 'machine';
      }
    }

    return {
      id: session.id,
      startedAt: session.startedAt.toISOString(),
      localDate: session.localDate,
      datePrecision: session.datePrecision,
      title,
      artId,
      artKind,
      detailLine,
      machineSummary,
      programName: session.program?.name
        ? programDisplayName(session.program, generatedLabel, localize)
        : null,
      workingSets: working.length,
      volumeLabel:
        isCardio || isMachineStrength
          ? null
          : t('volumeShort', {
              weight: formatWeight(totalVolume(enrichedSets), unit, {
                decimals: 0,
                locale,
              }),
            }),
      durationLabel:
        !isCardio && durationMin != null && durationMin >= 1
          ? t('minutes', { count: durationMin })
          : null,
      cardioDistanceLabel,
      cardioDurationLabel:
        isCardio && cardioDurationSec > 0 ? formatDuration(cardioDurationSec) : null,
      cardioHeartRateLabel: isCardio && cardioAvgHr != null ? `${cardioAvgHr} bpm` : null,
      // Logged through MCP log_session (issue #632): only that path sets an
      // importKey, so a bad import is easy to spot and delete. Machine Day
      // uses the same key for its own idempotency; those are logged by the
      // lifter in the app, not by an agent.
      loggedByAgent: session.importKey != null && !session.importKey.startsWith('machines:'),
    };
  });

  return (
    <main className="flex-1 px-4 py-6 sm:px-6">
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <h1 className="font-display text-[2rem] leading-[1.06] tracking-tight sm:text-[2.5rem]">
              {t('title')}
            </h1>
          </div>
          <LogPastWorkoutButton
            gyms={gyms}
            activeGymId={user?.activeGymId ?? null}
            workouts={workouts.map((workout) => ({
              id: workout.id,
              name: `${programDisplayName(workout.program, generatedLabel, localize)} - ${getTrainingDisplayName(workout.name, locale)}`,
            }))}
          />
        </div>

        <HistoryZoneSync />
        <HistoryTabs active="sessions" />

        <HistoryFilters
          programs={programs}
          selectedProgramId={searchParams.programId}
          selectedMonth={monthKey}
        />

        {totalHistoryCount === 0 ? (
          <EmptyState
            icon={CalendarDays}
            title={t('emptyTitle')}
            description={t('emptyDescription')}
            action={{ label: t('firstSession'), href: '/session/new' }}
          />
        ) : (
          <HistoryCalendar
            monthKey={monthKey}
            initialDay={searchParams.day}
            serverTodayKey={dateKeyInTimeZone(new Date(), timeZone)}
            sessions={calendarSessions}
            selectedProgramId={searchParams.programId}
            timeZone={timeZone}
          />
        )}
      </div>
    </main>
  );
}
