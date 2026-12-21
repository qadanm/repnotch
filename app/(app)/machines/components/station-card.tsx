'use client';

import { useState, type RefObject } from 'react';
import { useTranslations } from 'next-intl';
import {
  MAX_LB,
  MAX_REPS,
  getVariant,
  machineKey,
  stationIndex,
  variantName,
  type MachineSetupRecord,
  type PreviousResult,
  type StationId,
  type Variant,
} from '@/lib/machines';
import {
  loadProposal,
  stepRepsValue,
  stepWeightValue,
  type LoadProposal,
} from '@/lib/machines-proposal';
import { formatEntryNumber, type Entry, type MachineDraft } from '@/lib/machines-state';
import { MachineSetup, type PhotoActionResult, type SetupFormValues } from './machine-setup';
import styles from '../tracker.module.css';

interface Props {
  draft: MachineDraft;
  station: StationId;
  variant: Variant;
  machineNumber: string;
  setup: MachineSetupRecord | null;
  previous: PreviousResult | null;
  photoUrl: string | null;
  entry: Entry;
  formError: string | null;
  logging: boolean;
  disabled?: boolean;
  canDefer?: boolean;
  occupiedNotice: string | null;
  headingRef: RefObject<HTMLHeadingElement | null>;
  onEntryChange: (field: keyof Entry, value: string | boolean) => void;
  onLog: () => void;
  onSwap: () => void;
  onChooseAnother: () => void;
  onMoveToEnd: () => void;
  onSaveSetup: (values: SetupFormValues) => Promise<'ok' | 'invalid' | 'conflict' | 'error'>;
  onSwitchMachine: (machineNumber: string) => Promise<'ok' | 'invalid' | 'conflict' | 'error'>;
  onPickPhoto: (file: File) => Promise<PhotoActionResult>;
  onRotatePhoto: () => Promise<PhotoActionResult>;
  onRemovePhoto: () => Promise<PhotoActionResult>;
}

const TOTAL_SLOTS = 16;

