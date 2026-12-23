'use client';

import { EquipmentArt } from '@/components/machines/equipment-art';
import { useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Check } from 'lucide-react';
import {
  MAX_LB,
  machineNumberPattern,
  normalizeMachineNumber,
  variantName,
  type MachineSetupRecord,
  type StationId,
  type Variant,
} from '@/lib/machines';
import {
  displayWeightUnitLabel,
  formatDisplayWeight,
  parseDisplayWeightToLb,
} from '@/lib/machines-units';
import type { MachineWeightUnit } from '@/lib/machines-preferences';
import { equipmentChoices, type EquipmentChoice } from '@/lib/phase6-contracts.mjs';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

export interface SetupFormValues {
  machineNumber: string;
  alias: string;
  seat: string;
  adjustments: string;
  stepLb: number | null;
  stackPinsLb: number[];
}

export type PhotoActionResult = 'ok' | 'decode' | 'storage' | 'insecure';

type ProgressionMode = 'pins' | 'step' | 'none';
type ParsedPins = { ok: true; pins: number[] } | { ok: false; duplicate: boolean };

function parseStackPins(text: string, unit: MachineWeightUnit): ParsedPins {
  const trimmed = text.trim();
  if (trimmed === '') return { ok: true, pins: [] };
  const parts = trimmed.split(/[,\s]+/).filter(Boolean);
  if (parts.length > 100) return { ok: false, duplicate: false };
  const pins: number[] = [];
  for (const part of parts) {
    const lb = parseDisplayWeightToLb(part, unit);
    if (lb == null) return { ok: false, duplicate: false };
    pins.push(lb);
  }
  if (new Set(pins).size !== pins.length) return { ok: false, duplicate: true };
  return { ok: true, pins: pins.sort((a, b) => a - b) };
}

function parseStep(text: string, unit: MachineWeightUnit): number | null | 'invalid' {
  const trimmed = text.trim();
  if (trimmed === '') return null;
  const lb = parseDisplayWeightToLb(trimmed, unit);
  return lb ?? 'invalid';
}

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  station: StationId;
  variant: Variant;
  machineNumber: string;
  setup: MachineSetupRecord | null;
  photoUrl: string | null;
  hasSets: boolean;
  weightUnit?: MachineWeightUnit;
  disabled?: boolean;
  setupForNumber?: (machineNumber: string) => MachineSetupRecord | null;
  // Phase 6 exact-equipment quick chooser: active setups for the current gym,
  // station and variant only. Selecting one switches to that exact physical
  // unit (same machine number → same GymEquipment ID in this gym).
  setupList?: readonly MachineSetupRecord[];
  unidentified?: boolean;
  onSelectEquipment?: (
    setup: MachineSetupRecord,
  ) => Promise<'ok' | 'invalid' | 'conflict' | 'error'> | void;
  onUseUnknown?: () => void;
  onSelectVariant: (variant: Variant) => Promise<void> | void;
  onSaveSetup: (values: SetupFormValues) => Promise<'ok' | 'invalid' | 'conflict' | 'error'>;
  onPickPhoto: (file: File) => Promise<PhotoActionResult>;
  onRotatePhoto: () => Promise<PhotoActionResult>;
  onRemovePhoto: () => Promise<PhotoActionResult>;
}

