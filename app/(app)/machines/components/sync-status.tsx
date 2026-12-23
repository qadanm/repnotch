'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { AlertTriangle, Check, CloudOff, Download, Loader2, RefreshCw } from 'lucide-react';
import type { MachineOutboxRecord } from '@/lib/indexeddb';
import { syncStatus } from '@/lib/machines-read-model.mjs';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

export interface ReceiptResult {
  status:
    | 'checking'
    | 'confirmed'
    | 'not-found'
    | 'error'
    | 'review'
    | 'resolved'
    | 'stale-generation'
    | 'conflict'
    | 'unverified';
  sessionId?: string;
  reviewId?: string;
  legacy?: boolean;
  reason?: string;
  resolution?: string | null;
}

interface BarProps {
  ops: readonly MachineOutboxRecord[];
  notice?: string | null;
  online?: boolean;
  onOpenDetails: () => void;
}

// One compact status for the whole account. Precedence is delegated to the
// pure read model: action-required > pending/queued > syncing > idle. Pending
// work is never painted as confirmed success; green is reserved for a saved
// notice. Details (IDs, retry, receipt check, recovery export) live one tap
// away so recovery controls never crowd the active machine.
export function SyncStatusBar({ ops, notice, online = true, onOpenDetails }: BarProps) {
  const s = useTranslations('machines.sync');
  const status = syncStatus(ops);
  if (status.kind === 'idle') {
    if (!notice) return null;
    return (
      <p
        role="status"
        data-testid="sync-status"
        data-sync-kind="saved"
        className="flex items-center gap-2 text-sm font-semibold text-foreground"
      >
        <Check className="size-4 shrink-0" aria-hidden="true" />
        <span>{notice}</span>
      </p>
    );
  }
  const urgent = status.kind === 'action-required' || status.kind === 'review';
  const text =
    status.kind === 'action-required'
      ? s('actionRequired', { count: status.actionRequired })
      : status.kind === 'review'
        ? s('reviewRequired', { count: status.review })
        : status.kind === 'syncing'
          ? s('syncing')
          : s('pendingSaved', { count: status.count });
  return (
    <div
      role={urgent ? 'alert' : 'status'}
      data-testid="sync-status"
      data-sync-kind={status.kind}
      className={[
        'flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-sm',
        urgent
          ? 'border-[hsl(var(--accent-text))] bg-card font-semibold text-foreground'
          : 'border-border bg-card text-foreground',
      ].join(' ')}
    >
      <span className="flex min-w-0 items-center gap-2">
        {status.kind === 'syncing' ? (
          <Loader2 className="size-4 shrink-0 animate-spin" aria-hidden="true" />
        ) : urgent ? (
          <AlertTriangle
            className="size-4 shrink-0 text-[hsl(var(--accent-text))]"
            aria-hidden="true"
          />
        ) : (
          <CloudOff className="size-4 shrink-0 text-[hsl(var(--accent-text))]" aria-hidden="true" />
        )}
        <span className="min-w-0">
          {text}
          {!online && status.kind === 'pending' ? ` · ${s('offlineShort')}` : ''}
        </span>
      </span>
      <button
        type="button"
        className="inline-flex min-h-11 shrink-0 items-center rounded-lg border border-border px-3 text-sm font-semibold hover:bg-secondary"
        onClick={onOpenDetails}
        aria-label={s('open')}
      >
        {s('details')}
      </button>
    </div>
  );
}

interface SheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  ops: readonly MachineOutboxRecord[];
  receipts: Record<string, ReceiptResult>;
  online: boolean;
  disabled?: boolean;
  onRetry: (op: MachineOutboxRecord) => void;
  onCheckReceipt: (op: MachineOutboxRecord) => void;
  onConfirmed: (op: MachineOutboxRecord, sessionId: string) => void;
  onDiscard: (op: MachineOutboxRecord) => void;
}