export function StationCard({
  draft,
  station,
  variant,
  machineNumber,
  setup,
  previous,
  photoUrl,
  entry,
  formError,
  logging,
  disabled = false,
  canDefer = true,
  occupiedNotice,
  headingRef,
  onEntryChange,
  onLog,
  onSwap,
  onChooseAnother,
  onMoveToEnd,
  onSaveSetup,
  onSwitchMachine,
  onPickPhoto,
  onRotatePhoto,
  onRemovePhoto,
}: Props) {
  const t = useTranslations('machines.workout');
  const setupT = useTranslations('machines.setup');
  const [occupiedOpen, setOccupiedOpen] = useState(false);
  const variantDef = getVariant(station, variant);
  const name = variantDef.name;
  const stationSets = draft.sets.filter((s) => s.station === station);
  const totalLogged = draft.sets.length;
  const otherVariant: Variant = variant === 'standard' ? 'alternative' : 'standard';
  const otherName = variantName(station, otherVariant);
  const setupKey = machineKey(station, variant, machineNumber);
  const setupConfig = {
    stepLb: setup?.stepLb ?? null,
    stackPinsLb: setup?.stackPinsLb ?? [],
  };
  const proposal = previous ? loadProposal(previous.sets, setupConfig, setupKey) : null;
  const previousText = previous
    ? previous.sets.map((s) => `${formatEntryNumber(s.lb)} ${t('lbUnit')} × ${s.reps}`).join(', ')
    : '';
  const summaryParts: string[] = [];
  if (setup?.seat) summaryParts.push(setupT('seatValue', { value: setup.seat }));
  if (setup?.adjustments) summaryParts.push(setup.adjustments);
  if (machineNumber) summaryParts.push(setupT('machineValue', { value: machineNumber }));
  const setNumber = stationSets.length + 1;
  const weightId = `weight-${station}`;
  const repsId = `reps-${station}`;
  const easyId = `easy-${station}`;
  const hasPins = (setup?.stackPinsLb.length ?? 0) > 0;
  const busy = logging || disabled;

  function reasonText(p: LoadProposal): string {
    const lb = p.lb != null ? formatEntryNumber(p.lb) : '';
    switch (p.reason) {
      case 'one-notch':
        return t('suggestPin', { lb });
      case 'step':
        return t('suggestUp', { lb });
      case 'top':
        return t('suggestTop', { lb });
      case 'gap':
        return t('suggestGap', { lb });
      case 'check-stack':
        return t('suggestCheckStack');
      case 'repeat':
        return hasPins ? t('suggestRepeat', { lb }) : t('suggestRepeatNoPins', { lb });
      default:
        return t('suggestHold');
    }
  }

  return (
    <section className={styles.card} aria-labelledby="station-heading">
      <div className={styles.railHead}>
        <p className={styles.eyebrow}>
          <span aria-hidden="true" className={styles.dot} />
          {t('stationOf', { current: stationIndex(station) + 1 })} ·{' '}
          {t('setsLogged', { count: totalLogged })}
        </p>
      </div>
      <div className={styles.rail} aria-hidden="true">
        {Array.from({ length: TOTAL_SLOTS }, (_, i) => (
          <i
            key={i}
            className={
              i < totalLogged ? styles.railOn : i === totalLogged ? styles.railNext : undefined
            }
          />
        ))}
      </div>
      <h2 id="station-heading" ref={headingRef} tabIndex={-1} className={styles.stationTitle}>
        {name}
      </h2>
      <h3 className={styles.setLine}>{t('setLabel', { number: setNumber })}</h3>

      {photoUrl && (
        // eslint-disable-next-line @next/next/no-img-element -- device-local blob URL, not optimizable by next/image
        <img src={photoUrl} alt={setupT('photoAlt', { name })} className={styles.photo} />
      )}
      <p className={styles.cue}>{variantDef.cue}</p>

      <div className={styles.setupGrid}>
        <div>
          <p className={styles.metaLabel}>{t('setupLabel')}</p>
          {summaryParts.length > 0 ? (
            <p className={styles.setupValue}>{summaryParts.join(' · ')}</p>
          ) : (
            <p className={styles.setupEmpty}>{t('setupNotSet')}</p>
          )}
        </div>
        <div>
          <p className={styles.metaLabel}>{t('lastTimeLabel')}</p>
          {previous ? (
            <p className={styles.lastValue}>{previousText}</p>
          ) : (
            <p className={styles.lastEmpty}>{t('firstVisit')}</p>
          )}
        </div>
      </div>

      {previous && stationSets.length === 0 && proposal && (
        <p className={proposal.up ? styles.reasonUp : styles.reason}>{reasonText(proposal)}</p>
      )}

      {stationSets.length > 0 && (
        <ul className={styles.doneSets} aria-label={setupT('summary')}>
          {stationSets.map((set, i) => (
            <li key={set.localId} className={styles.doneSet}>
              <strong>
                {t('setDone', {
                  number: i + 1,
                  lb: formatEntryNumber(set.lb),
                  reps: set.reps,
                })}
              </strong>
              {set.easy === true && (
                <span className={styles.effortTag}>{t('effortConfirmed')}</span>
              )}
            </li>
          ))}
        </ul>
      )}

      <form
        className={styles.logForm}
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          onLog();
        }}
      >
        <div className={styles.fieldsGrid}>
          <div className={styles.fieldGroup}>
            <label className={styles.metaLabel} htmlFor={weightId}>
              {t('weightLabel')}
            </label>
            <div className={styles.stepper}>
              <button
                type="button"
                className={styles.stepButton}
                aria-label={t('decreaseWeight')}
                disabled={busy}
                onClick={() => onEntryChange('lb', stepWeightValue(entry.lb, -1, setupConfig))}
              >
                −
              </button>
              <input
                id={weightId}
                name="lb"
                className={styles.stepInput}
                type="number"
                inputMode="decimal"
                step="any"
                min="0.01"
                max={MAX_LB}
                required
                autoComplete="off"
                enterKeyHint="done"
                value={entry.lb}
                onChange={(e) => onEntryChange('lb', e.target.value)}
                disabled={busy}
              />
              <button
                type="button"
                className={styles.stepButton}
                aria-label={t('increaseWeight')}
                disabled={busy}
                onClick={() => onEntryChange('lb', stepWeightValue(entry.lb, 1, setupConfig))}
              >
                +
              </button>
            </div>
          </div>
          <div className={styles.fieldGroup}>
            <label className={styles.metaLabel} htmlFor={repsId}>
              {t('repsLabel')}
            </label>
            <div className={styles.stepper}>
              <button
                type="button"
                className={styles.stepButton}
                aria-label={t('decreaseReps')}
                disabled={busy}
                onClick={() => onEntryChange('reps', stepRepsValue(entry.reps, -1))}
              >
                −
              </button>
              <input
                id={repsId}
                name="reps"
                className={styles.stepInput}
                type="number"
                inputMode="numeric"
                step="1"
                min="1"
                max={MAX_REPS}
                required
                autoComplete="off"
                enterKeyHint="done"
                value={entry.reps}
                onChange={(e) => onEntryChange('reps', e.target.value)}
                disabled={busy}
              />
              <button
                type="button"
                className={styles.stepButton}
                aria-label={t('increaseReps')}
                disabled={busy}
                onClick={() => onEntryChange('reps', stepRepsValue(entry.reps, 1))}
              >
                +
              </button>
            </div>
          </div>
        </div>
        <label className={styles.checkRow} htmlFor={easyId}>
          <input
            id={easyId}
            name="easy"
            type="checkbox"
            checked={entry.easy}
            onChange={(e) => onEntryChange('easy', e.target.checked)}
            disabled={busy}
          />
          <span>{t('easyLabel')}</span>
        </label>
        {formError && (
          <p role="alert" className={styles.errorText}>
            {formError}
          </p>
        )}
        <button type="submit" className={styles.primaryButton} disabled={busy}>
          {logging ? t('logging') : t('logSet', { number: setNumber })}
        </button>
      </form>

      <div className={styles.actionsRow}>
        {stationSets.length === 0 ? (
          <button type="button" className={styles.secondaryButton} onClick={onSwap} disabled={busy}>
            {t('swapTo', { name: otherName })}
          </button>
        ) : (
          <p className={styles.hint}>{t('swapLocked')}</p>
        )}
        {canDefer && (
          <button
            type="button"
            className={styles.secondaryButton}
            onClick={onMoveToEnd}
            disabled={busy}
          >
            {t('doLater')}
          </button>
        )}
      </div>

      <div className={styles.occupiedBlock}>
        <button
          type="button"
          className={styles.linkButton}
          aria-expanded={occupiedOpen}
          aria-controls="occupied-actions"
          onClick={() => setOccupiedOpen((open) => !open)}
        >
          {t('occupied')}
        </button>
        {occupiedOpen && (
          <div id="occupied-actions" className={styles.buttonRow}>
            <button
              type="button"
              className={styles.secondaryButton}
              onClick={() => {
                setOccupiedOpen(false);
                onChooseAnother();
              }}
              disabled={busy}
            >
              {t('occupiedChoose')}
            </button>
            <button
              type="button"
              className={styles.secondaryButton}
              onClick={() => {
                setOccupiedOpen(false);
                onMoveToEnd();
              }}
              disabled={busy}
            >
              {t('occupiedMoveEnd')}
            </button>
          </div>
        )}
        {occupiedNotice && (
          <p role="status" className={styles.hint}>
            {occupiedNotice}
          </p>
        )}
      </div>

      <details className={styles.setupDetails}>
        <summary>{setupT('summary')}</summary>
        <MachineSetup
          key={setupKey}
          machineNumber={machineNumber}
          setup={setup}
          photoUrl={photoUrl}
          hasSets={stationSets.length > 0}
          disabled={disabled}
          onSaveSetup={onSaveSetup}
          onSwitchMachine={onSwitchMachine}
          onPickPhoto={onPickPhoto}
          onRotatePhoto={onRotatePhoto}
          onRemovePhoto={onRemovePhoto}
        />
      </details>
    </section>
  );
}
