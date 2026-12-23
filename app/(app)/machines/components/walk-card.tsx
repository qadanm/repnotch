'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { AppleHealthImport } from '@/components/settings/apple-health-import';
import {
  MAX_WALK_MILES,
  MAX_WALK_MINUTES,
  MILE_M,
  MIN_WALK_MILES,
  localDateInputValue,
  metersToMiles,
  resolveWalkTimestamp,
} from '@/lib/machines';
import styles from '../tracker.module.css';

interface Props {
  todayMeters: number;
  missingDistanceCount: number;
  goalEnabled?: boolean;
  goalMeters?: number;
  disabled?: boolean;
  onAddWalk: (miles: number, minutes: number, at: number) => Promise<string | null>;
  onImported: () => void;
}

export function WalkCard({
  todayMeters,
  missingDistanceCount,
  goalEnabled = true,
  goalMeters = MILE_M,
  disabled = false,
  onAddWalk,
  onImported,
}: Props) {
  const t = useTranslations('machines.walk');
  const header = useTranslations('machines.header');
  const health = useTranslations('machines.health');
  const [miles, setMiles] = useState('');
  const [minutes, setMinutes] = useState('');
  const [date, setDate] = useState(() => localDateInputValue(Date.now()));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const todayMiles = metersToMiles(todayMeters);
  const goalMiles = metersToMiles(goalMeters);
  const goalLabel = goalMiles.toFixed(goalMiles % 1 === 0 ? 0 : 2);
  const progressLabel = !goalEnabled
    ? t('goalOff')
    : goalMiles >= 0.999 && goalMiles <= 1.001
      ? t('progress', { miles: todayMiles.toFixed(2) })
      : t('progressCustom', { miles: todayMiles.toFixed(2), goal: goalLabel });
  const todayDate = localDateInputValue(Date.now());

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const milesText = miles.trim();
    const minutesText = minutes.trim();
    const milesValue = /^\d+(?:\.\d+)?$/.test(milesText) ? Number(milesText) : NaN;
    const minutesValue = /^\d+(?:\.\d+)?$/.test(minutesText) ? Number(minutesText) : NaN;
    if (
      !Number.isFinite(milesValue) ||
      milesValue < MIN_WALK_MILES ||
      milesValue > MAX_WALK_MILES ||
      !Number.isFinite(minutesValue) ||
      minutesValue < 1 ||
      minutesValue > MAX_WALK_MINUTES
    ) {
      setError(t('invalid'));
      return;
    }
    const when = resolveWalkTimestamp(date, Date.now());
    if (!when.ok) {
      setError(when.reason === 'future' ? t('futureDate') : t('invalid'));
      return;
    }
    setBusy(true);
    try {
      const failure = await onAddWalk(milesValue, minutesValue, when.at);
      if (failure) {
        setError(failure);
      } else {
        setMiles('');
        setMinutes('');
        setDate(localDateInputValue(Date.now()));
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <section id="walk" className={styles.card} aria-labelledby="walk-heading">
      <h2 id="walk-heading" className={styles.sectionTitle}>
        {t('title')}
      </h2>
      <p className={styles.walkProgressText}>{progressLabel}</p>
      {goalEnabled && (
        <progress
          className={styles.progress}
          max={Math.max(0.01, goalMiles)}
          value={Math.min(Math.max(0.01, goalMiles), todayMiles)}
          aria-label={progressLabel}
        />
      )}
      <p className={styles.hint}>{t('manualHint')}</p>
      <form className={styles.walkForm} onSubmit={submit} noValidate>
        <button
          type="button"
          className={styles.secondaryButton}
          onClick={() => {
            setMiles('1');
            if (minutes.trim() === '') setMinutes('20');
          }}
          disabled={busy || disabled}
        >
          {t('usePreset')}
        </button>
        <div className={styles.pair}>
          <label className={styles.field}>
            <span>{t('miles')}</span>
            <input
              name="miles"
              type="number"
              inputMode="decimal"
              step="0.01"
              min={MIN_WALK_MILES}
              max={MAX_WALK_MILES}
              value={miles}
              onChange={(e) => setMiles(e.target.value)}
              disabled={busy || disabled}
              required
            />
          </label>
          <label className={styles.field}>
            <span>{t('minutes')}</span>
            <input
              name="minutes"
              type="number"
              inputMode="numeric"
              step="1"
              min="1"
              max={MAX_WALK_MINUTES}
              value={minutes}
              onChange={(e) => setMinutes(e.target.value)}
              disabled={busy || disabled}
              required
            />
          </label>
        </div>
        <label className={styles.field}>
          <span>{t('date')}</span>
          <input
            name="date"
            type="date"
            max={todayDate}
            value={date}
            onChange={(e) => setDate(e.target.value)}
            disabled={busy || disabled}
            required
          />
        </label>
        {error && (
          <p role="alert" className={styles.errorText}>
            {error}
          </p>
        )}
        <button type="submit" className={styles.secondaryButton} disabled={busy || disabled}>
          {t('add')}
        </button>
      </form>
      {missingDistanceCount > 0 && (
        <p className={styles.hint}>{header('missingWalkNote', { count: missingDistanceCount })}</p>
      )}
      <details className={styles.healthDetails}>
        <summary>{health('summary')}</summary>
        <p className={styles.hint}>{health('note')}</p>
        <AppleHealthImport reviewWalkOverlaps onImported={onImported} />
      </details>
    </section>
  );
}
