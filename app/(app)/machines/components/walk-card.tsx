'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { AppleHealthImport } from '@/components/settings/apple-health-import';
import {
  MAX_WALK_MILES,
  MAX_WALK_MINUTES,
  MIN_WALK_MILES,
  localDateInputValue,
  metersToMiles,
  resolveWalkTimestamp,
} from '@/lib/machines';
import styles from '../tracker.module.css';

interface Props {
  todayMeters: number;
  missingDistanceCount: number;
  disabled?: boolean;
  onAddWalk: (miles: number, minutes: number, at: number) => Promise<string | null>;
  onImported: () => void;
}

export function WalkCard({
  todayMeters,
  missingDistanceCount,
  disabled = false,
  onAddWalk,
  onImported,
}: Props) {
  const t = useTranslations('machines.walk');
  const header = useTranslations('machines.header');
  const health = useTranslations('machines.health');
  const [miles, setMiles] = useState('1');
  const [minutes, setMinutes] = useState('');
  const [date, setDate] = useState(() => localDateInputValue(Date.now()));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const todayMiles = metersToMiles(todayMeters);
  const progressLabel = t('progress', { miles: todayMiles.toFixed(2) });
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
        setMiles('1');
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
      <progress
        className={styles.progress}
        max={1}
        value={Math.min(1, todayMeters / 1609.344)}
        aria-label={progressLabel}
      />
      <p className={styles.hint}>{t('manualHint')}</p>
      <form className={styles.walkForm} onSubmit={submit} noValidate>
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