function MachineDetailsForm({
  onOpenChange,
  station,
  variant,
  machineNumber,
  setup,
  photoUrl,
  hasSets,
  weightUnit = 'LB',
  disabled = false,
  setupForNumber,
  setupList = [],
  unidentified = false,
  onSelectEquipment,
  onUseUnknown,
  onSelectVariant,
  onSaveSetup,
  onPickPhoto,
  onRotatePhoto,
  onRemovePhoto,
}: Omit<Props, 'open'>) {
  const t = useTranslations('machines.details');
  const artT = useTranslations('machines.art');
  const unitLabel = displayWeightUnitLabel(weightUnit);
  const cameraRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [seat, setSeat] = useState(setup?.seat ?? '');
  const [adjustments, setAdjustments] = useState(setup?.adjustments ?? '');
  const [pins, setPins] = useState(
    (setup?.stackPinsLb ?? []).map((lb) => formatDisplayWeight(lb, weightUnit)).join(', '),
  );
  const [step, setStep] = useState(
    setup?.stepLb != null ? formatDisplayWeight(setup.stepLb, weightUnit) : '',
  );
  const [mode, setMode] = useState<ProgressionMode>(
    (setup?.stackPinsLb.length ?? 0) > 0 ? 'pins' : setup?.stepLb != null ? 'step' : 'none',
  );
  const [number, setNumber] = useState(machineNumber);
  const [alias, setAlias] = useState(setup?.alias ?? '');
  const [saving, setSaving] = useState(false);
  const [switching, setSwitching] = useState(false);
  const [choosing, setChoosing] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const setupTouched = useRef(false);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoMessage, setPhotoMessage] = useState<string | null>(null);
  const [photoError, setPhotoError] = useState(false);
  const initial = {
    seat: setup?.seat ?? '',
    adjustments: setup?.adjustments ?? '',
    pins: (setup?.stackPinsLb ?? []).map((lb) => formatDisplayWeight(lb, weightUnit)).join(', '),
    step: setup?.stepLb != null ? formatDisplayWeight(setup.stepLb, weightUnit) : '',
    mode: ((setup?.stackPinsLb.length ?? 0) > 0
      ? 'pins'
      : setup?.stepLb != null
        ? 'step'
        : 'none') as ProgressionMode,
    number: machineNumber,
    alias: setup?.alias ?? '',
  };
  const applySetupFields = (target: MachineSetupRecord | null) => {
    setSeat(target?.seat ?? '');
    setAdjustments(target?.adjustments ?? '');
    setPins(
      (target?.stackPinsLb ?? []).map((lb) => formatDisplayWeight(lb, weightUnit)).join(', '),
    );
    setStep(target?.stepLb != null ? formatDisplayWeight(target.stepLb, weightUnit) : '');
    setAlias(target?.alias ?? '');
    setMode(
      (target?.stackPinsLb.length ?? 0) > 0 ? 'pins' : target?.stepLb != null ? 'step' : 'none',
    );
  };
  const dirty =
    seat !== initial.seat ||
    adjustments !== initial.adjustments ||
    pins !== initial.pins ||
    step !== initial.step ||
    mode !== initial.mode ||
    (!hasSets && number !== initial.number) ||
    alias !== initial.alias;

  function photoErrorText(result: Exclude<PhotoActionResult, 'ok'>): string {
    if (result === 'decode') return t('photoReadError');
    if (result === 'storage') return t('photoStorageError');
    return t('validationMachine');
  }

  const choices = equipmentChoices(setupList, { station, variant });
  const currentEquipmentId = unidentified ? null : (setup?.equipmentId ?? null);

  function choiceDetail(choice: EquipmentChoice): string {
    return choice.detailParts
      .map((part) => {
        if (part.kind === 'number') return `#${part.value}`;
        if (part.kind === 'seat') return t('choiceSeat', { value: part.value });
        if (part.kind === 'adjustments') return part.value;
        return `ID ${part.value}`;
      })
      .join(' · ');
  }

  async function chooseEquipment(choice: EquipmentChoice) {
    if (
      hasSets ||
      disabled ||
      switching ||
      choosing !== null ||
      choice.id === currentEquipmentId ||
      !onSelectEquipment
    ) {
      return;
    }
    const target = setupList.find((item) => item.equipmentId === choice.id);
    if (!target) return;
    setChoosing(choice.id);
    setFormError(null);
    try {
      const result = await onSelectEquipment(target);
      if (result === 'conflict') setFormError(t('machineLocked'));
      else if (result && result !== 'ok') setFormError(t('invalid'));
    } finally {
      setChoosing(null);
    }
  }

  async function pickVariant(next: Variant) {
    if (next === variant || hasSets || switching || disabled) return;
    setSwitching(true);
    setFormError(null);
    try {
      await onSelectVariant(next);
    } finally {
      setSwitching(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    const normalizedNumber = normalizeMachineNumber(hasSets ? machineNumber : number);
    if (!hasSets && !machineNumberPattern(normalizedNumber)) {
      setFormError(t('validationMachine'));
      return;
    }
    let pinsToSave: number[] = [];
    let stepToSave: number | null = null;
    if (mode === 'pins') {
      const parsed = parseStackPins(pins, weightUnit);
      if (!parsed.ok) {
        setFormError(parsed.duplicate ? t('duplicatePins') : t('validationPins'));
        return;
      }
      if (parsed.pins.length === 0) {
        setFormError(t('validationPins'));
        return;
      }
      pinsToSave = parsed.pins;
    } else if (mode === 'step') {
      const parsed = parseStep(step, weightUnit);
      if (parsed === 'invalid' || parsed == null) {
        setFormError(t('validationStep'));
        return;
      }
      stepToSave = parsed;
    }
    setSaving(true);
    try {
      const result = await onSaveSetup({
        machineNumber: normalizedNumber,
        alias: alias.trim().slice(0, 60),
        seat: seat.trim().slice(0, 35),
        adjustments: adjustments.trim().slice(0, 200),
        stepLb: stepToSave,
        stackPinsLb: pinsToSave,
      });
      if (result === 'ok') onOpenChange(false);
      else if (result === 'invalid') setFormError(t('invalid'));
      else setFormError(t('invalid'));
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
      setPhotoMessage(result === 'ok' ? t('photoRotated') : photoErrorText(result));
      setPhotoError(result !== 'ok');
    } finally {
      setPhotoBusy(false);
    }
  }

  async function handleRemove() {
    setPhotoBusy(true);
    try {
      const result = await onRemovePhoto();
      setPhotoMessage(result === 'ok' ? t('photoRemoved') : photoErrorText(result));
      setPhotoError(result !== 'ok');
    } finally {
      setPhotoBusy(false);
    }
  }

  const radioRow =
    'flex min-h-12 items-start gap-3 rounded-xl border border-border bg-background p-3 has-[:checked]:border-foreground';

  return (
    <form className="grid gap-5" onSubmit={handleSubmit} noValidate>
      <section className="grid gap-2" aria-labelledby="details-identity-heading">
        <h3 id="details-identity-heading" className="font-display text-base font-bold">
          {t('identityTitle')}
        </h3>
        <p className="text-sm text-muted-foreground">{t('identityHelp')}</p>
        {choices.length > 0 && (
          <fieldset className="grid gap-2" disabled={hasSets || disabled || switching}>
            <legend className="mb-1 font-mono text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              {t('chooserLabel')}
            </legend>
            <div className="grid gap-2">
              {choices.map((choice) => {
                const active = choice.id === currentEquipmentId;
                const detail = choiceDetail(choice);
                return (
                  <button
                    key={choice.id}
                    type="button"
                    aria-pressed={active}
                    disabled={hasSets || disabled || switching || choosing !== null}
                    onClick={() => void chooseEquipment(choice)}
                    className={[
                      'flex min-h-12 w-full items-center justify-between gap-3 rounded-xl border px-3 py-2 text-left',
                      active
                        ? 'border-foreground bg-secondary'
                        : 'border-border bg-background hover:bg-secondary/60',
                    ].join(' ')}
                  >
                    <EquipmentArt
                      id={`${station}-${variant}`}
                      fallback={`/repnotch/machines/${station}-${variant}.svg`}
                      className="rn-art-tile size-14 shrink-0 object-contain"
                    />
                    <span className="grid min-w-0 flex-1 gap-0.5">
                      <span className="break-words font-semibold leading-tight">
                        {choice.label}
                      </span>
                      <span className="break-words text-sm font-medium text-muted-foreground [overflow-wrap:anywhere]">
                        {detail || t('choiceNoDetails')}
                      </span>
                    </span>
                    {active && (
                      <span className="flex shrink-0 items-center gap-1 text-xs font-semibold">
                        <Check className="size-4" aria-hidden="true" />
                        {t('choiceCurrent')}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
            <p className="text-xs text-muted-foreground">
              {hasSets ? t('machineLocked') : t('chooserHint')}
            </p>
          </fieldset>
        )}
        {!hasSets && onUseUnknown && (
          <button
            type="button"
            onClick={onUseUnknown}
            disabled={disabled || switching}
            className="min-h-11 justify-self-start whitespace-normal text-left text-sm font-semibold text-muted-foreground underline decoration-border decoration-2 underline-offset-4 hover:text-foreground disabled:opacity-50"
          >
            {t('useWithoutIdentifying')}
          </button>
        )}
        <fieldset className="grid gap-2" disabled={hasSets || disabled || switching}>
          <legend className="mb-1 font-mono text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
            {t('variantLabel')}
          </legend>
          <div className="grid grid-cols-2 gap-2">
            {(['standard', 'alternative'] as const).map((option) => {
              const active = variant === option;
              return (
                <button
                  key={option}
                  type="button"
                  aria-pressed={active}
                  onClick={() => void pickVariant(option)}
                  className={[
                    'flex min-h-14 flex-col items-start justify-center rounded-xl border px-3 py-2 text-left text-sm',
                    active
                      ? 'border-foreground bg-secondary font-semibold'
                      : 'border-border bg-background hover:bg-secondary/60',
                  ].join(' ')}
                >
                  <span className="text-[11px] uppercase tracking-wide text-muted-foreground">
                    {t(option)}
                  </span>
                  <span className="leading-tight">{variantName(station, option)}</span>
                </button>
              );
            })}
          </div>
        </fieldset>
        <label className="grid gap-1.5 text-sm">
          <span className="font-mono text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
            {t('machineLabel')}
          </span>
          <input
            name="machineNumber"
            className="min-h-12 w-full rounded-xl border border-border bg-background px-3 text-base"
            type="text"
            maxLength={6}
            placeholder={t('machinePlaceholder')}
            value={hasSets ? machineNumber : number}
            onChange={(e) => {
              const next = e.target.value;
              setNumber(next);
              // Typing a different physical unit loads that unit's own saved
              // setup, unless the user has already edited setup fields here.
              if (!setupTouched.current && setupForNumber) {
                applySetupFields(setupForNumber(next));
              }
            }}
            disabled={disabled || hasSets || switching}
          />
        </label>
        <p className="text-xs text-muted-foreground">
          {hasSets ? t('machineLocked') : t('machineHelp')}
        </p>
        <label className="grid gap-1.5 text-sm">
          <span className="font-mono text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
            {t('aliasLabel')}
          </span>
          <input
            name="alias"
            className="min-h-12 w-full rounded-xl border border-border bg-background px-3 text-base"
            type="text"
            maxLength={60}
            placeholder={t('aliasPlaceholder')}
            value={alias}
            onChange={(e) => setAlias(e.target.value)}
            disabled={disabled}
          />
        </label>
      </section>

      <section className="grid gap-2" aria-labelledby="details-setup-heading">
        <h3 id="details-setup-heading" className="font-display text-base font-bold">
          {t('setupTitle')}
        </h3>
        <div className="grid grid-cols-2 gap-2.5">
          <label className="grid gap-1.5 text-sm">
            <span className="font-mono text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              {t('seatLabel')}
            </span>
            <input
              name="seat"
              className="min-h-12 w-full rounded-xl border border-border bg-background px-3 text-base"
              type="text"
              maxLength={35}
              placeholder={t('seatPlaceholder')}
              value={seat}
              onChange={(e) => {
                setupTouched.current = true;
                setSeat(e.target.value);
              }}
              disabled={disabled}
            />
          </label>
          <label className="grid gap-1.5 text-sm">
            <span className="font-mono text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              {t('adjustmentsLabel')}
            </span>
            <input
              name="adjustments"
              className="min-h-12 w-full rounded-xl border border-border bg-background px-3 text-base"
              type="text"
              maxLength={200}
              placeholder={t('adjustmentsPlaceholder')}
              value={adjustments}
              onChange={(e) => {
                setupTouched.current = true;
                setAdjustments(e.target.value);
              }}
              disabled={disabled}
            />
          </label>
        </div>
      </section>

      <section className="grid gap-2" aria-labelledby="details-progression-heading">
        <h3 id="details-progression-heading" className="font-display text-base font-bold">
          {t('progressionTitle')}
        </h3>
        <div className="grid gap-2" role="radiogroup" aria-labelledby="details-progression-heading">
          {(
            [
              { id: 'pins', label: t('modePins'), help: t('modePinsHelp') },
              { id: 'step', label: t('modeStep'), help: t('modeStepHelp') },
              { id: 'none', label: t('modeNone'), help: t('modeNoneHelp') },
            ] as const
          ).map((option) => (
            <label key={option.id} className={radioRow}>
              <input
                type="radio"
                name="progressionMode"
                value={option.id}
                checked={mode === option.id}
                onChange={() => {
                  setupTouched.current = true;
                  setMode(option.id);
                  setFormError(null);
                }}
                className="mt-1 size-5 shrink-0 accent-black dark:accent-white"
                disabled={disabled}
              />
              <span className="grid gap-0.5">
                <span className="font-semibold leading-tight">{option.label}</span>
                <span className="text-xs leading-snug text-muted-foreground">{option.help}</span>
              </span>
            </label>
          ))}
        </div>
        {mode === 'pins' && (
          <div className="flex items-center gap-3 rounded-xl border border-border bg-background p-3">
            <EquipmentArt
              id="detail-pin-stack"
              className="rn-art-tile size-20 shrink-0 object-contain"
            />
            <p className="min-w-0 text-xs leading-relaxed text-muted-foreground">{artT('note')}</p>
          </div>
        )}
        {mode === 'pins' && (
          <label className="grid gap-1.5 text-sm">
            <span className="font-mono text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              {t('pinsLabel', { unit: unitLabel })}
            </span>
            <input
              name="stackPinsLb"
              className="min-h-12 w-full rounded-xl border border-border bg-background px-3 text-base"
              type="text"
              inputMode="decimal"
              placeholder={t('pinsPlaceholder')}
              value={pins}
              onChange={(e) => {
                setupTouched.current = true;
                setPins(e.target.value);
              }}
              disabled={disabled}
              aria-invalid={formError != null ? true : undefined}
            />
          </label>
        )}
        {mode === 'step' && (
          <label className="grid gap-1.5 text-sm">
            <span className="font-mono text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              {t('stepLabel', { unit: unitLabel })}
            </span>
            <input
              name="stepLb"
              className="min-h-12 w-full rounded-xl border border-border bg-background px-3 text-base"
              type="number"
              inputMode="decimal"
              step="any"
              min="0"
              max={MAX_LB}
              value={step}
              onChange={(e) => {
                setupTouched.current = true;
                setStep(e.target.value);
              }}
              disabled={disabled}
            />
          </label>
        )}
        <p className="text-xs leading-relaxed text-muted-foreground">{t('authority')}</p>
      </section>

      <details className="rounded-xl border border-border bg-background p-3">
        <summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold">
          {t('photoTitle')}
        </summary>
        <div className="mt-2 grid gap-2">
          {photoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element -- device-local blob URL
            <img
              src={photoUrl}
              alt={t('photoAlt', { name: variantName(station, variant) })}
              className="max-h-40 w-full rounded-lg object-cover"
            />
          ) : null}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="inline-flex min-h-11 items-center rounded-lg border border-border px-3 text-sm font-semibold hover:bg-secondary disabled:opacity-50"
              onClick={() => cameraRef.current?.click()}
              disabled={photoBusy || disabled}
            >
              {t('takePhoto')}
            </button>
            <button
              type="button"
              className="inline-flex min-h-11 items-center rounded-lg border border-border px-3 text-sm font-semibold hover:bg-secondary disabled:opacity-50"
              onClick={() => fileRef.current?.click()}
              disabled={photoBusy || disabled}
            >
              {photoUrl ? t('replacePhoto') : t('choosePhoto')}
            </button>
            {photoUrl && (
              <>
                <button
                  type="button"
                  className="inline-flex min-h-11 items-center rounded-lg border border-border px-3 text-sm font-semibold hover:bg-secondary disabled:opacity-50"
                  onClick={() => void handleRotate()}
                  disabled={photoBusy || disabled}
                >
                  {t('rotatePhoto')}
                </button>
                <button
                  type="button"
                  className="inline-flex min-h-11 items-center rounded-lg border border-border px-3 text-sm font-semibold hover:bg-secondary disabled:opacity-50"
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
            className="sr-only"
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
            className="sr-only"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              void handlePhotoPick(file);
            }}
          />
          {photoMessage && (
            <p
              role={photoError ? 'alert' : 'status'}
              className={
                photoError
                  ? 'text-sm font-semibold text-[hsl(var(--accent-text))]'
                  : 'text-sm text-muted-foreground'
              }
            >
              {photoMessage}
            </p>
          )}
          <p className="text-xs text-muted-foreground">{t('photoHelp')}</p>
        </div>
      </details>

      {formError && (
        <p role="alert" className="text-sm font-semibold text-[hsl(var(--accent-text))]">
          {formError}
        </p>
      )}
      <p
        role="status"
        className={
          dirty ? 'text-sm font-semibold text-foreground' : 'text-sm text-muted-foreground'
        }
      >
        {dirty ? t('unsaved') : t('noChanges')}
      </p>

      <div className="grid grid-cols-2 gap-2.5">
        <button
          type="button"
          className="inline-flex min-h-12 items-center justify-center rounded-xl border border-border px-4 text-sm font-semibold hover:bg-secondary"
          onClick={() => onOpenChange(false)}
          disabled={saving}
        >
          {t('cancel')}
        </button>
        <button
          type="submit"
          className="inline-flex min-h-12 items-center justify-center rounded-xl bg-primary px-4 text-sm font-bold text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
          disabled={saving || disabled || switching}
        >
          {saving ? t('saving') : t('save')}
        </button>
      </div>
    </form>
  );
}

export function MachineDetailsSheet({ open, ...props }: Props) {
  const t = useTranslations('machines.details');
  const s = useTranslations('machines.session');
  const artT = useTranslations('machines.art');
  return (
    <Dialog open={open} onOpenChange={props.onOpenChange}>
      <DialogContent
        closeLabel={s('close')}
        className="max-h-[92dvh] w-[calc(100%-1rem)] max-w-lg overflow-y-auto rounded-[20px] p-4 sm:p-6"
      >
        <DialogHeader>
          <DialogTitle className="font-display text-2xl font-bold tracking-tight">
            {t('title')}
          </DialogTitle>
          <DialogDescription>{t('intro')}</DialogDescription>
        </DialogHeader>
        <div className="grid gap-1.5">
          <EquipmentArt
            id={`${props.station}-${props.variant}`}
            fallback={`/repnotch/machines/${props.station}-${props.variant}.svg`}
            className="h-24 w-full rounded-xl border border-border bg-[#f6f3ee] object-contain sm:h-40"
          />
          <p className="text-xs text-muted-foreground">{artT('note')}</p>
        </div>
        <MachineDetailsForm
          key={`${props.station}:${props.variant}:${props.machineNumber}`}
          {...props}
        />
      </DialogContent>
    </Dialog>
  );
}
