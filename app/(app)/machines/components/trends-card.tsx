'use client';

import { useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import {
  INCH_CM,
  POUND_KG,
  kgToLb,
  cmToInches,
  type WaistEntryData,
  type WeightEntryData,
} from '@/lib/machines';
import styles from '../tracker.module.css';

interface Props {
  weights: readonly WeightEntryData[];
  waists: readonly WaistEntryData[];
  disabled?: boolean;
  onSaveMeasurement: (metric: 'weight' | 'waist', value: number) => Promise<string | null>;
}

interface Point {
  at: number;
  value: number;
}

function TrendChart({
  title,
  points,
  unit,
  id,
  locale,
}: {
  title: string;
  points: Point[];
  unit: string;
  id: string;
  locale: string;
}) {
  const t = useTranslations('machines.measurements');
  const dateFormat = new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric' });
  const fullFormat = new Intl.DateTimeFormat(locale, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
  const last = points.at(-1);
  if (!last) {
    return (
      <div className={styles.trend}>
        <h3 className={styles.trendTitle}>{title}</h3>
        <p className={styles.trendValue}>{t('noEntries')}</p>
      </div>
    );
  }
  if (points.length === 1) {
    return (
      <div className={styles.trend}>
        <h3 className={styles.trendTitle}>{title}</h3>
        <p className={styles.trendValue}>
          {last.value.toFixed(1)} {unit}
        </p>
        <p className={styles.hint}>{t('addOneMore')}</p>
      </div>
    );
  }
  const values = points.map((p) => p.value);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const width = 160;
  const height = 48;
  const padX = 5;
  const padY = 6;
  const coords = points.map((p, i) => ({
    x: padX + (i * (width - padX * 2)) / (points.length - 1),
    y: padY + (height - padY * 2) * (1 - (p.value - min) / span),
  }));
  const polyline = coords.map((c) => `${c.x.toFixed(2)},${c.y.toFixed(2)}`).join(' ');
  const first = points[0]!;
  const change = last.value - first.value;
  const signed = `${change > 0 ? '+' : ''}${change.toFixed(1)}`;
  const fromLabel = dateFormat.format(new Date(first.at));
  const toLabel = dateFormat.format(new Date(last.at));

  return (
    <div className={styles.trend}>
      <h3 className={styles.trendTitle}>{title}</h3>
      <p className={styles.trendValue}>
        {last.value.toFixed(1)} {unit}
      </p>
      <svg
        id={id}
        className={styles.chart}
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={t('chartAria', {
          title,
          from: fullFormat.format(new Date(first.at)),
          to: fullFormat.format(new Date(last.at)),
        })}
      >
        <line
          x1={padX}
          x2={width - padX}
          y1={height - padY}
          y2={height - padY}
          stroke="currentColor"
          strokeOpacity="0.18"
          strokeWidth="1"
        />
        <polyline
          points={polyline}
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {coords.map((c, i) => (
          <circle key={i} cx={c.x} cy={c.y} r="2.4" fill="currentColor" />
        ))}
      </svg>
      <p className={styles.chartRange}>
        {fromLabel} - {toLabel}
      </p>
      <p className={styles.hint}>{t('changeSince', { change: signed, unit, date: fromLabel })}</p>
    </div>
  );
}

export function TrendsCard({ weights, waists, disabled = false, onSaveMeasurement }: Props) {
  const t = useTranslations('machines.measurements');
  const locale = useLocale();
  const [metric, setMetric] = useState<'weight' | 'waist'>('weight');
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);

  // Snapshot arrays are newest first; charts read oldest to newest.
  const weightPoints: Point[] = [...weights]
    .reverse()
    .map((entry) => ({ at: entry.at, value: kgToLb(entry.kg) }));
  const waistPoints: Point[] = [...waists]
    .reverse()
    .map((entry) => ({ at: entry.at, value: cmToInches(entry.cm) }));
  const includesHealth = weights.some((entry) => entry.source === 'apple-health');

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSaved(false);
    const text = value.trim();
    if (text === '' || !/^\d+(?:\.\d+)?$/.test(text)) {
      setError(t('required'));
      return;
    }
    const numeric = Number(text);
    if (!Number.isFinite(numeric) || numeric <= 0) {
      setError(t('required'));
      return;
    }
    if (metric === 'weight') {
      const kg = numeric * POUND_KG;
      if (kg < 20 || kg > 300) {
        setError(t('weightRange'));
        return;
      }
    } else {
      const cm = numeric * INCH_CM;
      if (cm < 1 || cm > 300) {
        setError(t('waistRange'));
        return;
      }
    }
    setBusy(true);
    try {
      const failure = await onSaveMeasurement(metric, numeric);
      if (failure) {
        setError(failure);
      } else {
        setValue('');
        setSaved(true);
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={styles.card} aria-labelledby="trends-heading">
      <h2 id="trends-heading" className={styles.sectionTitle}>
        {t('title')}
      </h2>
      <div className={styles.trendsGrid}>
        <TrendChart
          id="weight-chart"
          title={t('weight')}
          points={weightPoints}
          unit="lb"
          locale={locale}
        />
        <TrendChart
          id="waist-chart"
          title={t('waist')}
          points={waistPoints}
          unit="in"
          locale={locale}
        />
      </div>
      {includesHealth && <p className={styles.hint}>{t('includesHealth')}</p>}
      <form className={styles.measureForm} onSubmit={submit} noValidate>
        <div className={styles.pair}>
          <label className={styles.field}>
            <span>{t('metricAria')}</span>
            <select
              aria-label={t('metricAria')}
              name="metric"
              value={metric}
              onChange={(e) => {
                setMetric(e.target.value === 'waist' ? 'waist' : 'weight');
                setError(null);
                setSaved(false);
              }}
              disabled={busy || disabled}
            >
              <option value="weight">{t('weightLabel')}</option>
              <option value="waist">{t('waistLabel')}</option>
            </select>
          </label>
          <label className={styles.field}>
            <span>{t('readingAria')}</span>
            <input
              aria-label={t('readingAria')}
              type="number"
              name="value"
              inputMode="decimal"
              step="any"
              min="0.01"
              value={value}
              onChange={(e) => {
                setValue(e.target.value);
                setSaved(false);
              }}
              disabled={busy || disabled}
              required
            />
          </label>
        </div>
        {error && (
          <p role="alert" className={styles.errorText}>
            {error}
          </p>
        )}
        {saved && (
          <p role="status" className={styles.hint}>
            {t('saved')}
          </p>
        )}
        <button type="submit" className={styles.secondaryButton} disabled={busy || disabled}>
          {t('save')}
        </button>
      </form>
    </section>
  );
}