function kindLabel(
  op: MachineOutboxRecord,
  t: ReturnType<typeof useTranslations<'machines.sync'>>,
): string {
  if (op.kind === 'lift') return t('kindLift');
  if (op.kind === 'walk') return t('kindWalk');
  if (op.kind === 'cardio') return t('kindCardio');
  return t('kindSetup');
}

function statusLabel(
  op: MachineOutboxRecord,
  t: ReturnType<typeof useTranslations<'machines.sync'>>,
): string {
  if (op.status === 'saved') return t('savedStatus');
  if (op.status === 'resolved') return t('resolvedStatus');
  if (op.status === 'action-required') return t('actionStatus');
  if (op.status === 'review-required') return t('reviewStatus');
  if (op.status === 'syncing') return t('syncing');
  return t('pending');
}

function recoveryPayload(op: MachineOutboxRecord) {
  let body: unknown = op.body;
  try {
    body = JSON.parse(op.body);
  } catch {
    // Keep the raw body string if it was somehow unreadable.
  }
  return {
    format: 'repnotch-recovery-v1',
    exportedAt: new Date().toISOString(),
    note: 'Local recovery copy of an unsaved Machine Day operation. It contains no passwords or tokens.',
    operation: {
      opId: op.opId,
      kind: op.kind,
      createdAt: op.createdAt,
      status: op.status,
      attempts: op.attempts,
      lastError: op.lastError,
      body,
    },
  };
}

