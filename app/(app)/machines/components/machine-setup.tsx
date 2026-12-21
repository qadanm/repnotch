'use client';

import { useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import {
  MAX_LB,
  machineNumberPattern,
  normalizeMachineNumber,
  type MachineSetupRecord,
} from '@/lib/machines';
import { formatEntryNumber } from '@/lib/machines-state';
import styles from '../tracker.module.css';

export interface SetupFormValues {
  machineNumber: string;
  seat: string;
  adjustments: string;
  stepLb: number | null;
  stackPinsLb: number[];
}

export type PhotoActionResult = 'ok' | 'decode' | 'storage' | 'insecure';

interface Props {
  machineNumber: string;
  setup: MachineSetupRecord | null;
  photoUrl: string | null;
  hasSets: boolean;
  disabled?: boolean;
  onSaveSetup: (values: SetupFormValues) => Promise<'ok' | 'invalid' | 'conflict' | 'error'>;
  onSwitchMachine: (machineNumber: string) => Promise<'ok' | 'invalid' | 'conflict' | 'error'>;
  onPickPhoto: (file: File) => Promise<PhotoActionResult>;
  onRotatePhoto: () => Promise<PhotoActionResult>;
  onRemovePhoto: () => Promise<PhotoActionResult>;
}

type ParsedPins = { ok: true; pins: number[] } | { ok: false; duplicate: boolean };

function parseStackPins(text: string): ParsedPins {
  const trimmed = text.trim();
  if (trimmed === '') return { ok: true, pins: [] };
  const parts = trimmed.split(/[,\s]+/).filter(Boolean);
  if (parts.length > 100) return { ok: false, duplicate: false };
  const pins: number[] = [];
  for (const part of parts) {
    if (!/^\d+(?:\.\d+)?$/.test(part)) return { ok: false, duplicate: false };
    const value = Number(part);
    if (!Number.isFinite(value) || value <= 0 || value > MAX_LB) {
      return { ok: false, duplicate: false };
    }
    pins.push(Math.round(value * 100) / 100);
  }
  if (new Set(pins).size !== pins.length) return { ok: false, duplicate: true };
  return { ok: true, pins: pins.sort((a, b) => a - b) };
}

function parseStep(text: string): number | null | 'invalid' {
  const trimmed = text.trim();
  if (trimmed === '') return null;
  if (!/^\d+(?:\.\d+)?$/.test(trimmed)) return 'invalid';
  const value = Number(trimmed);
  if (!Number.isFinite(value) || value <= 0 || value > MAX_LB) return 'invalid';
  return value;
}

export function MachineSetup({
  machineNumber,
  setup,
  photoUrl,
  hasSets,
  disabled = false,
  onSaveSetup,
  onSwitchMachine,
  onPickPhoto,
  onRotatePhoto,
  onRemovePhoto,
}: Props) {
  const t = useTranslations('machines.setup');
  const errors = useTranslations('machines.errors');
  const draftText = useTranslations('machines.draft');
  const cameraRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [seat, setSeat] = useState(setup?.seat ?? '');
  const [adjustments, setAdjustments] = useState(setup?.adjustments ?? '');
  const [step, setStep] = useState(setup?.stepLb != null ? formatEntryNumber(setup.stepLb) : '');
  const [pins, setPins] = useState((setup?.stackPinsLb ?? []).join(', '));
  const [number, setNumber] = useState(machineNumber);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoMessage, setPhotoMessage] = useState<string | null>(null);
  const [photoError, setPhotoError] = useState(false);

  function photoErrorText(result: Exclude<PhotoActionResult, 'ok'>): string {
    if (result === 'decode') return t('photoReadError');
    if (result === 'storage') return t('photoStorageError');
    return draftText('insecureContext');
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    const normalizedNumber = normalizeMachineNumber(hasSets ? machineNumber : number);
    if (!hasSets && !machineNumberPattern(normalizedNumber)) {
      setFormError(t('invalid'));
      return;
    }
    // A changed machine number switches to that physical machine; it never
    // copies this machine's setup onto the other one. Saving again stores
    // the other machine's own values.
    if (!hasSets && normalizedNumber !== machineNumber) {
      setSaving(true);
      try {
        const result = await onSwitchMachine(normalizedNumber);
        if (result === 'invalid') setFormError(t('invalid'));
        else if (result !== 'ok') setFormError(errors('generic'));
        else setFormError(null);
      } finally {
        setSaving(false);
      }
      return;
    }
    const parsedStep = parseStep(step);
    const parsedPins = parseStackPins(pins);
    if (parsedStep === 'invalid' || !parsedPins.ok) {
      setFormError(!parsedPins.ok && parsedPins.duplicate ? t('duplicatePins') : t('invalid'));
      return;
    }
    setSaving(true);
    try {
      const result = await onSaveSetup({
        machineNumber: normalizedNumber,
        seat: seat.trim().slice(0, 35),
        adjustments: adjustments.trim().slice(0, 200),
        stepLb: parsedStep,
        stackPinsLb: parsedPins.pins,
      });
      if (result === 'ok') setFormError(null);
      else if (result === 'invalid') setFormError(t('invalid'));
      else if (result === 'conflict') setFormError(errors('generic'));
      else setFormError(errors('generic'));
    } finally {
      setSaving(false);
    }
  }

  async function handlePhotoPick(file: File | undefined) {
    if (!file) return;
    setPhotoBusy(true);
    setPhotoError(false);
    try {
      const result = await onPickPhoto(file);
      if (result === 'ok') {
        setPhotoMessage(t('photoSaved'));
        setPhotoError(false);
      } else {
        setPhotoMessage(photoErrorText(result));
        setPhotoError(true);
      }
    } finally {
      setPhotoBusy(false);
    }
  }

  async function handleRotate() {
    setPhotoBusy(true);
    try {
      const result = await onRotatePhoto();
      if (result === 'ok') {
        setPhotoMessage(t('photoRotated'));
        setPhotoError(false);
      } else {
        setPhotoMessage(photoErrorText(result));
        setPhotoError(true);
      }
    } finally {
      setPhotoBusy(false);
    }
  }

  async function handleRemove() {
    setPhotoBusy(true);
    try {
      const result = await onRemovePhoto();
      if (result === 'ok') {
        setPhotoMessage(t('photoRemoved'));
        setPhotoError(false);
      } else {
        setPhotoMessage(photoErrorText(result));
        setPhotoError(true);
      }
    } finally {
      setPhotoBusy(false);
    }
  }

  return (
    <div className={styles.setupBody}>
      <div className={styles.photoBlock}>
        <h3 className={styles.subheading}>{t('photoTitle')}</h3>
        {photoUrl && (
          // The main station card already carries the accessible photo; this
          // preview sits next to the rotate/remove controls.
          // eslint-disable-next-line @next/next/no-img-element -- device-local blob URL, not optimizable by next/image
          <img src={photoUrl} alt="" aria-hidden="true" className={styles.photo} />
        )}
        <div className={styles.buttonRow}>
          <button
            type="button"
            className={styles.secondaryButton}
            onClick={() => cameraRef.current?.click()}
            disabled={photoBusy || disabled}
          >
            {t('takePhoto')}
          </button>
          <button
            type="button"
            className={styles.secondaryButton}
            onClick={() => fileRef.current?.click()}
            disabled={photoBusy || disabled}
          >
            {photoUrl ? t('replacePhoto') : t('choosePhoto')}
          </button>
          {photoUrl && (
            <>
              <button
                type="button"
                className={styles.secondaryButton}
                onClick={() => void handleRotate()}
                disabled={photoBusy || disabled}
              >
                {t('rotatePhoto')}
              </button>
              <button
                type="button"
                className={styles.secondaryButton}
                onClick={() => void handleRemove()}
                disabled={photoBusy || disabled}
              >
                {t('removePhoto')}
              </button>
            </>
          )}
        </div>
        <input
          ref={cameraRef}
          type="file"
          accept="image/*"
          capture="environment"
          aria-label={t('takePhoto')}
          className={styles.visuallyHidden}
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            void handlePhotoPick(file);
          }}
        />
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          aria-label={t('choosePhoto')}
          className={styles.visuallyHidden}
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            void handlePhotoPick(file);
          }}
        />
        {photoMessage && (
          <p
            role={photoError ? 'alert' : 'status'}
            className={photoError ? styles.errorText : styles.hint}
          >
            {photoMessage}
          </p>
        )}
        <p className={styles.hint}>{t('photoDeviceOnly')}</p>
      </div>

      <form className={styles.setupForm} onSubmit={handleSubmit} noValidate>
        <label className={styles.field}>
          <span>{t('seat')}</span>
          <input
            name="seat"
            type="text"
            maxLength={35}
            value={seat}
            onChange={(e) => setSeat(e.target.value)}
            disabled={disabled}
          />
        </label>
        <label className={styles.field}>
          <span>{t('adjustments')}</span>
          <input
            name="adjustments"
            type="text"
            maxLength={200}
            placeholder={t('adjustmentsPlaceholder')}
            value={adjustments}
            onChange={(e) => setAdjustments(e.target.value)}
            disabled={disabled}
          />
        </label>
        <div className={styles.pair}>
          <label className={styles.field}>
            <span>{t('step')}</span>
            <input
              name="stepLb"
              type="number"
              inputMode="decimal"
              step="any"
              min="0"
              max={MAX_LB}
              value={step}
              onChange={(e) => setStep(e.target.value)}
              disabled={disabled}
            />
          </label>
          <label className={styles.field}>
            <span>{t('machineNumber')}</span>
            <input
              name="machineNumber"
              type="text"
              maxLength={6}
              placeholder={t('machineNumberPlaceholder')}
              value={hasSets ? machineNumber : number}
              onChange={(e) => setNumber(e.target.value)}
              disabled={disabled || hasSets}
              aria-describedby={hasSets ? 'machine-number-locked' : undefined}
            />
          </label>
        </div>
        {hasSets ? (
          <p id="machine-number-locked" className={styles.hint}>
            {t('locked')}
          </p>
        ) : (
          <p className={styles.hint}>{t('numberHint')}</p>
        )}
        <label className={styles.field}>
          <span>{t('pins')}</span>
          <input
            name="stackPinsLb"
            type="text"
            inputMode="decimal"
            placeholder={t('pinsPlaceholder')}
            value={pins}
            onChange={(e) => setPins(e.target.value)}
            disabled={disabled}
          />
        </label>
        {formError && (
          <p role="alert" className={styles.errorText}>
            {formError}
          </p>
        )}
        <button type="submit" className={styles.secondaryButton} disabled={saving || disabled}>
          {saving ? t('saving') : t('save')}
        </button>
        <p className={styles.hint}>{t('deviceOnly')}</p>
      </form>
    </div>
  );
}
