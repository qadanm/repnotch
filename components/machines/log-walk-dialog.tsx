'use client';

import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { Footprints } from 'lucide-react';
import {
  MAX_WALK_MILES,
  MAX_WALK_MINUTES,
  MIN_WALK_MILES,
  localDateInputValue,
  resolveWalkTimestamp,
} from '@/lib/machines';
import { enqueueOperation, hasSecureCrypto, newOperationId } from '@/lib/machines-store';
import { buildWalkOperation, flushMachineOutbox } from '@/lib/machines-sync';
import { isSignedInAccount } from '@/lib/signed-in-account';
import { getMachineTabId } from '@/lib/machines-tab';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

interface Props {
  userId: string;
  label: string;
  variant?: 'primary' | 'secondary' | 'quiet';
  ownerGeneration?: number;
  /** Optional test hook: called after the operation is queued locally. */
  onQueued?: () => void;
}

// Independent walk entry from Today. Distance and minutes start blank so the
// app never records an invented actual value; an explicit preset button copies
// 1 mile as a starting point the user can still edit. The immutable walk
// operation is durably enqueued in IndexedDB before the dialog closes, then the
// network flush runs asynchronously and never blocks dismissal.
export function LogWalkDialog({
  userId,
  label,
  variant = 'secondary',
  ownerGeneration = 1,
  onQueued,
}: Props) {
  const t = useTranslations('machines.walk');
  const draftT = useTranslations('machines.draft');
  const s = useTranslations('machines.session');
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [miles, setMiles] = useState('');
  const [minutes, setMinutes] = useState('');
  const [date, setDate] = useState(() => localDateInputValue(Date.now()));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);

  const todayDate = localDateInputValue(Date.now());

  function openDialog() {
    setError(null);
    // Blank by default on every open; the user enters the actual values or
    // explicitly chooses the 1 mi preset.
    setMiles('');
    setMinutes('');
    setDate(localDateInputValue(Date.now()));
    setOpen(true);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (saving.current) return;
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
    const now = Date.now();
    const when = resolveWalkTimestamp(date, now);
    if (!when.ok) {
      setError(when.reason === 'future' ? t('futureDate') : t('invalid'));
      return;
    }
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
      let timeZone = 'UTC';
      try {
        timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
      } catch {
        timeZone = 'UTC';
      }
      const { body } = buildWalkOperation({
        miles: milesValue,
        minutes: minutesValue,
        at: when.at,
        id: opId,
        localDate: date,
        timeZone,
        datePrecision: 'date-only',
        generation: ownerGeneration,
      });
      await enqueueOperation(userId, opId, 'walk', body, now);
      onQueued?.();
      // Durable local commit succeeded: close immediately, then flush without
      // making the dialog or daily total wait on the network.
      setOpen(false);
      setMiles('');
      setMinutes('');
      void flushMachineOutbox({ userId, tabId: getMachineTabId() })
        .then((result) => {
          if (result.saved > 0) router.refresh();
        })
        .catch(() => {
          // Stays queued; Today and Sync and recovery show pending.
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
        ? 'inline-flex min-h-11 items-center justify-center rounded-lg px-3 text-sm font-semibold text-foreground underline decoration-border decoration-2 underline-offset-4 hover:text-foreground'
        : 'inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-border px-4 text-sm font-semibold text-foreground hover:bg-secondary';

  return (
    <>
      <button type="button" className={buttonClass} onClick={openDialog}>
        {variant === 'primary' && <Footprints className="size-5" aria-hidden="true" />}
        <span>{label}</span>
      </button>
      <Dialog open={open} onOpenChange={(next) => !busy && setOpen(next)}>
        <DialogContent
          closeLabel={s('close')}
          className="max-h-[92vh] overflow-y-auto rounded-2xl p-4 sm:max-w-md sm:p-6"
        >
          <DialogHeader>
            <DialogTitle className="pr-10 font-display text-2xl font-bold tracking-tight">
              {t('quickTitle')}
            </DialogTitle>
            <DialogDescription>{t('quickBody')}</DialogDescription>
          </DialogHeader>
          <form className="grid gap-4" onSubmit={(e) => void submit(e)} noValidate>
            <button
              type="button"
              className="justify-self-start rounded-lg border border-border px-3 py-2 text-sm font-semibold hover:bg-secondary disabled:opacity-50"
              onClick={() => {
                setMiles('1');
              }}
              disabled={busy}
            >
              {t('usePreset')}
            </button>
            <div className="grid grid-cols-2 gap-3">
              <label className="grid gap-1.5 text-sm">
                <span className="font-mono text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                  {t('miles')}
                </span>
                <input
                  name="miles"
                  type="number"
                  inputMode="decimal"
                  step="0.01"
                  min={MIN_WALK_MILES}
                  max={MAX_WALK_MILES}
                  placeholder="0.00"
                  className="h-12 min-h-12 w-full rounded-xl border border-border bg-background px-3 font-display text-lg font-bold"
                  value={miles}
                  onChange={(e) => setMiles(e.target.value)}
                  disabled={busy}
                  required
                />
              </label>
              <label className="grid gap-1.5 text-sm">
                <span className="font-mono text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                  {t('minutes')}
                </span>
                <input
                  name="minutes"
                  type="number"
                  inputMode="numeric"
                  step="1"
                  min="1"
                  max={MAX_WALK_MINUTES}
                  placeholder="0"
                  className="h-12 min-h-12 w-full rounded-xl border border-border bg-background px-3 font-display text-lg font-bold"
                  value={minutes}
                  onChange={(e) => setMinutes(e.target.value)}
                  disabled={busy}
                  required
                />
              </label>
            </div>
            <label className="grid gap-1.5 text-sm">
              <span className="font-mono text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                {t('date')}
              </span>
              <input
                name="date"
                type="date"
                max={todayDate}
                className="h-12 min-h-12 w-full rounded-xl border border-border bg-background px-3 text-base"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                disabled={busy}
                required
              />
            </label>
            {error && (
              <p role="alert" className="text-sm font-semibold text-[hsl(var(--accent-text))]">
                {error}
              </p>
            )}
            <div className="grid grid-cols-1 gap-2.5 min-[360px]:grid-cols-2">
              <button
                type="button"
                className="inline-flex min-h-12 items-center justify-center rounded-xl border border-border px-4 text-sm font-semibold hover:bg-secondary disabled:opacity-50"
                onClick={() => setOpen(false)}
                disabled={busy}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="inline-flex min-h-12 items-center justify-center rounded-xl bg-primary px-4 text-sm font-bold text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
                disabled={busy}
              >
                {busy ? t('saving') : t('save')}
              </button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