function downloadRecovery(op: MachineOutboxRecord) {
  const blob = new Blob([JSON.stringify(recoveryPayload(op), null, 2) + '\n'], {
    type: 'application/json',
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `repnotch-recovery-${op.opId}.json`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// Details sheet: only the signed-in account's rows are passed in. Each active
// operation shows its stable ID, status, retry/receipt-check/recovery export,
// and—only for a permanent refusal—a confirmed discard with an explicit note
// that the server may still hold a save whose response was lost.
export function SyncSheet({
  open,
  onOpenChange,
  ops,
  receipts,
  online,
  disabled = false,
  onRetry,
  onCheckReceipt,
  onConfirmed,
  onDiscard,
}: SheetProps) {
  const t = useTranslations('machines.sync');
  const s = useTranslations('machines.session');
  const [discardTarget, setDiscardTarget] = useState<MachineOutboxRecord | null>(null);
  const active = ops.filter((op) => op.status !== 'saved' && op.status !== 'resolved');
  const saved = ops
    .filter((op) => op.status === 'saved')
    .sort((a, b) => (b.savedAt ?? 0) - (a.savedAt ?? 0));
  const status = syncStatus(ops);

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent
          closeLabel={s('close')}
          className="max-h-[90vh] w-[calc(100%-1rem)] max-w-lg overflow-y-auto rounded-2xl p-4 sm:p-6"
        >
          <DialogHeader>
            <DialogTitle className="font-display text-2xl font-bold tracking-tight">
              {t('title')}
            </DialogTitle>
            <DialogDescription>{t('intro')}</DialogDescription>
          </DialogHeader>

          {status.kind === 'idle' && active.length === 0 ? (
            <p className="rounded-xl border border-border bg-background p-3 text-sm">{t('idle')}</p>
          ) : null}
          {!online && (
            <p className="rounded-xl border border-border bg-background p-3 text-sm">
              {t('pendingSaved', { count: active.length })}
            </p>
          )}

          {active.length > 0 && (
            <ul className="grid gap-3">
              {active.map((op) => {
                const receipt = receipts[op.key];
                const confirmedSession =
                  receipt?.status === 'confirmed' || receipt?.status === 'resolved'
                    ? receipt.sessionId
                    : undefined;
                const blocksRetry =
                  receipt?.status === 'stale-generation' || receipt?.status === 'conflict';
                return (
                  <li
                    key={op.key}
                    data-testid={`sync-op-${op.opId}`}
                    className="grid gap-2 rounded-xl border border-border bg-background p-3"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-semibold">{kindLabel(op, t)}</p>
                        <p className="text-xs text-muted-foreground">{statusLabel(op, t)}</p>
                      </div>
                    </div>
                    {op.lastError && (
                      <p className="text-sm font-medium text-[hsl(var(--accent-text))]">
                        {op.lastError}
                      </p>
                    )}
                    <p className="text-xs leading-relaxed text-muted-foreground">
                      {op.status === 'action-required'
                        ? t('actionHelp')
                        : op.status === 'review-required'
                          ? t('reviewHelp')
                          : t('queuedHelp')}
                    </p>
                    {op.status === 'review-required' && (
                      <Link
                        href="/settings#health-reviews"
                        className="inline-flex min-h-11 items-center text-sm font-semibold underline underline-offset-4"
                        onClick={() => onOpenChange(false)}
                      >
                        {t('openReview')}
                      </Link>
                    )}
                    {receipt?.status === 'not-found' && (
                      <p role="status" className="text-sm font-medium">
                        {t('receiptNotFound')}
                      </p>
                    )}
                    {receipt?.status === 'stale-generation' && (
                      <p
                        role="alert"
                        className="text-sm font-medium text-[hsl(var(--accent-text))]"
                      >
                        {t('receiptStaleGeneration')}
                      </p>
                    )}
                    {receipt?.status === 'conflict' && (
                      <p
                        role="alert"
                        className="text-sm font-medium text-[hsl(var(--accent-text))]"
                      >
                        {t('receiptConflict')}
                      </p>
                    )}
                    {receipt?.status === 'unverified' && (
                      <p
                        role="alert"
                        className="text-sm font-medium text-[hsl(var(--accent-text))]"
                      >
                        {receipt.reason === 'fingerprint-missing' ||
                        receipt.reason === 'fingerprint-unknown'
                          ? t('receiptUnverifiedUnknown')
                          : t('receiptUnverified')}
                      </p>
                    )}
                    {receipt?.status === 'error' && (
                      <p
                        role="alert"
                        className="text-sm font-medium text-[hsl(var(--accent-text))]"
                      >
                        {receipt.reason === 'account-changed'
                          ? t('receiptAccountChanged')
                          : t('receiptFailed')}
                      </p>
                    )}
                    {receipt?.status === 'review' && (
                      <div role="status" className="grid gap-1 text-sm">
                        <p>{t('reviewHelp')}</p>
                        <Link
                          href="/settings#health-reviews"
                          className="inline-flex min-h-11 items-center font-semibold underline underline-offset-4"
                          onClick={() => onOpenChange(false)}
                        >
                          {t('openReview')}
                        </Link>
                      </div>
                    )}
                    {receipt?.status === 'resolved' && (
                      <div role="status" className="grid gap-2 text-sm">
                        <p className="font-medium">{t('resolvedStatus')}</p>
                        {confirmedSession && (
                          <Link
                            href={`/history/${confirmedSession}`}
                            className="inline-flex min-h-11 items-center font-semibold underline underline-offset-4"
                            onClick={() => onOpenChange(false)}
                          >
                            {t('openSession')}
                          </Link>
                        )}
                      </div>
                    )}
                    {receipt?.status === 'confirmed' && (
                      <div
                        role="status"
                        className="grid gap-2 rounded-lg border border-border bg-card p-2 text-sm"
                      >
                        <p>
                          {receipt.legacy ? t('receiptLegacyConfirmed') : t('receiptConfirmed')}
                        </p>
                        {confirmedSession && (
                          <Link
                            href={
                              op.kind === 'lift'
                                ? `/history/${confirmedSession}/edit`
                                : `/history/${confirmedSession}`
                            }
                            className="inline-flex min-h-11 items-center justify-center rounded-lg bg-primary px-3 text-sm font-semibold text-primary-foreground"
                            onClick={() => onOpenChange(false)}
                          >
                            {op.kind === 'lift' ? t('editSession') : t('openSession')}
                          </Link>
                        )}
                      </div>
                    )}
                    <details className="rounded-lg border border-border bg-card px-3 py-1 text-xs text-muted-foreground">
                      <summary className="flex min-h-11 cursor-pointer items-center font-semibold">
                        {t('technicalDetails')}
                      </summary>
                      <code className="block break-all pb-2 text-[11px]">
                        {t('operationId')}: {op.opId}
                      </code>
                    </details>
                    <div className="flex flex-wrap gap-2">
                      {!blocksRetry && (
                        <button
                          type="button"
                          className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-border px-3 text-sm font-semibold hover:bg-secondary disabled:opacity-50"
                          onClick={() => onRetry(op)}
                          disabled={disabled || !online || op.status === 'syncing'}
                        >
                          <RefreshCw className="size-4" aria-hidden="true" />
                          {t('retry')}
                        </button>
                      )}
                      <button
                        type="button"
                        className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-border px-3 text-sm font-semibold hover:bg-secondary disabled:opacity-50"
                        onClick={() => {
                          if (receipt?.status === 'confirmed' || op.status === 'syncing') return;
                          onCheckReceipt(op);
                        }}
                        disabled={disabled || !online || op.status === 'syncing'}
                      >
                        {receipt?.status === 'checking' ? (
                          <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                        ) : (
                          <CloudOff className="size-4" aria-hidden="true" />
                        )}
                        {receipt?.status === 'checking' ? t('checking') : t('checkReceipt')}
                      </button>
                      {receipt?.status === 'confirmed' && confirmedSession && (
                        <button
                          type="button"
                          className="inline-flex min-h-11 items-center rounded-lg bg-primary px-3 text-sm font-semibold text-primary-foreground"
                          onClick={() => onConfirmed(op, confirmedSession)}
                        >
                          {t('savedStatus')}
                        </button>
                      )}
                      <button
                        type="button"
                        className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-border px-3 text-sm font-semibold hover:bg-secondary"
                        onClick={() => downloadRecovery(op)}
                      >
                        <Download className="size-4" aria-hidden="true" />
                        {t('exportRecovery')}
                      </button>
                      {op.status === 'action-required' && !blocksRetry && (
                        <button
                          type="button"
                          className="inline-flex min-h-11 items-center rounded-lg px-2 text-sm font-semibold text-[hsl(var(--accent-text))] underline underline-offset-4 hover:no-underline"
                          onClick={() => setDiscardTarget(op)}
                          disabled={disabled}
                        >
                          {t('discard')}
                        </button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          {saved.length > 0 && (
            <details className="rounded-xl border border-border bg-background p-3">
              <summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold">
                {t('savedStatus')} ({saved.length})
              </summary>
              <ul className="mt-2 grid gap-2">
                {saved.slice(0, 5).map((op) => (
                  <li
                    key={op.key}
                    className="grid gap-1 rounded-lg border border-border p-2 text-sm"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold">{kindLabel(op, t)}</span>
                      <span className="text-xs text-muted-foreground">{statusLabel(op, t)}</span>
                    </div>
                    <details className="text-xs text-muted-foreground">
                      <summary className="flex min-h-11 cursor-pointer items-center font-semibold">
                        {t('technicalDetails')}
                      </summary>
                      <code className="block break-all pb-2 text-[11px]">
                        {t('operationId')}: {op.opId}
                      </code>
                    </details>
                    {op.kind === 'lift' && op.serverId && (
                      <Link
                        href={`/history/${op.serverId}/edit`}
                        className="inline-flex min-h-11 items-center text-sm font-semibold underline underline-offset-4"
                        onClick={() => onOpenChange(false)}
                      >
                        {t('editSession')}
                      </Link>
                    )}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={discardTarget != null}
        onOpenChange={(isOpen) => {
          if (!isOpen) setDiscardTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('discardTitle')}</AlertDialogTitle>
            <AlertDialogDescription>{t('discardBody')}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('discardKeep')}</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                if (discardTarget) onDiscard(discardTarget);
                setDiscardTarget(null);
              }}
            >
              {t('discardConfirm')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
