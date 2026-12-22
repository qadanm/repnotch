'use client';

import { useState } from 'react';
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
  /** Optional test hook: called after the operation is queued locally. */
  onQueued?: () => void;
}

// Independent walk entry from Today (any day, not only walk-first days). The
// immutable walk operation is written to the account-scoped IndexedDB outbox
// before any network attempt; the dialog only closes once that local commit
// succeeds. A queued walk shows as pending on Today until a verified receipt.
export function LogWalkDialog({ userId, label, variant = 'secondary', onQueued }: Props) {
  const t = useTranslations('machines.walk');
  const draftT = useTranslations('machines.draft');
  const s = useTranslations('machines.session');
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [miles, setMiles] = useState('1');
  const [minutes, setMinutes] = useState('');
  const [date, setDate] = useState(() => localDateInputValue(Date.now()));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const todayDate = localDateInputValue(Date.now());

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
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
    if (!isSignedInAccount(userId)) {
      setError(draftT('accountChanged'));
      return;
    }
    if (!hasSecureCrypto()) {
      setError(draftT('insecureContext'));
      return;
    }
    setBusy(true);
    try {
      const now = Date.now();
      const opId = newOperationId();
      const { body } = buildWalkOperation({
        miles: milesValue,
        minutes: minutesValue,
        at: when.at,
        id: opId,
      });
      await enqueueOperation(userId, opId, 'walk', body, now);
      onQueued?.();
      // Best-effort immediate flush; the immutable row is already durable.
      try {
        const result = await flushMachineOutbox({
          userId,
          tabId: getMachineTabId(),
        });
        if (result.saved > 0) router.refresh();
      } catch {
        // Leave it queued; Today and the sync sheet show pending state.
      }
      setMiles('1');
      setMinutes('');
      setDate(localDateInputValue(Date.now()));
      setOpen(false);
    } catch {
      setError(t('saveError'));
    } finally {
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
      <button
        type="button"
        className={buttonClass}
        onClick={() => {
          setError(null);
          setDate(localDateInputValue(Date.now()));
          setOpen(true);
        }}
      >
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
