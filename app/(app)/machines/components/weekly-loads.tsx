'use client';

import { useTranslations } from 'next-intl';
import { localDay, stationIndex, variantName, week, type WeekSessionData } from '@/lib/machines';
import { displayWeightUnitLabel, formatDisplayWeight } from '@/lib/machines-units';
import type { MachineWeightUnit } from '@/lib/machines-preferences';
import styles from '../tracker.module.css';

interface Props {
  weekSessions: readonly WeekSessionData[];
  now: Date;
  weightUnit?: MachineWeightUnit;
}

interface MachineRow {
  key: string;
  machine: string;
  sets: number;
  order: number;
  loads: string[];
}

// Accessible weekly table of actual loads logged per physical machine. The
// dates come from the same local Monday-Sunday week as the lifting and walking
// totals, so a delayed upload still lands on the day it happened.
export function WeeklyMachineLoads({ weekSessions, now, weightUnit = 'LB' }: Props) {
  const t = useTranslations('machines.workout');
  const unitLabel = displayWeightUnitLabel(weightUnit);
  const days = new Set(week(now));
  const rows = new Map<string, MachineRow>();

  for (const session of weekSessions) {
    if (!days.has(localDay(new Date(session.at)))) continue;
    for (const set of session.sets) {
      const key = `${set.station}:${set.variant}:${set.machineNumber}`;
      const row =
        rows.get(key) ??
        ({
          key,
          machine:
            variantName(set.station, set.variant) +
            (set.machineNumber ? ` #${set.machineNumber}` : ''),
          sets: 0,
          order: stationIndex(set.station),
          loads: [],
        } satisfies MachineRow);
      row.sets += 1;
      row.loads.push(`${formatDisplayWeight(set.lb, weightUnit)} ${unitLabel} × ${set.reps}`);
      rows.set(key, row);
    }
  }

  const ordered = [...rows.values()].sort(
    (a, b) => a.order - b.order || a.machine.localeCompare(b.machine),
  );

  return (
    <section className={styles.card} aria-labelledby="loads-heading">
      <h2 id="loads-heading" className={styles.sectionTitle}>
        {t('byMachineTitle')}
      </h2>
      <p className={styles.hint}>{t('byMachineHint')}</p>
      {ordered.length === 0 ? (
        <p className={styles.hint}>{t('byMachineEmpty')}</p>
      ) : (
        <div className={styles.tableWrap}>
          <table className={styles.loadsTable}>
            <caption className={styles.visuallyHidden}>{t('byMachineTitle')}</caption>
            <thead>
              <tr>
                <th scope="col">{t('machineColumn')}</th>
                <th scope="col">{t('setsColumn')}</th>
                <th scope="col">{t('loadsColumn')}</th>
              </tr>
            </thead>
            <tbody>
              {ordered.map((row) => (
                <tr key={row.key}>
                  <th scope="row">{row.machine}</th>
                  <td>{row.sets}</td>
                  <td>{row.loads.join(' · ')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
