'use client';

import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { EquipmentArt } from '@/components/machines/equipment-art';
import { Footprints } from 'lucide-react';
import { localDateInputValue, resolveWalkTimestamp } from '@/lib/machines';
import { enqueueOperation, hasSecureCrypto, newOperationId } from '@/lib/machines-store';
import { buildCardioOperationBody, flushMachineOutbox } from '@/lib/machines-sync';
import { isSignedInAccount } from '@/lib/signed-in-account';
import { getMachineTabId } from '@/lib/machines-tab';
import { markMachineJustSaved } from '@/lib/machines-notice';
import {
  isMachineInclinePct,
  isMachineResistanceLevel,
  isMachineSpeedKmh,
  inclineInputToPct,
  resistanceInputToLevel,
  speedInputToKmh,
} from '@/lib/cardio-machine';
import { localDateTimeToInstant } from '@/lib/phase6-contracts.mjs';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

type CardioActivity = 'walk' | 'treadmill' | 'bike' | 'elliptical';

interface Props {
  userId: string;
  label: string;
  variant?: 'primary' | 'secondary' | 'quiet';
  ownerGeneration?: number;
  gyms?: readonly { id: string; name: string }[];
  defaultDistanceUnit?: 'mi' | 'km';
  onQueued?: () => void;
}

const ACTIVITIES: Array<{
  id: CardioActivity;
  hintKey: 'walkHint' | 'treadmillHint' | 'bikeHint' | 'ellipticalHint';
}> = [
  { id: 'walk', hintKey: 'walkHint' },
  { id: 'treadmill', hintKey: 'treadmillHint' },
  { id: 'bike', hintKey: 'bikeHint' },
  { id: 'elliptical', hintKey: 'ellipticalHint' },
];

function parseDecimal(text: string): number | null {
  const trimmed = text.trim();
  if (!/^\d+(?:[.,]\d{1,2})?$/.test(trimmed)) return null;
  const value = Number(trimmed.replace(',', '.'));
  return Number.isFinite(value) ? value : null;
}

function safeTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

