'use client';

import { useTranslations } from 'next-intl';
import {
  chosenMachineNumber,
  chosenVariant,
  stationSetsOf,
  type DraftSet,
  type MachineDraft,
} from '@/lib/machines-state';
import { formatEntryNumber } from '@/lib/machines-state';
import { variantName, type StationId } from '@/lib/machines';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

interface PlanProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  draft: MachineDraft;
  disabled?: boolean;
  onSelect: (station: StationId) => void;
}

// The plan sheet shows the draft's real order, not a static catalog ordinal:
// deferred stations move to the end, completed ones stay marked, and only
// incomplete stations are selectable.
export function PlanSheet({ open, onOpenChange, draft, disabled = false, onSelect }: PlanProps) {
  const s = useTranslations('machines.session');
  const allDone = draft.order.every((station) => stationSetsOf(draft, station).length >= 2);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        closeLabel={s('close')}
        className="max-h-[88vh] overflow-y-auto rounded-2xl sm:max-w-md"
      >
        <DialogHeader>
          <DialogTitle className="font-display text-2xl font-bold tracking-tight">
            {s('planTitle')}
          </DialogTitle>
          <DialogDescription>{s('planIntro')}</DialogDescription>
        </DialogHeader>
        {allDone ? (
          <p className="rounded-xl border border-border bg-secondary/50 p-3 text-sm">
            {s('planAllDone')}
          </p>
        ) : null}
        <ol className="grid gap-2">
          {draft.order.map((station, index) => {
            const variant = chosenVariant(draft, station);
            const number = chosenMachineNumber(draft, station, variant);
            const count = stationSetsOf(draft, station).length;
            const done = count >= 2;
            const current = draft.current === station && !done;
            const name = `${variantName(station, variant)}${number ? ` #${number}` : ''}`;
            const status = done ? s('planDone') : current ? s('planCurrent') : s('planPending');
            return (
              <li key={station}>
                <button
                  type="button"
                  aria-current={current ? 'step' : undefined}
                  aria-label={`${s('planGo', { name })}, ${count} / 2, ${status}`}
                  disabled={done || disabled || (current && false)}
                  onClick={() => {
                    onSelect(station);
                    onOpenChange(false);
                  }}
                  className={[
                    'flex min-h-14 w-full items-center gap-3 rounded-xl border px-3 py-2 text-left',
                    current
                      ? 'border-[hsl(var(--signal))] bg-[hsl(var(--signal))]/5'
                      : 'border-border bg-background',
                    done ? 'opacity-60' : 'hover:bg-secondary/60',
                  ].join(' ')}
                >
                  <span
                    className="w-8 shrink-0 font-mono text-xs font-bold text-muted-foreground"
                    aria-hidden="true"
                  >
                    {index + 1}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[15px] font-semibold">{name}</span>
                    <span className="block text-xs text-muted-foreground">
                      {count} / 2 · {status}
                    </span>
                  </span>
                  <span className="shrink-0 font-mono text-xs font-bold uppercase text-muted-foreground">
                    {done ? '✓' : current ? '•' : ''}
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      </DialogContent>
    </Dialog>
  );
}

function effortLabel(
  set: DraftSet,
  labels: { unknown: string; easy: string; hard: string },
): string {
  const effort = set.effort !== undefined ? set.effort : set.easy === true ? true : null;
  return effort === true ? labels.easy : effort === false ? labels.hard : labels.unknown;
}

interface RecordedProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  draft: MachineDraft;
  onEdit?: (set: DraftSet) => void;
  disabled?: boolean;
}

// Read-only summary of every unsubmitted set in durable order. Slice 2 adds
// the per-row Edit action, keyed by the stable localId, without closing this
// sheet's contract: the draft's current inputs and rest deadline are not part
// of the list.
export function RecordedSetsSheet({
  open,
  onOpenChange,
  draft,
  onEdit,
  disabled = false,
}: RecordedProps) {
  const s = useTranslations('machines.session');
  const w = useTranslations('machines.workout');
  const labels = {
    unknown: s('effortUnknown'),
    easy: s('effortEasy'),
    hard: s('effortHard'),
  };
  const seenPerStation = new Map<string, number>();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        closeLabel={s('close')}
        className="max-h-[88vh] overflow-y-auto rounded-2xl sm:max-w-lg"
      >
        <DialogHeader>
          <DialogTitle className="font-display text-2xl font-bold tracking-tight">
            {s('recordedSetsTitle')}
          </DialogTitle>
          <DialogDescription>{s('recordedSetsIntro')}</DialogDescription>
        </DialogHeader>
        {draft.sets.length === 0 ? (
          <p className="text-sm text-muted-foreground">{s('recordedSetsEmpty')}</p>
        ) : (
          <ul className="grid gap-2">
            {draft.sets.map((set) => {
              const number = (seenPerStation.get(set.station) ?? 0) + 1;
              seenPerStation.set(set.station, number);
              const name = `${variantName(set.station, set.variant)}${set.machineNumber ? ` #${set.machineNumber}` : ''}`;
              return (
                <li
                  key={set.localId}
                  data-testid={`recorded-set-${set.localId}`}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-background p-3"
                >
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-medium text-muted-foreground">
                      {s('setNumber', { number })} · {name}
                    </p>
                    <p className="font-display text-lg font-bold tracking-tight">
                      {formatEntryNumber(set.lb)} {w('lbUnit')} × {set.reps}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {s('effortLabel')}: {effortLabel(set, labels)}
                    </p>
                  </div>
                  {onEdit && (
                    <button
                      type="button"
                      className="inline-flex min-h-11 items-center justify-center rounded-lg border border-border px-4 text-sm font-semibold hover:bg-secondary disabled:opacity-50"
                      onClick={() => onEdit(set)}
                      disabled={disabled}
                    >
                      {s('edit')}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        <p className="text-xs text-muted-foreground">{s('editUndoHint')}</p>
      </DialogContent>
    </Dialog>
  );
}
