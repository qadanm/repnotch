'use client';

import type { RefObject } from 'react';
import { useTranslations } from 'next-intl';
import { stations, type Variant } from '@/lib/machines';
import { chosenVariant, type MachineDraft } from '@/lib/machines-state';
import { displayWeightUnitLabel, formatDisplayWeight } from '@/lib/machines-units';
import type { MachineWeightUnit } from '@/lib/machines-preferences';
import styles from '../tracker.module.css';

interface Props {
  draft: MachineDraft;
  headingRef: RefObject<HTMLHeadingElement | null>;
  busy?: boolean;
  weightUnit?: MachineWeightUnit;
  onUndo: () => void;
  onFinish: () => void;
}

export function ReviewCard({
  draft,
  headingRef,
  busy = false,
  weightUnit = 'LB',
  onUndo,
  onFinish,
}: Props) {
  const t = useTranslations('machines.workout');
  const unitLabel = displayWeightUnitLabel(weightUnit);

  return (
    <section className={styles.card} aria-labelledby="review-heading">
      <p className={styles.eyebrow}>{t('reviewEyebrow')}</p>
      <h2 id="review-heading" ref={headingRef} tabIndex={-1} className={styles.stationTitle}>
        {t('reviewTitle')}
      </h2>
      <p className={styles.hint}>{t('reviewBody')}</p>
      <ol className={styles.reviewList}>
        {stations.map((station, index) => {
          const sets = draft.sets.filter((s) => s.station === station.id);
          const variant: Variant = sets[0]?.variant ?? chosenVariant(draft, station.id);
          const name = station.variants[variant === 'standard' ? 0 : 1].name;
          const done = sets.length === 2;
          return (
            <li key={station.id} className={styles.reviewItem}>
              <div className={styles.reviewHead}>
                <strong>
                  {index + 1}. {name}
                </strong>
                <span className={done ? styles.doneTag : styles.pendingTag}>
                  {done ? t('reviewDone') : t('reviewPending')}
                </span>
              </div>
              <p className={styles.reviewSets}>
                {sets
                  .map(
                    (set) =>
                      `${formatDisplayWeight(set.lb, weightUnit)} ${unitLabel} × ${set.reps}`,
                  )
                  .join(' · ')}
              </p>
            </li>
          );
        })}
      </ol>
      <div className={styles.footerActions}>
        <button
          type="button"
          className={styles.secondaryButton}
          onClick={onUndo}
          disabled={busy || draft.sets.length === 0}
        >
          {t('undoSet')}
        </button>
        <button type="button" className={styles.primaryButton} onClick={onFinish} disabled={busy}>
          {t('finish')}
        </button>
      </div>
    </section>
  );
}