// Optional cardio quick log. Reuses the existing Session/Set/cardio model via
// the v3 outbox operation; duration and local date are required and blank by
// default, distance/machine details/clock/gym are optional and only saved when
// actually entered. The dialog closes after the durable local commit and the
// network flush runs asynchronously.
export function AddCardioDialog({
  userId,
  label,
  variant = 'secondary',
  ownerGeneration = 1,
  gyms = [],
  defaultDistanceUnit = 'km',
  onQueued,
}: Props) {
  const router = useRouter();
  const t = useTranslations('machines.cardio');
  const draftT = useTranslations('machines.draft');
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<'choose' | 'form'>('choose');
  const [activity, setActivity] = useState<CardioActivity | null>(null);
  const [minutes, setMinutes] = useState('');
  const [distance, setDistance] = useState('');
  const [distanceUnit, setDistanceUnit] = useState<'mi' | 'km'>(defaultDistanceUnit);
  const [date, setDate] = useState(() => localDateInputValue(Date.now()));
  const [startTime, setStartTime] = useState('');
  const [gymId, setGymId] = useState('');
  const [showDetails, setShowDetails] = useState(false);
  const [speed, setSpeed] = useState('');
  const [incline, setIncline] = useState('');
  const [resistance, setResistance] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);

  const todayDate = localDateInputValue(Date.now());
  const timeZone = safeTimeZone();
  const parsedMinutes = parseDecimal(minutes);
  const durationSec = parsedMinutes != null ? Math.round(parsedMinutes * 60) : null;
  const minutesError =
    minutes.trim() === ''
      ? null
      : parsedMinutes == null || parsedMinutes < 1 / 60 || parsedMinutes > 1440
        ? t('minutesInvalid')
        : null;
  const parsedDistance = distance.trim() === '' ? null : parseDecimal(distance);
  const distanceError =
    distance.trim() === ''
      ? null
      : parsedDistance == null || parsedDistance < 0.001 || parsedDistance > 500
        ? t('distanceInvalid')
        : null;
  const dateError =
    date.trim() === '' || resolveWalkTimestamp(date, Date.now()).ok === false
      ? t('dateInvalid')
      : null;
  const distanceUnitError = distance.trim() !== '' && !['mi', 'km'].includes(distanceUnit);

  const detailsForActivity =
    activity === 'treadmill'
      ? { speed, incline }
      : activity === 'bike' || activity === 'elliptical'
        ? { resistance }
        : null;
  const speedKmh =
    activity === 'treadmill' && speed.trim() !== '' ? speedInputToKmh(speed, distanceUnit) : null;
  const inclinePct =
    activity === 'treadmill' && incline.trim() !== '' ? inclineInputToPct(incline) : null;
  const resistanceLevel =
    (activity === 'bike' || activity === 'elliptical') && resistance.trim() !== ''
      ? resistanceInputToLevel(resistance)
      : null;
  const speedError =
    activity === 'treadmill' &&
    speed.trim() !== '' &&
    (speedKmh === undefined || !isMachineSpeedKmh(speedKmh))
      ? t('speedInvalid', { max: distanceUnit === 'mi' ? 62 : 100 })
      : null;
  const inclineError =
    activity === 'treadmill' &&
    incline.trim() !== '' &&
    (inclinePct === undefined || !isMachineInclinePct(inclinePct))
      ? t('inclineInvalid')
      : null;
  const resistanceError =
    (activity === 'bike' || activity === 'elliptical') &&
    resistance.trim() !== '' &&
    (resistanceLevel === undefined || !isMachineResistanceLevel(resistanceLevel))
      ? t('resistanceInvalid')
      : null;

  let startInstant: string | null = null;
  let startTimeError: string | null = null;
  if (startTime.trim() !== '') {
    const converted = localDateTimeToInstant(date, startTime, timeZone);
    if (!converted.ok) {
      startTimeError =
        converted.reason === 'ambiguous' ? t('startTimeAmbiguous') : t('startTimeGap');
    } else {
      const startMs = Date.parse(converted.instant);
      if (durationSec != null && durationSec > 0 && startMs + durationSec * 1000 > Date.now()) {
        startTimeError = t('startTimeFuture');
      } else {
        startInstant = converted.instant;
      }
    }
  }

  const detailsReady =
    !speedError &&
    !inclineError &&
    !resistanceError &&
    (activity !== 'treadmill' ||
      ((speed === '' || typeof speedKmh === 'number') &&
        (incline === '' || typeof inclinePct === 'number'))) &&
    ((activity !== 'bike' && activity !== 'elliptical') ||
      resistance === '' ||
      typeof resistanceLevel === 'number');
  const canSave =
    activity != null &&
    durationSec != null &&
    durationSec >= 1 &&
    durationSec <= 86400 &&
    !minutesError &&
    !distanceError &&
    !dateError &&
    !distanceUnitError &&
    !startTimeError &&
    detailsReady &&
    (distance.trim() === '' ? parsedDistance == null : parsedDistance != null);

  function resetDraft() {
    setStep('choose');
    setActivity(null);
    setMinutes('');
    setDistance('');
    setDistanceUnit(defaultDistanceUnit);
    setDate(localDateInputValue(Date.now()));
    setStartTime('');
    setGymId('');
    setShowDetails(false);
    setSpeed('');
    setIncline('');
    setResistance('');
    setError(null);
  }

  function openDialog() {
    setError(null);
    setOpen(true);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (saving.current || !canSave || !activity || durationSec == null) return;
    setError(null);
    if (!isSignedInAccount(userId)) {
      setError(draftT('accountChanged'));
      return;
    }
    if (!hasSecureCrypto()) {
      setError(draftT('insecureContext'));
      return;
    }
    saving.current = true;
    setBusy(true);
    try {
      const opId = newOperationId();
      const { body } = buildCardioOperationBody({
        id: opId,
        activity,
        durationSec,
        ...(parsedDistance != null && distance.trim() !== ''
          ? { distance: { value: parsedDistance, unit: distanceUnit } }
          : {}),
        localDate: date,
        timeZone,
        ...(startInstant ? { startInstant } : {}),
        ...(activity !== 'walk' && gymId ? { gymId } : {}),
        ...(detailsForActivity
          ? {
              details: {
                ...(activity === 'treadmill' && typeof speedKmh === 'number' ? { speedKmh } : {}),
                ...(activity === 'treadmill' && typeof inclinePct === 'number'
                  ? { inclinePct }
                  : {}),
                ...((activity === 'bike' || activity === 'elliptical') &&
                typeof resistanceLevel === 'number'
                  ? { resistanceLevel }
                  : {}),
              },
            }
          : {}),
        generation: ownerGeneration,
      });
      await enqueueOperation(userId, opId, 'cardio', body, Date.now());
      onQueued?.();
      setOpen(false);
      resetDraft();
      void flushMachineOutbox({ userId, tabId: getMachineTabId() })
        .then((result) => {
          if (result.savedOps.some((saved) => saved.op.kind === 'cardio')) {
            markMachineJustSaved('cardio');
          }
          if (result.saved > 0 || result.reviewRequired > 0 || result.resolved > 0) {
            router.refresh();
          }
        })
        .catch(() => {
          // The queued row remains; Today shows real pending/review state.
        });
    } catch {
      setError(t('saveError'));
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  const buttonClass =
    variant === 'primary'
      ? 'inline-flex min-h-14 w-full items-center justify-center gap-2 rounded-xl bg-primary px-5 text-center font-display text-lg font-bold tracking-tight text-primary-foreground hover:bg-primary/90 disabled:opacity-60'
      : variant === 'quiet'
        ? 'inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-3 text-sm font-semibold text-foreground underline decoration-border decoration-2 underline-offset-4 hover:text-foreground'
        : 'inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-border px-4 text-sm font-semibold text-foreground hover:bg-secondary';

  return (
    <>
      <button type="button" className={buttonClass} onClick={openDialog}>
        {variant === 'primary' && <Footprints className="size-5" aria-hidden="true" />}
        <span>{label}</span>
      </button>
      <Dialog open={open} onOpenChange={(next) => !busy && setOpen(next)}>
        <DialogContent
          closeLabel={t('close')}
          className="max-h-[92vh] overflow-y-auto rounded-2xl p-4 sm:max-w-md sm:p-6"
        >
          <DialogHeader>
            <DialogTitle className="pr-10 font-display text-2xl font-bold tracking-tight">
              {step === 'choose' ? t('title') : t(activity ?? 'title')}
            </DialogTitle>
            <DialogDescription>{step === 'choose' ? t('intro') : t('formIntro')}</DialogDescription>
          </DialogHeader>

          {step === 'choose' ? (
            <div className="grid gap-2">
              {ACTIVITIES.map((item) => {
                return (
                  <button
                    key={item.id}
                    type="button"
                    className="flex min-h-14 items-center gap-3 rounded-xl border border-border bg-card px-4 py-3 text-left hover:bg-secondary"
                    onClick={() => {
                      if (activity !== item.id) {
                        setSpeed('');
                        setIncline('');
                        setResistance('');
                        setGymId('');
                        setShowDetails(false);
                      }
                      setActivity(item.id);
                      setStep('form');
                    }}
                  >
                    <EquipmentArt
                      id={`cardio-${item.id}`}
                      className="size-16 shrink-0 rounded-lg bg-[#f6f3ee] object-contain"
                    />
                    <span className="grid gap-0.5">
                      <span className="font-semibold">{t(item.id)}</span>
                      <span className="text-xs text-muted-foreground">{t(item.hintKey)}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          ) : (
            <form className="grid gap-4" onSubmit={(e) => void submit(e)} noValidate>
              <button
                type="button"
                className="justify-self-start text-sm font-semibold text-muted-foreground underline underline-offset-4"
                onClick={() => {
                  setStep('choose');
                  setError(null);
                }}
                disabled={busy}
              >
                {t('changeActivity')}
              </button>
              <label className="grid gap-1.5 text-sm">
                <span className="font-mono text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                  {t('minutes')}
                </span>
                <input
                  name="minutes"
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  className="h-12 w-full rounded-xl border border-border bg-background px-3 text-base"
                  value={minutes}
                  onChange={(e) => setMinutes(e.target.value)}
                  placeholder={t('minutesPlaceholder')}
                  required
                  aria-invalid={minutesError != null}
                  aria-describedby={minutesError ? 'cardio-minutes-error' : undefined}
                  disabled={busy}
                />
                {minutesError && (
                  <span
                    id="cardio-minutes-error"
                    role="alert"
                    className="text-sm font-medium text-[hsl(var(--accent-text))]"
                  >
                    {minutesError}
                  </span>
                )}
              </label>

              <div className="grid grid-cols-[minmax(0,1fr)_6rem] gap-3">
                <label className="grid gap-1.5 text-sm">
                  <span className="font-mono text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                    {t('distance')}
                  </span>
                  <input
                    name="distance"
                    type="text"
                    inputMode="decimal"
                    autoComplete="off"
                    className="h-12 w-full rounded-xl border border-border bg-background px-3 text-base"
                    value={distance}
                    onChange={(e) => setDistance(e.target.value)}
                    placeholder={t('distancePlaceholder')}
                    aria-invalid={distanceError != null}
                    aria-describedby={distanceError ? 'cardio-distance-error' : undefined}
                    disabled={busy}
                  />
                </label>
                <label className="grid gap-1.5 text-sm">
                  <span className="font-mono text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                    {t('unit')}
                  </span>
                  <select
                    name="distanceUnit"
                    className="h-12 w-full rounded-xl border border-border bg-background px-3 text-base"
                    value={distanceUnit}
                    onChange={(e) => setDistanceUnit(e.target.value as 'mi' | 'km')}
                    disabled={busy}
                  >
                    <option value="mi">{t('mi')}</option>
                    <option value="km">{t('km')}</option>
                  </select>
                </label>
              </div>
              {distanceError && (
                <p
                  id="cardio-distance-error"
                  role="alert"
                  className="text-sm font-medium text-[hsl(var(--accent-text))]"
                >
                  {distanceError}
                </p>
              )}

              <label className="grid gap-1.5 text-sm">
                <span className="font-mono text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                  {t('date')}
                </span>
                <input
                  name="date"
                  type="date"
                  className="h-12 w-full rounded-xl border border-border bg-background px-3 text-base"
                  value={date}
                  max={todayDate}
                  onChange={(e) => setDate(e.target.value)}
                  required
                  aria-invalid={dateError != null}
                  disabled={busy}
                />
                {dateError && (
                  <span role="alert" className="text-sm font-medium text-[hsl(var(--accent-text))]">
                    {dateError}
                  </span>
                )}
              </label>

              <details
                open={showDetails}
                onToggle={(e) => setShowDetails((e.target as HTMLDetailsElement).open)}
                className="rounded-xl border border-border bg-background p-3"
              >
                <summary className="min-h-11 cursor-pointer text-sm font-semibold">
                  {t('moreDetails')}
                </summary>
                <div className="mt-3 grid gap-3">
                  <label className="grid gap-1.5 text-sm">
                    <span className="font-medium">{t('startTime')}</span>
                    <input
                      name="startTime"
                      type="time"
                      className="h-12 w-full rounded-xl border border-border bg-background px-3 text-base"
                      value={startTime}
                      onChange={(e) => setStartTime(e.target.value)}
                      aria-invalid={startTimeError != null}
                      disabled={busy}
                    />
                    <span className="text-xs text-muted-foreground">{t('startTimeHint')}</span>
                    {startTimeError && (
                      <span
                        role="alert"
                        className="text-sm font-medium text-[hsl(var(--accent-text))]"
                      >
                        {startTimeError}
                      </span>
                    )}
                  </label>
                  {activity !== 'walk' && gyms.length > 0 && (
                    <label className="grid gap-1.5 text-sm">
                      <span className="font-medium">{t('gym')}</span>
                      <select
                        name="gymId"
                        className="h-12 w-full rounded-xl border border-border bg-background px-3 text-base"
                        value={gymId}
                        onChange={(e) => setGymId(e.target.value)}
                        disabled={busy}
                      >
                        <option value="">{t('noGym')}</option>
                        {gyms.map((gym) => (
                          <option key={gym.id} value={gym.id}>
                            {gym.name}
                          </option>
                        ))}
                      </select>
                      <span className="text-xs text-muted-foreground">{t('gymHint')}</span>
                    </label>
                  )}
                  {activity === 'treadmill' && (
                    <>
                      <div className="grid grid-cols-2 gap-3">
                        <label className="grid gap-1.5 text-sm">
                          <span className="font-medium">
                            {t('speed')} ({distanceUnit === 'mi' ? 'mph' : 'km/h'})
                          </span>
                          <input
                            name="speed"
                            type="text"
                            inputMode="decimal"
                            className="h-12 w-full rounded-xl border border-border bg-background px-3 text-base"
                            value={speed}
                            onChange={(e) => setSpeed(e.target.value)}
                            placeholder={t('notMeasured')}
                            aria-invalid={speedError != null}
                          />
                        </label>
                        <label className="grid gap-1.5 text-sm">
                          <span className="font-medium">{t('incline')}</span>
                          <input
                            name="incline"
                            type="text"
                            inputMode="decimal"
                            className="h-12 w-full rounded-xl border border-border bg-background px-3 text-base"
                            value={incline}
                            onChange={(e) => setIncline(e.target.value)}
                            placeholder={t('notMeasured')}
                            aria-invalid={inclineError != null}
                          />
                        </label>
                      </div>
                      {(speedError || inclineError) && (
                        <p
                          role="alert"
                          className="text-sm font-medium text-[hsl(var(--accent-text))]"
                        >
                          {speedError ?? inclineError}
                        </p>
                      )}
                    </>
                  )}
                  {(activity === 'bike' || activity === 'elliptical') && (
                    <label className="grid gap-1.5 text-sm">
                      <span className="font-medium">{t('resistance')}</span>
                      <input
                        name="resistance"
                        type="text"
                        inputMode="numeric"
                        className="h-12 w-full rounded-xl border border-border bg-background px-3 text-base"
                        value={resistance}
                        onChange={(e) => setResistance(e.target.value)}
                        placeholder={t('notMeasured')}
                        aria-invalid={resistanceError != null}
                      />
                      {resistanceError && (
                        <span
                          role="alert"
                          className="text-sm font-medium text-[hsl(var(--accent-text))]"
                        >
                          {resistanceError}
                        </span>
                      )}
                    </label>
                  )}
                </div>
              </details>

              {error && (
                <p role="alert" className="text-sm font-semibold text-[hsl(var(--accent-text))]">
                  {error}
                </p>
              )}
              <button
                type="submit"
                disabled={!canSave || busy}
                className="inline-flex min-h-14 w-full items-center justify-center rounded-xl bg-primary px-5 text-center font-display text-lg font-bold tracking-tight text-primary-foreground hover:bg-primary/90 disabled:opacity-45"
              >
                {busy ? t('saving') : t('save')}
              </button>
              <button
                type="button"
                className="justify-self-start text-sm font-semibold text-muted-foreground underline underline-offset-4"
                onClick={() => {
                  resetDraft();
                  setOpen(false);
                }}
                disabled={busy}
              >
                {t('discard')}
              </button>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
