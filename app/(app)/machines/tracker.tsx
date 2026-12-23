'use client';

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { isTrainingDay } from '@/lib/machines-read-model.mjs';
import { useLocale, useTimeZone, useTranslations } from 'next-intl';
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
import type { MachineDraftRecord, MachineOutboxRecord } from '@/lib/indexeddb';
import {
  STATION_IDS,
  isStationId,
  isVariant,
  localDay,
  machineKey,
  machineNumberPattern,
  normalizeMachineNumber,
  stationCounts,
  variantName,
  weeklySummary,
  type MachineGymData,
  type MachineSetupRecord,
  type MachineSnapshot,
  type PreviousResult,
  type StationId,
  type Variant,
  localDateInputValue,
} from '@/lib/machines';
import { MachineStorageError } from '@/lib/machines-legacy';
import {
  MachinePhotoError,
  resizePhotoBlob,
  rotatePhotoBlob,
  photoKey,
} from '@/lib/machines-photo';
import {
  chosenMachineNumber,
  chosenVariant,
  canLogAt,
  draftComplete,
  entryValidationError,
  isDraftStale,
  machineReducer,
  machineSetupFor,
  parseEntry,
  prefillEntry,
  previousFor,
  stationSetsOf,
  type Entry,
  type MachineDraft,
} from '@/lib/machines-state';
import {
  CLAIM_TTL_MS,
  discardDraft,
  discardOutboxOp,
  deleteMachinePhoto,
  enqueueOperation,
  finishDraft,
  forceClearDraft,
  getMachinePhoto,
  hasSecureCrypto,
  confirmOutboxOp,
  listMachinePhotos,
  listOutbox,
  loadDraftRecord,
  migrateLegacyMachineDay,
  mutateDraft,
  newOperationId,
  photoBlobOf,
  pruneMachineOutbox,
  putMachinePhoto,
  reconcileDraftWithServer,
  retryOutboxOp,
  startOrResumeDraft,
} from '@/lib/machines-store';
import {
  buildLiftOperationBody,
  buildSetupOperationBody,
  buildWalkOperation,
  flushMachineOutbox,
  parseOperationBody,
} from '@/lib/machines-sync';
import { isSignedInAccount, SIGNED_IN_ACCOUNT_KEY } from '@/lib/signed-in-account';
import { getMachineTabId } from '@/lib/machines-tab';
import { markMachineJustSaved } from '@/lib/machines-notice';
import { EquipmentArt } from '@/components/machines/equipment-art';
import { AddCardioDialog } from '@/components/machines/add-cardio-dialog';
import { dateKeyInTimeZone } from '@/lib/history-calendar';
import { reconcileOperationReceipt } from '@/lib/machines-receipt-actions';
import { useWatchMirror } from '@/components/machines/use-watch-mirror';
import { RestTimer } from './components/rest-timer';
import { ReviewCard } from './components/review-card';
import { StationCard } from './components/station-card';
import { WalkCard } from './components/walk-card';
import { WeeklyMachineLoads } from './components/weekly-loads';
import { MachineDetailsSheet } from './components/machine-details';
import {
  PlanSheet,
  RecordedSetsSheet,
  type SetCorrectionInput,
  type SetCorrectionResult,
} from './components/session-sheets';
import { SyncSheet, SyncStatusBar, type ReceiptResult } from './components/sync-status';
import type { PhotoActionResult, SetupFormValues } from './components/machine-details';
import { freshMachineDraft } from '@/lib/machines-start';
import { defaultMachinePreferences, type MachinePlanPreferences } from '@/lib/machines-preferences';
import { MobileTabBar } from '@/components/shared/mobile-tab-bar';
import { RepnotchLogo } from '@/components/shared/repnotch-logo';
import styles from './tracker.module.css';

interface Props {
  userId: string;
  snapshot: MachineSnapshot;
  preferences?: MachinePlanPreferences;
}

type StorageIssue = {
  code: 'malformed' | 'insecure' | 'unavailable';
  fatal: boolean;
};

interface SetupResponse {
  setup?: MachineSetupRecord;
  previous?: PreviousResult | null;
  gym?: MachineGymData | null;
}

const EMPTY_ENTRY: Entry = { lb: '', reps: '10', easy: false };

function setupRecordFromPayload(payload: Record<string, unknown>): MachineSetupRecord | null {
  const station = payload.station;
  const variant = payload.variant;
  if (!isStationId(station) || !isVariant(variant)) return null;
  const number = normalizeMachineNumber(
    typeof payload.machineNumber === 'string' ? payload.machineNumber : '',
  );
  if (!machineNumberPattern(number)) return null;
  const step = payload.stepLb;
  const pins = Array.isArray(payload.stackPinsLb)
    ? payload.stackPinsLb.filter((x): x is number => typeof x === 'number' && Number.isFinite(x))
    : [];
  const alias =
    typeof payload.alias === 'string' && payload.alias.trim()
      ? payload.alias.trim().slice(0, 60)
      : null;
  const payloadEquipmentId =
    typeof payload.equipmentId === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(payload.equipmentId)
      ? payload.equipmentId
      : null;
  return {
    key: machineKey(station, variant, number),
    equipmentId: payloadEquipmentId,
    alias,
    station,
    variant,
    machineNumber: number,
    name: `${variantName(station, variant)}${number ? ` #${number}` : ''}`,
    seat: typeof payload.seat === 'string' ? payload.seat : '',
    adjustments: typeof payload.adjustments === 'string' ? payload.adjustments : '',
    stepLb: typeof step === 'number' && step > 0 ? step : null,
    stackPinsLb: [...new Set(pins.map((p) => Math.round(p * 100) / 100))].sort((a, b) => a - b),
  };
}

export default function Tracker({
  userId,
  snapshot,
  preferences = defaultMachinePreferences(),
}: Props) {
  const t = useTranslations('machines');
  const s = useTranslations('machines.session');
  const syncT = useTranslations('machines.sync');
  const router = useRouter();
  const locale = useLocale();
  const providerTimeZone = useTimeZone() ?? 'UTC';
  const [timeZone, setTimeZone] = useState(providerTimeZone);
  useEffect(() => {
    try {
      const browserZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
      if (browserZone) setTimeZone(browserZone);
    } catch {
      // Keep the deterministic provider zone.
    }
  }, []);

  const [snap, setSnap] = useState<MachineSnapshot>(snapshot);
  const [record, setRecord] = useState<MachineDraftRecord | null>(null);
  const [entry, setEntry] = useState<Entry>(EMPTY_ENTRY);
  const [loading, setLoading] = useState(true);
  const [storageIssue, setStorageIssue] = useState<StorageIssue | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [logging, setLogging] = useState(false);
  const [finishing, setFinishing] = useState(false);
  const [confirmPartialOpen, setConfirmPartialOpen] = useState(false);
  const [discardDraftOpen, setDiscardDraftOpen] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [accountChanged, setAccountChanged] = useState(false);
  const [outbox, setOutbox] = useState<MachineOutboxRecord[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [idleNotice, setIdleNotice] = useState<string | null>(null);
  const [, setOccupiedNotice] = useState<string | null>(null);
  const [deferSnapshot, setDeferSnapshot] = useState<{
    name: string;
    order: StationId[];
    current: StationId;
    entry: Entry;
  } | null>(null);
  const [photoUrls, setPhotoUrls] = useState<Record<string, string>>({});
  const [nowMs, setNowMs] = useState(0);
  const [online, setOnline] = useState(true);
  const [planOpen, setPlanOpen] = useState(false);
  const [recordedOpen, setRecordedOpen] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [syncOpen, setSyncOpen] = useState(false);
  const [receipts, setReceipts] = useState<Record<string, ReceiptResult>>({});
  const [headerStatic, setHeaderStatic] = useState(false);
  const headerRef = useRef<HTMLElement | null>(null);

  const pageInstanceRef = useRef<string | null>(null);
  const loggingRef = useRef(false);
  const undoRef = useRef(false);
  const finishingRef = useRef(false);
  const flushingRef = useRef(false);
  const photoUrlsRef = useRef<Record<string, string>>({});
  const headingRef = useRef<HTMLHeadingElement | null>(null);
  const mountedRef = useRef(true);
  const recordRef = useRef<MachineDraftRecord | null>(null);

  // Focus the heading as React commits the new station. A delayed callback
  // can take focus away from a field just as a user begins typing in WebKit.
  const pendingHeading = useRef<{ record: MachineDraftRecord; id: string } | null>(null);
  useLayoutEffect(() => {
    const pending = pendingHeading.current;
    if (!pending || pending.record !== record) return;
    pendingHeading.current = null;
    const heading = document.getElementById(pending.id);
    if (
      !heading ||
      document.querySelector(
        '[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"]',
      )
    )
      return;
    heading.focus({ preventScroll: true });
    heading.scrollIntoView({ block: 'nearest' });
  }, [record]);

  const getTabId = useCallback((): string => getMachineTabId(), []);

  // Unique per page load, combined with the persistent per-tab id for outbox
  // claims so a reloaded tab can immediately recover its own abandoned claim.
  recordRef.current = record;

  const getClaimId = useCallback((): string => {
    if (!pageInstanceRef.current) {
      pageInstanceRef.current = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    }
    return `${getTabId()}~${pageInstanceRef.current}`;
  }, [getTabId]);

  useEffect(() => {
    // A frozen v2 draft belongs to the gym captured at Start. A background
    // refresh after the user chose a different gym for the NEXT workout must
    // never swap this draft's equipment/history context.
    const frozenGymId =
      record?.draft?.version === 2 && record.draft.gymId ? record.draft.gymId : null;
    if (frozenGymId && snapshot.gym?.id && snapshot.gym.id !== frozenGymId) return;
    setSnap(snapshot);
  }, [snapshot, record?.draft.gymId, record?.draft.version]);

  const refreshOutbox = useCallback(async () => {
    const rows = await listOutbox(userId);
    if (mountedRef.current) setOutbox(rows);
    return rows;
  }, [userId]);

  const refreshPhotos = useCallback(async () => {
    try {
      const rows = await listMachinePhotos(userId);
      const next: Record<string, string> = {};
      for (const row of rows) {
        next[row.key] = URL.createObjectURL(await photoBlobOf(row));
      }
      const previous = photoUrlsRef.current;
      for (const url of Object.values(previous)) URL.revokeObjectURL(url);
      photoUrlsRef.current = next;
      if (mountedRef.current) setPhotoUrls(next);
    } catch {
      // Photo storage unavailable: the rest of the tracker still works.
    }
  }, [userId]);

  const mergeSetupResponse = useCallback((response: unknown) => {
    const data = response as SetupResponse | null;
    if (!data || !data.setup) return;
    const setup = data.setup;
    setSnap((prev) => ({
      ...prev,
      gym: data.gym ?? prev.gym,
      setups: [...prev.setups.filter((s) => s.key !== setup.key), setup],
      previous: data.previous
        ? [...prev.previous.filter((p) => p.key !== setup.key), data.previous]
        : prev.previous.filter((p) => p.key !== setup.key),
    }));
  }, []);

  // Saving new stack pins or a seat changes only the current suggestion. If
  // the active station has no sets yet and its typed weight still equals the
  // old suggestion, refresh the draft entry from the freshly saved setup so a
  // weight that is no longer on the stack is never left prefilled.
  const applySetupEntry = useCallback(
    async (response: unknown) => {
      const data = response as SetupResponse | null;
      const setup = data?.setup;
      const currentRecord = recordRef.current;
      if (!setup || !currentRecord) return;
      const draft = currentRecord.draft;
      if (draft.current !== setup.station) return;
      const variant = chosenVariant(draft, setup.station);
      const number = chosenMachineNumber(draft, setup.station, variant);
      if (variant !== setup.variant || number !== setup.machineNumber) return;
      if (stationSetsOf(draft, setup.station).length > 0) return;
      const nextEntry = prefillEntry(draft, setup.station, variant, {
        setup,
        previous: data.previous ?? null,
      });
      if (
        nextEntry.lb === draft.entry.lb &&
        nextEntry.reps === draft.entry.reps &&
        nextEntry.easy === draft.entry.easy
      ) {
        return;
      }
      try {
        const nextRecord = await mutateDraft(
          userId,
          getTabId(),
          currentRecord.revision,
          (d) =>
            machineReducer(d, {
              type: 'SELECT_STATION',
              station: setup.station,
              entry: nextEntry,
            }),
          Date.now(),
        );
        recordRef.current = nextRecord;
        if (mountedRef.current) {
          setRecord(nextRecord);
          setEntry(nextEntry);
        }
      } catch {
        // A concurrent tab edit wins; the visible conflict banner handles it.
      }
    },
    [userId, getTabId],
  );

  const runFlush = useCallback(async () => {
    if (flushingRef.current) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      if (mountedRef.current) setOnline(false);
      return;
    }
    if (!isSignedInAccount(userId)) {
      if (mountedRef.current) setAccountChanged(true);
      return;
    }
    flushingRef.current = true;
    try {
      const result = await flushMachineOutbox({
        userId,
        tabId: getClaimId(),
        onSaved: (op) => {
          // If the tracker is still mounted when a save lands (e.g. online
          // flush races finish navigation), hand the confirmation to Today for
          // one session-scoped display. No stale toast survives a reload.
          if (op.kind === 'lift') markMachineJustSaved('lift');
          if (op.kind === 'walk' || op.kind === 'cardio') markMachineJustSaved('cardio');
          if (!mountedRef.current) return;
          if (op.kind === 'lift') setNotice(t('status.saved'));
          else if (op.kind === 'walk' || op.kind === 'cardio') setNotice(t('cardio.saved'));
          else setNotice(t('setup.saved'));
        },
      });
      if (!mountedRef.current) return;
      const rows = await listOutbox(userId);
      if (mountedRef.current) setOutbox(rows);
      if (result.accountChanged) setAccountChanged(true);
      else if (isSignedInAccount(userId)) setAccountChanged(false);
      if (result.savedOps.length > 0) {
        for (const saved of result.savedOps) {
          if (saved.op.kind === 'setup') {
            mergeSetupResponse(saved.response);
            await applySetupEntry(saved.response);
          }
        }
        // Only a server-confirmed save earns the saved message; queued items
        // stay under the single sync status bar as pending.
        const savedKind = result.savedOps.some((saved) => saved.op.kind === 'lift')
          ? 'lift'
          : result.savedOps.some((saved) => saved.op.kind === 'walk')
            ? 'walk'
            : 'setup';
        if (mountedRef.current) {
          setNotice(
            savedKind === 'lift'
              ? t('status.saved')
              : savedKind === 'walk'
                ? t('walk.saved')
                : t('setup.saved'),
          );
        }
        router.refresh();
      }
    } catch {
      // Storage unavailable: nothing was sent; the banner stays informative.
    } finally {
      flushingRef.current = false;
    }
  }, [userId, router, t, mergeSetupResponse, applySetupEntry, getClaimId]);

  // Account-scoped hydration: validate/migrate, reconcile with server,
  // load draft/outbox/photos. Never reads another account's records.
  useEffect(() => {
    mountedRef.current = true;
    let cancelled = false;
    async function init() {
      setLoading(true);
      setAccountChanged(!isSignedInAccount(userId));
      setOnline(typeof navigator === 'undefined' ? true : navigator.onLine);
      let issue: StorageIssue | null = null;
      try {
        await migrateLegacyMachineDay(userId, Date.now());
      } catch (err) {
        if (err instanceof MachineStorageError) {
          issue =
            err.code === 'insecure-context'
              ? { code: 'insecure', fatal: false }
              : { code: 'malformed', fatal: true };
        } else {
          issue = { code: 'unavailable', fatal: false };
        }
      }
      let loaded: MachineDraftRecord | null = null;
      try {
        loaded = await reconcileDraftWithServer(userId, snapshot.finishedImportKeys);
        if (loaded) loaded = await loadDraftRecord(userId);
      } catch (err) {
        if (err instanceof MachineStorageError && err.code === 'malformed') {
          issue = { code: 'malformed', fatal: true };
        } else {
          issue = { code: 'unavailable', fatal: true };
        }
        loaded = null;
      }
      try {
        await pruneMachineOutbox(userId, Date.now());
      } catch {
        // Best effort; pruning never blocks the tracker.
      }
      let resolvedSnapshot = snapshot;
      if (
        loaded?.draft.version === 2 &&
        loaded.draft.gymId &&
        loaded.draft.gymId !== snapshot.gym?.id
      ) {
        // The user switched the active gym for the NEXT workout while this
        // draft stayed frozen at its original gym. Fetch that gym's snapshot.
        try {
          const res = await fetch(
            `/api/machines/snapshot?gymId=${encodeURIComponent(loaded.draft.gymId)}`,
            { headers: { 'x-account': userId }, cache: 'no-store' },
          );
          if (res.ok) {
            const frozen = (await res.json()) as MachineSnapshot;
            if (frozen.gym?.id === loaded.draft.gymId) {
              resolvedSnapshot = frozen;
              if (!cancelled) setSnap(frozen);
            }
          }
        } catch {
          // Offline/error: keep the draft durable and fall back to its own
          // frozen set identities rather than using another gym's equipment.
        }
      }
      if (cancelled) return;
      setStorageIssue(issue);
      setRecord(loaded);
      if (loaded) {
        const draft = loaded.draft;
        if (draft.entryStation === draft.current) {
          setEntry(draft.entry);
        } else {
          const variant = chosenVariant(draft, draft.current);
          const number = chosenMachineNumber(draft, draft.current, variant);
          const usableSnapshot =
            draft.version !== 2 || !draft.gymId || resolvedSnapshot.gym?.id === draft.gymId;
          const setup = usableSnapshot
            ? machineSetupFor(resolvedSnapshot.setups, draft.current, variant, number)
            : null;
          setEntry(
            prefillEntry(draft, draft.current, variant, {
              setup,
              previous: usableSnapshot
                ? previousFor(resolvedSnapshot.previous, draft.current, variant, number)
                : null,
            }),
          );
        }
      } else {
        setEntry(EMPTY_ENTRY);
      }
      setNowMs(Date.now());
      let loadedOps: MachineOutboxRecord[] = [];
      try {
        loadedOps = await refreshOutbox();
        await refreshPhotos();
      } finally {
        if (!cancelled) setLoading(false);
      }
      if (!cancelled) {
        // A save that finished just before a reload (or a PWA update reload)
        // still shows its distinct saved state instead of vanishing silently.
        // Only lifts/cardio carry a saved notice across a reload. A setup row
        // saved in an earlier visit must never announce "Setup saved" when an
        // unidentified machine is merely opened for a new workout.
        const recent = loadedOps
          .filter(
            (op) =>
              op.kind !== 'setup' &&
              op.status === 'saved' &&
              op.savedAt != null &&
              Date.now() - op.savedAt < 15_000,
          )
          .sort((a, b) => (b.savedAt ?? 0) - (a.savedAt ?? 0))[0];
        if (recent) {
          setNotice(recent.kind === 'lift' ? t('status.saved') : t('cardio.saved'));
        }
        if (navigator.onLine) void runFlush();
      }
    }
    void init();
    return () => {
      cancelled = true;
      mountedRef.current = false;
      for (const url of Object.values(photoUrlsRef.current)) URL.revokeObjectURL(url);
      photoUrlsRef.current = {};
    };
    // Run only when the signed-in account changes; snapshot refreshes must not
    // re-run hydration or overwrite an active draft.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId]);

  // Reconnect, foreground resync, clock refresh and cross-tab account guard.
  useEffect(() => {
    const onOnline = () => {
      setOnline(true);
      setNowMs(Date.now());
      void runFlush();
    };
    const onOffline = () => setOnline(false);
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        setNowMs(Date.now());
        void refreshOutbox().then(() => {
          void refreshPhotos();
          if (navigator.onLine) void runFlush();
        });
      }
    };
    const onFocus = () => setNowMs(Date.now());
    const onStorage = (e: StorageEvent) => {
      if (e.key !== SIGNED_IN_ACCOUNT_KEY) return;
      const same = isSignedInAccount(userId);
      setAccountChanged(!same);
      if (same && navigator.onLine) void runFlush();
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    window.addEventListener('focus', onFocus);
    window.addEventListener('storage', onStorage);
    document.addEventListener('visibilitychange', onVisible);
    const clock = window.setInterval(() => setNowMs(Date.now()), 60_000);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('storage', onStorage);
      document.removeEventListener('visibilitychange', onVisible);
      window.clearInterval(clock);
    };
  }, [userId, runFlush, refreshOutbox, refreshPhotos]);

  // Bounded retry scheduler: wakes on the earliest nextAttemptAt or expired
  // claim; never runs a tight loop.
  useEffect(() => {
    const now = Date.now();
    const waits = outbox
      .filter((op) => op.status === 'queued' || op.status === 'syncing')
      .map((op) =>
        op.status === 'syncing' ? (op.claimedAt ?? now) + CLAIM_TTL_MS : (op.nextAttemptAt ?? now),
      );
    if (waits.length === 0) return;
    const earliest = Math.min(...waits);
    const delay = Math.max(1000, Math.min(30_000, earliest - now + 50));
    const timer = window.setTimeout(() => {
      if (navigator.onLine) void runFlush();
    }, delay);
    return () => window.clearTimeout(timer);
  }, [outbox, runFlush]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 12_000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  // Effective setups: server snapshot overlaid with not-yet-saved setup
  // operations for this account (including legacy migration and offline edits).
  const activeDraftGymId =
    record?.draft.version === 2 && record.draft.gymId ? record.draft.gymId : null;
  const snapshotMatchesDraft =
    !activeDraftGymId || !snap.gym?.id || snap.gym.id === activeDraftGymId;
  const effectiveSetups = useMemo(() => {
    const byKey = new Map<string, MachineSetupRecord>();
    if (snapshotMatchesDraft) {
      for (const setup of snap.setups) byKey.set(setup.key, setup);
    } else if (record?.draft) {
      // Fallback when the frozen-gym snapshot is unavailable offline: only
      // identities already captured on this draft's own sets are usable.
      for (const set of record.draft.sets) {
        const key = machineKey(set.station, set.variant, set.machineNumber);
        if (byKey.has(key) || !set.equipmentId) continue;
        byKey.set(key, {
          key,
          equipmentId: set.equipmentId,
          alias: set.equipmentLabel ?? null,
          station: set.station,
          variant: set.variant,
          machineNumber: set.machineNumber,
          name:
            set.equipmentLabel ??
            `${variantName(set.station, set.variant)}${set.machineNumber ? ` #${set.machineNumber}` : ''}`,
          seat: '',
          adjustments: '',
          stepLb: null,
          stackPinsLb: [],
        });
      }
    }
    const setupOps = outbox
      .filter((op) => op.kind === 'setup' && op.status !== 'saved')
      .sort((a, b) => a.createdAt - b.createdAt);
    for (const op of setupOps) {
      const parsed = parseOperationBody(op);
      if (!parsed) continue;
      const overlay = setupRecordFromPayload(parsed.payload);
      if (!overlay) continue;
      const existing = byKey.get(overlay.key);
      byKey.set(overlay.key, {
        ...overlay,
        equipmentId: overlay.equipmentId ?? existing?.equipmentId ?? null,
        alias: overlay.alias ?? existing?.alias ?? null,
        name: existing?.name ?? overlay.name,
        lastUsedAt: overlay.lastUsedAt ?? existing?.lastUsedAt ?? null,
      });
    }
    return [...byKey.values()];
  }, [snap.setups, outbox, snapshotMatchesDraft, record?.draft]);

  const displayNow = useMemo(() => new Date(nowMs || snap.now), [nowMs, snap.now]);
  const summary = useMemo(
    () => weeklySummary(snap.weekSessions, displayNow, timeZone),
    [snap.weekSessions, displayNow, timeZone],
  );
  const todayKey = dateKeyInTimeZone(displayNow, timeZone);
  const todaySummary = summary.days.find((d) => d.day === todayKey);
  const todayMeters = todaySummary?.walkMeters ?? 0;
  const weekDaySet = useMemo(() => new Set(summary.days.map((d) => d.day)), [summary.days]);
  const missingWalkDistance = useMemo(
    () =>
      snap.weekSessions
        .filter((s) => weekDaySet.has(dateKeyInTimeZone(new Date(s.at), timeZone)))
        .reduce((n, s) => n + s.missingWalkDistance, 0),
    [snap.weekSessions, weekDaySet, timeZone],
  );

  const activeDraft = record?.draft ?? null;
  const watchMirror = useWatchMirror({ userId, draft: activeDraft });
  const stale = activeDraft ? isDraftStale(activeDraft, nowMs || activeDraft.startedAt) : false;
  const isComplete = activeDraft ? draftComplete(activeDraft) : false;
  const todayComplete = todaySummary?.full ?? false;
  const displayDate = new Intl.DateTimeFormat(locale, {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    timeZone,
  }).format(displayNow);
  const title = activeDraft
    ? t('header.activeTitle')
    : todayComplete
      ? t('header.doneTodayTitle')
      : isTrainingDay(displayNow, preferences.trainingDays)
        ? t('header.liftDayTitle')
        : preferences.walkGoalEnabled
          ? t('header.walkDayTitle')
          : t('header.optionalDayTitle');

  const unresolvedLift = outbox.some(
    (op) => op.kind === 'lift' && (op.status !== 'saved' || !op.serverId),
  );

  const showWalkFirst =
    !activeDraft &&
    preferences.walkGoalEnabled &&
    !isTrainingDay(displayNow, preferences.trainingDays);

  useEffect(() => {
    if (loading || window.location.hash !== '#walk-heading') return;
    const heading = document.getElementById('walk-heading');
    if (heading) heading.scrollIntoView({ block: 'start' });
  }, [loading, activeDraft]);

  function ensureCanWrite(): boolean {
    if (!isSignedInAccount(userId)) {
      setAccountChanged(true);
      return false;
    }
    return true;
  }

  function handleStoreError(err: unknown) {
    if (err instanceof MachineStorageError) {
      if (err.code === 'conflict' || err.code === 'lease') {
        setConflict(true);
        return;
      }
      if (err.code === 'insecure-context') {
        setStorageIssue({ code: 'insecure', fatal: false });
        return;
      }
      if (err.code === 'malformed') {
        setStorageIssue({ code: 'malformed', fatal: true });
        return;
      }
      setStorageIssue({ code: 'unavailable', fatal: false });
      return;
    }
    setFormError(t('errors.generic'));
  }

  function contextFor(
    draft: MachineDraft,
    station: StationId,
    variant: Variant,
    setups: readonly MachineSetupRecord[] = effectiveSetups,
  ) {
    const number = chosenMachineNumber(draft, station, variant);
    return {
      setup: machineSetupFor(setups, station, variant, number),
      previous: previousFor(snap.previous, station, variant, number),
    };
  }

  function currentMachine(draft: MachineDraft) {
    const station = draft.current;
    const variant = chosenVariant(draft, station);
    return { station, variant, machineNumber: chosenMachineNumber(draft, station, variant) };
  }

  async function startWorkout() {
    setFormError(null);
    if (!ensureCanWrite()) return;
    if (!hasSecureCrypto()) {
      setStorageIssue({ code: 'insecure', fatal: false });
      return;
    }
    const now = Date.now();
    const startDraft: MachineDraft = freshMachineDraft(snap, now, preferences, {
      ownerId: userId,
      generation: snap.ownerGeneration ?? 1,
      gymId: snap.gym?.id ?? null,
      gymName: snap.gym?.name,
    });
    try {
      const result = await startOrResumeDraft(userId, getTabId(), startDraft, now);
      setRecord(result.record);
      setEntry(result.record.draft.entry);
      setNotice(null);
      setConflict(false);
      setOccupiedNotice(null);
      setNowMs(now);
    } catch (err) {
      if (err instanceof MachineStorageError && err.code === 'unresolved-finish') {
        setIdleNotice(t('draft.unresolvedFinish'));
        setNowMs(Date.now());
        try {
          await refreshOutbox();
        } catch {
          // The notice still explains the guard.
        }
        return;
      }
      handleStoreError(err);
    }
  }

  async function reloadLatest() {
    try {
      const loaded = await loadDraftRecord(userId);
      setRecord(loaded);
      setEntry(loaded ? loaded.draft.entry : EMPTY_ENTRY);
      setConflict(false);
      setFormError(null);
      setNowMs(Date.now());
    } catch (err) {
      handleStoreError(err);
    }
  }

  async function resetMalformedDraft() {
    try {
      await forceClearDraft(userId);
    } catch {
      // Storage refused; the message stays.
    }
    setRecord(null);
    setEntry(EMPTY_ENTRY);
    setStorageIssue(null);
    setConflict(false);
    setNowMs(Date.now());
  }

  function onEntryChange(field: keyof Entry, value: string | boolean | null) {
    setEntry((prev) => {
      const next = { ...prev, [field]: value } as Entry;
      if (field === 'effort') {
        (next as { easy: boolean }).easy = value === true;
      }
      return next;
    });
    if (formError) setFormError(null);
  }

  async function logSet(rawLoad?: { value: string; unit: 'lb' | 'kg' }) {
    if (!record || loggingRef.current) return;
    if (!ensureCanWrite()) return;
    const draft = record.draft;
    const { station, variant, machineNumber } = currentMachine(draft);
    const validation = entryValidationError(entry);
    if (validation) {
      setFormError(
        validation === 'weight' ? t('workout.validationWeight') : t('workout.validationReps'),
      );
      return;
    }
    const parsed = parseEntry(entry);
    if (!parsed) return;
    // Explicit optional effort: new entries carry it; legacy entries without
    // an effort field only count as easy when the old confirmation was true.
    const effort: boolean | null =
      entry.effort !== undefined ? entry.effort : entry.easy ? true : null;
    const now = Date.now();
    if (isDraftStale(draft, now) || !canLogAt(draft, now)) {
      setFormError(t('draft.olderThanDay'));
      setNowMs(now);
      return;
    }
    if (!hasSecureCrypto()) {
      setStorageIssue({ code: 'insecure', fatal: false });
      return;
    }
    loggingRef.current = true;
    setLogging(true);
    setFormError(null);
    try {
      const localId = newOperationId();
      const identityUnknown = draft.unknownStations?.[station] === true;
      const setupIdentity = effectiveSetups.find(
        (item) => item.key === machineKey(station, variant, machineNumber),
      );
      const equipmentId = identityUnknown ? null : (setupIdentity?.equipmentId ?? null);
      const equipmentLabel = identityUnknown
        ? 'Unidentified machine'
        : (setupIdentity?.alias ?? setupIdentity?.name ?? variantName(station, variant));
      const gymIdForSet = draft.gymId ?? snap.gym?.id ?? null;
      const setIdentity = {
        equipmentId,
        equipmentLabel,
        gymId: gymIdForSet,
        ...(rawLoad ? { load: rawLoad } : {}),
      };
      const provisional = machineReducer(draft, {
        type: 'LOG_SET',
        station,
        variant,
        machineNumber,
        lb: parsed.lb,
        reps: parsed.reps,
        easy: effort === true,
        effort,
        ...setIdentity,
        at: now,
        localId,
        nextEntry: null,
      });
      const stationComplete = stationSetsOf(provisional, station).length >= 2;
      let nextEntry: Entry | null = null;
      if (stationComplete && !draftComplete(provisional)) {
        const nextStation = provisional.current;
        const nextVariant = chosenVariant(provisional, nextStation);
        nextEntry = prefillEntry(
          provisional,
          nextStation,
          nextVariant,
          contextFor(provisional, nextStation, nextVariant),
        );
      }
      const nextDraft = stationComplete
        ? machineReducer(draft, {
            type: 'LOG_SET',
            station,
            variant,
            machineNumber,
            lb: parsed.lb,
            reps: parsed.reps,
            easy: effort === true,
            effort,
            ...setIdentity,
            at: now,
            localId,
            nextEntry,
          })
        : provisional;
      const nextRecord = await mutateDraft(
        userId,
        getTabId(),
        record.revision,
        () => nextDraft,
        now,
      );
      if (!mountedRef.current) return;
      const done = draftComplete(nextRecord.draft);
      if (nextRecord.draft.current !== station || done) {
        pendingHeading.current = {
          record: nextRecord,
          id: done
            ? 'review-heading'
            : nextRecord.draft.restEndsAt != null
              ? 'rest-heading'
              : 'station-heading',
        };
      }
      setRecord(nextRecord);
      setEntry(nextRecord.draft.entry);
      setNotice(null);
      setConflict(false);
      setOccupiedNotice(null);
      setDeferSnapshot(null);
      setNowMs(now);
    } catch (err) {
      handleStoreError(err);
    } finally {
      loggingRef.current = false;
      if (mountedRef.current) setLogging(false);
    }
  }

  // Revision- and lease-safe correction of one unsubmitted set. The original
  // displayed values guard against a stale row; the reducer changes only
  // lb/reps/effort and preserves order, current station, typed entry and the
  // absolute rest deadline. Conflicts never overwrite: the sheet tells the
  // user to reload the latest and retry.
  async function editSet(input: SetCorrectionInput): Promise<SetCorrectionResult> {
    if (!record) return 'error';
    if (!ensureCanWrite()) return 'error';
    const current = record.draft.sets.find((set) => set.localId === input.localId);
    if (!current) return 'stale';
    const currentEffort =
      current.effort !== undefined ? current.effort : current.easy === true ? true : null;
    if (
      current.lb !== input.original.lb ||
      current.reps !== input.original.reps ||
      currentEffort !== input.original.effort
    ) {
      return 'stale';
    }
    if (current.lb === input.lb && current.reps === input.reps && currentEffort === input.effort) {
      return 'noop';
    }
    try {
      const nextRecord = await mutateDraft(
        userId,
        getTabId(),
        record.revision,
        (draft) =>
          machineReducer(draft, {
            type: 'EDIT_SET',
            localId: input.localId,
            lb: input.lb,
            reps: input.reps,
            easy: input.effort === true,
            effort: input.effort,
          }),
        Date.now(),
      );
      if (nextRecord === record) {
        return nextRecord.draft.sets.some((set) => set.localId === input.localId)
          ? 'noop'
          : 'stale';
      }
      setRecord(nextRecord);
      setConflict(false);
      setFormError(null);
      return 'ok';
    } catch (err) {
      if (err instanceof MachineStorageError && err.code === 'conflict') {
        setConflict(true);
        return 'conflict';
      }
      if (err instanceof MachineStorageError && err.code === 'lease') {
        setConflict(true);
        return 'conflict';
      }
      handleStoreError(err);
      return 'error';
    }
  }

  async function undoLast() {
    if (!record || undoRef.current) return;
    if (!ensureCanWrite()) return;
    const last = record.draft.sets.at(-1);
    if (!last) return;
    undoRef.current = true;
    try {
      const now = Date.now();
      const nextRecord = await mutateDraft(
        userId,
        getTabId(),
        record.revision,
        (draft) => machineReducer(draft, { type: 'UNDO_LAST', localId: last.localId }),
        now,
      );
      setRecord(nextRecord);
      setEntry(nextRecord.draft.entry);
      setFormError(null);
      setOccupiedNotice(null);
      setDeferSnapshot(null);
      setConflict(false);
      setNowMs(now);
    } catch (err) {
      handleStoreError(err);
    } finally {
      undoRef.current = false;
    }
  }

  async function extendRest() {
    if (!record) return;
    if (!ensureCanWrite()) return;
    const now = Date.now();
    try {
      const nextRecord = await mutateDraft(
        userId,
        getTabId(),
        record.revision,
        (draft) => machineReducer(draft, { type: 'EXTEND_REST', now }),
        now,
      );
      setRecord(nextRecord);
    } catch (err) {
      handleStoreError(err);
    }
  }

  async function skipRest() {
    if (!record) return;
    if (!ensureCanWrite()) return;
    try {
      const nextRecord = await mutateDraft(
        userId,
        getTabId(),
        record.revision,
        (draft) => machineReducer(draft, { type: 'SKIP_REST' }),
        Date.now(),
      );
      pendingHeading.current = { record: nextRecord, id: 'station-heading' };
      setRecord(nextRecord);
      setNowMs(Date.now());
    } catch (err) {
      handleStoreError(err);
    }
  }

  async function selectStation(station: StationId) {
    if (!record) return;
    if (!ensureCanWrite()) return;
    const draft = record.draft;
    if (stationSetsOf(draft, station).length >= 2) return;
    const variant = chosenVariant(draft, station);
    const nextEntry = prefillEntry(draft, station, variant, contextFor(draft, station, variant));
    try {
      const nextRecord = await mutateDraft(
        userId,
        getTabId(),
        record.revision,
        (current) => machineReducer(current, { type: 'SELECT_STATION', station, entry: nextEntry }),
        Date.now(),
      );
      pendingHeading.current = { record: nextRecord, id: 'station-heading' };
      setRecord(nextRecord);
      setEntry(nextEntry);
      setOccupiedNotice(null);
      setDeferSnapshot(null);
      setConflict(false);
      setFormError(null);
    } catch (err) {
      handleStoreError(err);
    }
  }

  async function chooseUnknownMachine() {
    if (!record || currentStationSets > 0) return;
    if (!ensureCanWrite()) return;
    try {
      const nextRecord = await mutateDraft(
        userId,
        getTabId(),
        record.revision,
        (d) =>
          machineReducer(d, {
            type: 'SET_UNKNOWN',
            station: currentStation,
            unknown: true,
            entry: { lb: '', reps: '10', easy: false, effort: null },
          }),
        Date.now(),
      );
      setRecord(nextRecord);
      setEntry(nextRecord.draft.entry);
      setDetailsOpen(false);
    } catch (err) {
      handleStoreError(err);
    }
  }

  async function selectVariant(variant: Variant) {
    if (!record) return;
    if (!ensureCanWrite()) return;
    const draft = record.draft;
    const station = draft.current;
    if (stationSetsOf(draft, station).length > 0) return;
    if (chosenVariant(draft, station) === variant) return;
    const nextEntry = prefillEntry(draft, station, variant, contextFor(draft, station, variant));
    try {
      const nextRecord = await mutateDraft(
        userId,
        getTabId(),
        record.revision,
        (d) => machineReducer(d, { type: 'SWAP_VARIANT', station, variant, entry: nextEntry }),
        Date.now(),
      );
      setRecord(nextRecord);
      setEntry(nextEntry);
      setFormError(null);
      setConflict(false);
      setDeferSnapshot(null);
    } catch (err) {
      handleStoreError(err);
    }
  }

  async function swapVariant() {
    if (!record) return;
    const current = chosenVariant(record.draft, record.draft.current);
    await selectVariant(current === 'standard' ? 'alternative' : 'standard');
  }

  async function moveToEnd() {
    if (!record) return;
    if (!ensureCanWrite()) return;
    const draft = record.draft;
    const station = draft.current;
    const name = variantName(station, chosenVariant(draft, station));
    const newOrder = [...draft.order.filter((s) => s !== station), station];
    const counts = stationCounts(draft.sets);
    let nextStation: StationId | null = null;
    for (const candidate of newOrder) {
      if (candidate !== station && (counts[candidate] ?? 0) < 2) {
        nextStation = candidate;
        break;
      }
    }
    const nextEntry = nextStation
      ? prefillEntry(
          draft,
          nextStation,
          chosenVariant(draft, nextStation),
          contextFor(draft, nextStation, chosenVariant(draft, nextStation)),
        )
      : null;
    const before = {
      name,
      order: [...draft.order],
      current: draft.current,
      entry: (draft.entryStation === draft.current ? draft.entry : entry) as Entry,
    };
    try {
      const nextRecord = await mutateDraft(
        userId,
        getTabId(),
        record.revision,
        (d) => machineReducer(d, { type: 'MOVE_TO_END', station, nextEntry }),
        Date.now(),
      );
      if (nextRecord.draft === draft) return;
      setRecord(nextRecord);
      if (nextEntry) setEntry(nextEntry);
      setOccupiedNotice(null);
      setDeferSnapshot(before);
      setConflict(false);
      setFormError(null);
    } catch (err) {
      handleStoreError(err);
    }
  }

  async function undoDefer() {
    if (!record || !deferSnapshot) return;
    if (!ensureCanWrite()) return;
    try {
      const nextRecord = await mutateDraft(
        userId,
        getTabId(),
        record.revision,
        (d) =>
          machineReducer(d, {
            type: 'RESTORE_ORDER',
            order: deferSnapshot.order,
            current: deferSnapshot.current,
            entry: deferSnapshot.entry,
          }),
        Date.now(),
      );
      setRecord(nextRecord);
      setEntry(nextRecord.draft.entry);
      setDeferSnapshot(null);
      setOccupiedNotice(null);
      setConflict(false);
      setFormError(null);
    } catch (err) {
      handleStoreError(err);
    }
  }

  async function switchMachine(
    machineNumber: string,
  ): Promise<'ok' | 'invalid' | 'conflict' | 'error'> {
    if (!record) return 'error';
    if (!ensureCanWrite()) return 'conflict';
    if (!machineNumberPattern(machineNumber)) return 'invalid';
    const draft = record.draft;
    const { station, variant } = currentMachine(draft);
    if (stationSetsOf(draft, station).length > 0) return 'conflict';
    // Explicit selection leaves unknown mode even if this is the last-used number.
    const target = machineSetupFor(effectiveSetups, station, variant, machineNumber);
    const nextEntry = prefillEntry(
      machineReducer(draft, { type: 'SET_MACHINE', station, machineNumber, entry: draft.entry }),
      station,
      variant,
      {
        setup: target,
        previous:
          target?.equipmentId && snapshotMatchesDraft
            ? previousFor(snap.previous, station, variant, machineNumber)
            : null,
      },
    );
    try {
      const nextRecord = await mutateDraft(
        userId,
        getTabId(),
        record.revision,
        (d) =>
          machineReducer(d, {
            type: 'SET_MACHINE',
            station,
            machineNumber,
            entry: nextEntry,
          }),
        Date.now(),
      );
      setRecord(nextRecord);
      setEntry(nextEntry);
      setFormError(null);
      setConflict(false);
      setDeferSnapshot(null);
      return 'ok';
    } catch (err) {
      if (err instanceof MachineStorageError) {
        handleStoreError(err);
        if (err.code === 'conflict' || err.code === 'lease') return 'conflict';
      }
      return 'error';
    }
  }

  async function saveSetup(
    values: SetupFormValues,
  ): Promise<'ok' | 'invalid' | 'conflict' | 'error'> {
    if (!record) return 'error';
    if (!ensureCanWrite()) return 'conflict';
    if (!machineNumberPattern(values.machineNumber)) return 'invalid';
    const draft = record.draft;
    const { station, variant } = currentMachine(draft);
    if (
      values.machineNumber !== chosenMachineNumber(draft, station, variant) &&
      stationSetsOf(draft, station).length === 0
    ) {
      // Switch to the chosen physical unit first, then still save the seat,
      // notes and pin setup the user entered in the same Details sheet. Before
      // Phase 4 this returned after switching and silently discarded them.
      const switched = await switchMachine(values.machineNumber);
      if (switched !== 'ok') return switched;
    }
    if (!hasSecureCrypto()) {
      setStorageIssue({ code: 'insecure', fatal: false });
      return 'error';
    }
    const now = Date.now();
    const opId = newOperationId();
    const draftGymId = draft.gymId ?? snap.gym?.id ?? null;
    const latestRecord = await loadDraftRecord(userId);
    const latestDraft = latestRecord?.draft ?? draft;
    const latestMachine = currentMachine(latestDraft);
    const setupStation = latestMachine.station;
    const currentStationVariant = latestMachine.variant;
    const targetSetup =
      machineSetupFor(effectiveSetups, setupStation, currentStationVariant, values.machineNumber) ??
      (latestDraft.version === 2 &&
      setupStation === station &&
      currentStationVariant === variant &&
      values.machineNumber === chosenMachineNumber(draft, station, variant)
        ? currentSetup
        : null);
    const targetEquipmentId =
      targetSetup?.equipmentId ?? (draftGymId ? newOperationId() : undefined);
    const body = buildSetupOperationBody({
      id: opId,
      station: setupStation,
      variant: currentStationVariant,
      machineNumber: values.machineNumber,
      alias: values.alias.trim().slice(0, 60),
      seat: values.seat,
      adjustments: values.adjustments,
      stepLb: values.stepLb,
      stackPinsLb: values.stackPinsLb,
      ...(draftGymId
        ? {
            gymId: draftGymId,
            equipmentId: targetEquipmentId ?? null,
            generation: latestDraft.ownerContext?.generation ?? snap.ownerGeneration ?? 1,
          }
        : {}),
    });
    try {
      await enqueueOperation(userId, opId, 'setup', body, now);
      await refreshOutbox();
      if (latestDraft.unknownStations?.[setupStation] === true && latestRecord) {
        const cleared = await mutateDraft(
          userId,
          getTabId(),
          latestRecord.revision,
          (d) =>
            machineReducer(d, {
              type: 'SET_UNKNOWN',
              station: setupStation,
              unknown: false,
              entry: d.entry,
            }),
          now,
        );
        setRecord(cleared);
        setEntry(cleared.draft.entry);
      }
      setNotice(t('setup.queued'));
      void runFlush();
      return 'ok';
    } catch (err) {
      if (err instanceof MachineStorageError) {
        handleStoreError(err);
        if (err.code === 'conflict' || err.code === 'lease') return 'conflict';
      }
      return 'error';
    }
  }

  function photoTarget(): { station: StationId; variant: Variant; machineNumber: string } | null {
    if (!record) return null;
    return currentMachine(record.draft);
  }

  async function pickPhoto(file: File): Promise<PhotoActionResult> {
    if (!ensureCanWrite()) return 'insecure';
    const target = photoTarget();
    if (!target) return 'storage';
    try {
      const blob = await resizePhotoBlob(file, 0);
      await putMachinePhoto(
        userId,
        target.station,
        target.variant,
        target.machineNumber,
        blob,
        Date.now(),
      );
      await refreshPhotos();
      return 'ok';
    } catch (err) {
      if (err instanceof MachinePhotoError) {
        return err.code === 'decode' ? 'decode' : 'storage';
      }
      return 'storage';
    }
  }

  async function rotatePhoto(): Promise<PhotoActionResult> {
    if (!ensureCanWrite()) return 'insecure';
    const target = photoTarget();
    if (!target) return 'storage';
    try {
      const existing = await getMachinePhoto(
        userId,
        target.station,
        target.variant,
        target.machineNumber,
      );
      if (!existing) return 'storage';
      const blob = await rotatePhotoBlob(await photoBlobOf(existing));
      await putMachinePhoto(
        userId,
        target.station,
        target.variant,
        target.machineNumber,
        blob,
        Date.now(),
      );
      await refreshPhotos();
      return 'ok';
    } catch (err) {
      if (err instanceof MachinePhotoError) {
        return err.code === 'decode' ? 'decode' : 'storage';
      }
      return 'storage';
    }
  }

  async function removePhoto(): Promise<PhotoActionResult> {
    if (!ensureCanWrite()) return 'insecure';
    const target = photoTarget();
    if (!target) return 'storage';
    try {
      await deleteMachinePhoto(userId, target.station, target.variant, target.machineNumber);
      await refreshPhotos();
      return 'ok';
    } catch {
      return 'storage';
    }
  }

  async function addWalk(miles: number, minutes: number, at: number): Promise<string | null> {
    if (!ensureCanWrite()) return t('draft.accountChanged');
    if (!hasSecureCrypto()) {
      setStorageIssue({ code: 'insecure', fatal: false });
      return t('draft.insecureContext');
    }
    const now = Date.now();
    const opId = newOperationId();
    const entryDate = localDateInputValue(at);
    const todayDate = localDateInputValue(now);
    let timeZone = 'UTC';
    try {
      timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    } catch {
      timeZone = 'UTC';
    }
    const currentDraft = record?.draft ?? null;
    const { body } = buildWalkOperation({
      miles,
      minutes,
      at,
      id: opId,
      localDate: entryDate,
      timeZone,
      datePrecision: entryDate === todayDate ? 'interval' : 'date-only',
      generation: currentDraft?.ownerContext?.generation ?? snap.ownerGeneration ?? 1,
    });
    try {
      await enqueueOperation(userId, opId, 'walk', body, now);
      await refreshOutbox();
      setNotice(t('walk.queued'));
      void runFlush();
      return null;
    } catch (err) {
      handleStoreError(err);
      return t('errors.generic');
    }
  }

  function requestFinish() {
    if (!record) return;
    if (draftComplete(record.draft)) void commitFinish();
    else setConfirmPartialOpen(true);
  }

  async function commitFinish() {
    if (!record || finishingRef.current) return;
    if (!ensureCanWrite()) return;
    const draft = record.draft;
    if (draft.sets.length === 0) return;
    finishingRef.current = true;
    setFinishing(true);
    try {
      const body = buildLiftOperationBody(
        draft.id,
        draft.sets.map((set) => ({
          station: set.station,
          variant: set.variant,
          machineNumber: set.machineNumber,
          lb: set.lb,
          reps: set.reps,
          easy: set.effort !== undefined ? set.effort : set.easy === true ? true : null,
          ...(set.effort !== undefined ? { effort: set.effort } : {}),
          ...(draft.version === 2
            ? {
                equipmentId: set.equipmentId ?? null,
                ...(set.equipmentLabel ? { equipmentLabel: set.equipmentLabel } : {}),
                ...(set.load ? { load: set.load } : {}),
              }
            : {}),
          at: set.at,
        })),
        draft.version === 2
          ? {
              version: 2,
              gymId: draft.gymId ?? null,
              generation: draft.ownerContext?.generation ?? 1,
            }
          : undefined,
      );
      const op = await finishDraft(userId, getTabId(), record.revision, draft.id, body, Date.now());
      setRecord(null);
      setEntry(EMPTY_ENTRY);
      setConfirmPartialOpen(false);
      setOccupiedNotice(null);
      setDeferSnapshot(null);
      setFormError(null);
      setConflict(false);
      setNowMs(Date.now());
      await refreshOutbox();
      if (op.status === 'saved') {
        markMachineJustSaved('lift');
        setNotice(t('status.saved'));
      } else {
        // The queued/syncing banner above shows the distinct outbox state.
        setNotice(null);
        void runFlush();
      }
      // Phase 5 consolidation: finishing online returns to the single Today
      // agenda (which shows confirmed vs pending finish and receipt recovery).
      // When offline, keep the already-loaded local shell so the queued copy
      // stays visible; the generic offline page is not loaded over a live draft.
      if (typeof navigator === 'undefined' || navigator.onLine) router.replace('/');
    } catch (err) {
      handleStoreError(err);
    } finally {
      finishingRef.current = false;
      if (mountedRef.current) setFinishing(false);
    }
  }

  async function discardCurrentDraft() {
    if (!record) return;
    if (!ensureCanWrite()) return;
    try {
      await discardDraft(userId, getTabId(), record.revision, Date.now());
      setRecord(null);
      setEntry(EMPTY_ENTRY);
      setDiscardDraftOpen(false);
      setConfirmPartialOpen(false);
      setOccupiedNotice(null);
      setDeferSnapshot(null);
      setFormError(null);
      setNowMs(Date.now());
    } catch (err) {
      setDiscardDraftOpen(false);
      handleStoreError(err);
    }
  }

  async function checkReceipt(op: MachineOutboxRecord) {
    if (!ensureCanWrite()) return;
    setReceipts((prev) => ({ ...prev, [op.key]: { status: 'checking' } }));
    const outcome = await reconcileOperationReceipt({
      op,
      userId,
      messages: {
        reviewHelp: syncT('reviewHelp'),
        staleHelp: syncT('staleGenerationHelp'),
        conflictHelp: syncT('conflictHelp'),
      },
    });
    setReceipts((prev) => ({ ...prev, [op.key]: outcome.ui }));
    if (outcome.refresh) {
      await refreshOutbox();
      router.refresh();
    }
    if (outcome.notice === 'saved') setNotice(t('status.saved'));
    if (outcome.notice === 'legacy') setNotice(syncT('receiptLegacyConfirmed'));
  }

  async function confirmFromReceipt(op: MachineOutboxRecord, sessionId: string) {
    await confirmOutboxOp(userId, op.opId, sessionId, Date.now());
    await refreshOutbox();
    router.refresh();
  }

  async function retryOperation(op: MachineOutboxRecord) {
    setReceipts((prev) => {
      const next = { ...prev };
      delete next[op.key];
      return next;
    });
    await retryOutboxOp(userId, op.opId, Date.now());
    await refreshOutbox();
    void runFlush();
  }

  async function discardOperation(op: MachineOutboxRecord) {
    await discardOutboxOp(userId, op.opId);
    setReceipts((prev) => {
      const next = { ...prev };
      delete next[op.key];
      return next;
    });
    await refreshOutbox();
  }

  const canDefer = activeDraft
    ? activeDraft.order.some(
        (id) => id !== activeDraft.current && stationSetsOf(activeDraft, id).length < 2,
      )
    : false;
  const restStation = activeDraft?.current ?? null;
  const restVariant =
    activeDraft && restStation ? chosenVariant(activeDraft, restStation) : 'standard';
  const restMachineNumber =
    activeDraft && restStation ? chosenMachineNumber(activeDraft, restStation, restVariant) : '';
  const restUnknown = Boolean(restStation && activeDraft?.unknownStations?.[restStation]);
  const restSetup =
    activeDraft && restStation && !restUnknown
      ? machineSetupFor(effectiveSetups, restStation, restVariant, restMachineNumber)
      : null;
  const restSetupText = restSetup
    ? [
        restSetup.seat ? t('setup.seatValue', { value: restSetup.seat }) : '',
        restSetup.adjustments,
        restMachineNumber ? t('setup.machineValue', { value: restMachineNumber }) : '',
      ]
        .filter(Boolean)
        .join(' · ')
    : '';
  const restSetNumber =
    activeDraft && restStation ? stationSetsOf(activeDraft, restStation).length + 1 : 1;
  const restName = restStation ? variantName(restStation, restVariant) : '';
  const storageErrorMessage =
    storageIssue?.code === 'malformed'
      ? t('draft.storageMalformed')
      : storageIssue?.code === 'insecure'
        ? t('draft.insecureContext')
        : storageIssue?.code === 'unavailable'
          ? t('draft.storageUnavailable')
          : '';

  const setCount = activeDraft?.sets.length ?? 0;
  // A draft freezes its display unit at creation; old drafts default to lb.
  const activeWeightUnit = activeDraft?.plan?.weightUnit ?? 'LB';
  const currentStation = activeDraft?.current ?? STATION_IDS[0]!;
  const currentVariant = activeDraft ? chosenVariant(activeDraft, currentStation) : 'standard';
  const currentMachineNumber = activeDraft
    ? chosenMachineNumber(activeDraft, currentStation, currentVariant)
    : '';
  const currentSetup = activeDraft
    ? machineSetupFor(effectiveSetups, currentStation, currentVariant, currentMachineNumber)
    : null;
  const currentIdentityUnknown = Boolean(activeDraft?.unknownStations?.[currentStation]);
  const currentEquipmentId = currentIdentityUnknown ? null : (currentSetup?.equipmentId ?? null);
  const currentEquipmentLabel = currentIdentityUnknown
    ? null
    : (currentSetup?.alias ?? currentSetup?.name ?? null);
  const currentPrevious =
    activeDraft && snapshotMatchesDraft
      ? previousFor(snap.previous, currentStation, currentVariant, currentMachineNumber)
      : null;
  const currentPhotoUrl = activeDraft
    ? (photoUrls[photoKey(userId, currentStation, currentVariant, currentMachineNumber)] ?? null)
    : null;
  const hasRest = Boolean(activeDraft && !isComplete && !stale && activeDraft.restEndsAt != null);
  const currentStationSets = activeDraft ? stationSetsOf(activeDraft, currentStation).length : 0;
  const busy = logging || finishing || conflict;

  // Keep the session header sticky only while it is a small share of the
  // visible viewport. At 320px/200% or short landscape it becomes static so
  // the station and Log button never lose half the screen; no actions are hidden.
  useEffect(() => {
    if (!activeDraft) {
      setHeaderStatic(false);
      return;
    }
    const el = headerRef.current;
    if (!el) return;
    const measure = () => {
      const height = el.getBoundingClientRect().height;
      const viewport = window.visualViewport?.height ?? window.innerHeight;
      const next = height > viewport * 0.24 || window.innerWidth < 360 || viewport < 500;
      setHeaderStatic((prev) => (prev === next ? prev : next));
    };
    measure();
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    observer?.observe(el);
    window.addEventListener('resize', measure);
    window.visualViewport?.addEventListener('resize', measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', measure);
      window.visualViewport?.removeEventListener('resize', measure);
    };
  }, [activeDraft, setCount, loading]);

  const alerts = (
    <>
      {accountChanged && (
        <p role="alert" className={styles.alert}>
          {t('draft.accountChanged')}
        </p>
      )}
      {conflict && (
        <div role="alert" className={styles.alert}>
          <p>{t('draft.anotherTabChanged')}</p>
          <button
            type="button"
            className={styles.secondaryButton}
            onClick={() => void reloadLatest()}
          >
            {t('draft.reloadLatest')}
          </button>
        </div>
      )}
      {storageIssue && (
        <div role="alert" className={styles.alert}>
          <p>{storageErrorMessage}</p>
          {storageIssue.fatal && storageIssue.code === 'malformed' && (
            <button
              type="button"
              className={styles.secondaryButton}
              onClick={() => void resetMalformedDraft()}
            >
              {t('draft.staleDiscard')}
            </button>
          )}
        </div>
      )}
    </>
  );

  const activeFooter = (restMode: boolean) =>
    activeDraft && !isComplete && !stale ? (
      <div className="grid gap-2">
        <div
          className={restMode ? 'grid gap-2' : 'grid grid-cols-1 gap-2.5 min-[360px]:grid-cols-2'}
        >
          <button
            type="button"
            className="inline-flex min-h-12 items-center justify-center rounded-xl border border-border bg-card px-3 text-sm font-semibold hover:bg-secondary disabled:opacity-50"
            onClick={() => setRecordedOpen(true)}
            disabled={finishing}
          >
            {s('recordedSets', { count: setCount })}
          </button>
          {!restMode && setCount > 0 ? (
            <button
              type="button"
              className="inline-flex min-h-12 items-center justify-center rounded-xl border border-border bg-card px-3 text-sm font-semibold hover:bg-secondary disabled:opacity-50"
              onClick={requestFinish}
              disabled={logging || finishing}
            >
              {s('finishEarly')}
            </button>
          ) : null}
        </div>
        {!restMode && setCount > 0 && (
          <button
            type="button"
            className="inline-flex min-h-11 items-center justify-center self-start rounded-lg px-2 text-sm font-semibold text-muted-foreground underline decoration-border decoration-2 underline-offset-4 hover:text-foreground disabled:opacity-50"
            onClick={() => void undoLast()}
            disabled={logging || finishing}
          >
            {s('undoLast')}
          </button>
        )}
      </div>
    ) : null;

  const rail = (
    <div
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={16}
      aria-valuenow={setCount}
      aria-label={s('setsCount', { done: setCount })}
      className="mx-auto flex w-full max-w-2xl gap-1 px-4 pb-2 sm:px-6"
    >
      {Array.from({ length: 16 }, (_, index) => (
        <span
          key={index}
          aria-hidden="true"
          className={[
            'h-1.5 flex-1 rounded-sm',
            index < setCount
              ? 'bg-primary'
              : index === setCount
                ? 'bg-[hsl(var(--signal))]'
                : 'bg-border',
          ].join(' ')}
        />
      ))}
    </div>
  );

  const staleCard =
    activeDraft && stale ? (
      <section
        className="grid gap-3 rounded-2xl border border-border bg-card p-4 sm:p-5"
        aria-labelledby="stale-heading"
      >
        <h2
          id="stale-heading"
          tabIndex={-1}
          className="font-display text-2xl font-bold tracking-tight"
        >
          {t('draft.staleTitle', {
            date: new Intl.DateTimeFormat(locale, {
              month: 'short',
              day: 'numeric',
              year: 'numeric',
              timeZone,
            }).format(new Date(activeDraft.startedAt)),
          })}
        </h2>
        <p className="text-sm text-muted-foreground">{t('draft.staleBody')}</p>
        <div className="grid gap-2 sm:grid-cols-2">
          {activeDraft.sets.length > 0 && (
            <button
              type="button"
              className="rn-primary w-full"
              onClick={requestFinish}
              disabled={finishing}
            >
              {t('draft.staleFinish')}
            </button>
          )}
          <button
            type="button"
            className="rn-button min-h-12 rounded-xl px-4 text-sm font-semibold disabled:opacity-50"
            onClick={() => setDiscardDraftOpen(true)}
            disabled={finishing}
          >
            {t('draft.staleDiscard')}
          </button>
        </div>
      </section>
    ) : null;

  return (
    <div className="flex min-h-screen min-w-0 flex-1 flex-col">
      {activeDraft ? (
        <header
          ref={headerRef}
          className={`${headerStatic ? 'relative' : 'sticky top-0'} z-30 border-b border-border bg-background/95 pt-[env(safe-area-inset-top,0px)] backdrop-blur ${styles.activeHeader}`}
        >
          <div className="mx-auto flex w-full max-w-2xl flex-wrap items-center justify-between gap-2 px-4 py-2 sm:px-6">
            <Link href="/" className="rn-button min-h-11 rounded-xl px-4 text-sm font-semibold">
              {s('exit')}
            </Link>
            <p className="rn-label mx-auto text-center" aria-live="polite">
              {accountChanged ? '—' : s('setsCount', { done: setCount })}
            </p>
            <button
              type="button"
              className="rn-button min-h-11 rounded-xl px-4 text-sm font-semibold disabled:opacity-50"
              onClick={() => setPlanOpen(true)}
              disabled={stale}
            >
              {s('plan')}
            </button>
          </div>
          {rail}
        </header>
      ) : (
        <>
          <header className="sticky top-0 z-30 border-b border-border bg-background/95 px-4 py-2 backdrop-blur lg:hidden">
            <div className="mx-auto flex w-full max-w-2xl items-center justify-between gap-2">
              <RepnotchLogo href="/" linkLabel="Repnotch" />
              <Link
                href="/"
                className="inline-flex min-h-11 items-center rounded-xl border border-border px-3 text-sm font-semibold hover:bg-secondary"
              >
                {s('exit')}
              </Link>
            </div>
          </header>
          <div className="mx-auto hidden w-full max-w-2xl px-4 pt-5 sm:px-6 lg:block">
            <Link
              href="/"
              className="inline-flex min-h-11 items-center text-sm font-semibold underline underline-offset-4"
            >
              ← {s('exit')}
            </Link>
          </div>
        </>
      )}

      <main className="mx-auto flex w-full min-w-0 max-w-2xl flex-1 flex-col gap-4 px-4 pb-8 pt-4 sm:px-6 sm:pt-6">
        {loading ? (
          <p role="status" className={styles.loading}>
            {t('draft.opening')}
          </p>
        ) : accountChanged ? (
          <section
            className="grid gap-3 rounded-2xl border border-border bg-card p-4 sm:p-5"
            aria-labelledby="account-changed-heading"
          >
            <h2
              id="account-changed-heading"
              className="font-display text-2xl font-bold tracking-tight"
            >
              {t('draft.accountChanged')}
            </h2>
            <Link
              href="/login"
              className="inline-flex min-h-12 items-center justify-center rounded-xl bg-primary px-4 text-sm font-bold text-primary-foreground"
            >
              {t('draft.signInAgain')}
            </Link>
          </section>
        ) : activeDraft ? (
          <>
            <SyncStatusBar
              ops={outbox}
              notice={notice}
              online={online}
              onOpenDetails={() => setSyncOpen(true)}
            />
            {alerts}
            {deferSnapshot && !stale ? (
              <div role="status" className={styles.deferNotice}>
                <p>{t('workout.movedToEnd', { name: deferSnapshot.name })}</p>
                <button
                  type="button"
                  className={styles.inlineButton}
                  onClick={() => void undoDefer()}
                  disabled={busy}
                >
                  {t('workout.undoDefer')}
                </button>
              </div>
            ) : null}
            {staleCard}
            {!stale && isComplete ? (
              <ReviewCard
                draft={activeDraft}
                headingRef={headingRef}
                busy={finishing}
                weightUnit={activeWeightUnit}
                onUndo={() => void undoLast()}
                onFinish={requestFinish}
              />
            ) : !stale && hasRest ? (
              <>
                <RestTimer
                  endsAt={activeDraft.restEndsAt!}
                  nextName={restName}
                  nextSetNumber={restSetNumber}
                  nextSetupText={restSetupText}
                  nextStation={restUnknown ? undefined : (restStation ?? undefined)}
                  nextVariant={restVariant}
                  onExtend={() => void extendRest()}
                  onReturn={() => void skipRest()}
                  disabled={busy}
                />
                {activeFooter(true)}
              </>
            ) : !stale ? (
              <>
                <StationCard
                  key={`${currentStation}:${currentVariant}:${currentMachineNumber}:${currentIdentityUnknown}`}
                  draft={activeDraft}
                  station={currentStation}
                  variant={currentVariant}
                  machineNumber={currentIdentityUnknown ? '' : currentMachineNumber}
                  setup={currentIdentityUnknown ? null : currentSetup}
                  previous={
                    currentIdentityUnknown || !currentSetup?.equipmentId ? null : currentPrevious
                  }
                  photoUrl={currentIdentityUnknown ? null : currentPhotoUrl}
                  artUrl={
                    currentIdentityUnknown
                      ? null
                      : `/repnotch/machines/${currentStation}-${currentVariant}.svg`
                  }
                  entry={entry}
                  formError={formError}
                  logging={logging}
                  disabled={finishing || conflict}
                  canDefer={canDefer}
                  weightUnit={activeWeightUnit}
                  gymName={activeDraft.gymName ?? snap.gym?.name ?? ''}
                  equipmentLabel={currentEquipmentLabel}
                  equipmentId={currentEquipmentId}
                  unknown={currentIdentityUnknown}
                  onUseUnknown={() => void chooseUnknownMachine()}
                  headingRef={headingRef}
                  onEntryChange={onEntryChange}
                  onLog={(typed) => void logSet(typed)}
                  onSwap={() => void swapVariant()}
                  onMoveToEnd={() => void moveToEnd()}
                  onOpenDetails={() => setDetailsOpen(true)}
                />
                {activeFooter(false)}
              </>
            ) : null}
          </>
        ) : (
          <div className="grid gap-5">
            <SyncStatusBar
              ops={outbox}
              notice={notice}
              online={online}
              onOpenDetails={() => setSyncOpen(true)}
            />
            {alerts}
            {idleNotice && (
              <p role="alert" className="text-sm font-semibold text-[hsl(var(--accent-text))]">
                {idleNotice}
              </p>
            )}
            <header className="grid gap-1.5">
              <p className="rn-label">{displayDate}</p>
              <h1 className="font-display text-[2rem] leading-[1.06] tracking-tight sm:text-[2.5rem]">
                {title}
              </h1>
            </header>
            {showWalkFirst && (
              <WalkCard
                todayMeters={todayMeters}
                missingDistanceCount={missingWalkDistance}
                goalEnabled={preferences.walkGoalEnabled}
                goalMeters={preferences.walkGoalMeters}
                disabled={accountChanged}
                onAddWalk={addWalk}
                onImported={() => {
                  router.refresh();
                  setNotice(t('health.imported'));
                }}
              />
            )}
            <section
              className="overflow-hidden rounded-[20px] border border-border bg-card"
              aria-labelledby="plan-heading"
            >
              <EquipmentArt
                id="editorial-gym"
                className="h-[132px] w-full object-cover sm:h-[150px]"
              />
              <div className="grid gap-3 p-4 sm:p-5">
                <h2
                  id="plan-heading"
                  className="font-display text-[1.5rem] font-bold tracking-tight"
                >
                  {t('header.todayLabel')}
                </h2>
                {todayComplete ? (
                  <p className={styles.hint}>{t('plan.completeToday')}</p>
                ) : (
                  <p className={styles.hint}>
                    {isTrainingDay(displayNow, preferences.trainingDays)
                      ? t('plan.introLift')
                      : preferences.walkGoalEnabled
                        ? t('plan.introWalk')
                        : t('plan.introOpen')}
                  </p>
                )}
                <p className="text-sm font-semibold text-foreground">{t('plan.guideSummary')}</p>
                <button
                  type="button"
                  className="rn-primary w-full"
                  onClick={() => (unresolvedLift ? setSyncOpen(true) : void startWorkout())}
                >
                  {unresolvedLift
                    ? t('today.reviewSync')
                    : todayComplete
                      ? t('plan.startAnother')
                      : isTrainingDay(displayNow, preferences.trainingDays) ||
                          !preferences.walkGoalEnabled
                        ? t('plan.start')
                        : t('plan.openPlan')}
                </button>
                <Link href="/history" className={styles.inlineLink}>
                  {t('plan.historyLink')}
                </Link>
              </div>
            </section>
            <section className="grid gap-2" aria-labelledby="plan-preview-heading">
              <h2 id="plan-preview-heading" className="rn-label">
                {t('plan.guideSummary')}
              </h2>
              <ol
                className="overflow-hidden rounded-[20px] border border-border bg-card"
                data-testid="plan-preview"
              >
                {preferences.stationOrder.map((station, index) => {
                  const variant = preferences.preferredVariants[station] ?? 'standard';
                  const number =
                    preferences.preferredMachines[`${station}:${variant}`]?.trim() ?? '';
                  const name = `${variantName(station, variant)}${number ? ` #${number}` : ''}`;
                  return (
                    <li
                      key={station}
                      className="flex min-h-16 items-center gap-3 border-b border-border px-3 py-2 last:border-b-0"
                    >
                      <span
                        className="w-5 shrink-0 text-xs font-semibold text-muted-foreground"
                        aria-hidden="true"
                      >
                        {index + 1}
                      </span>
                      <EquipmentArt
                        id={`${station}-${variant}`}
                        fallback={`/repnotch/machines/${station}-${variant}.svg`}
                        className="rn-art-tile size-14 shrink-0 object-contain"
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block break-words text-[15px] font-semibold leading-tight">
                          {name}
                        </span>
                        <span className="block text-xs text-muted-foreground">
                          {t('session.setOfTwo', { number: 1 })}
                        </span>
                      </span>
                    </li>
                  );
                })}
              </ol>
            </section>
            <section className="flex flex-wrap items-center justify-between gap-3 rounded-[20px] border border-border bg-card p-4">
              <div className="min-w-0">
                <h2 className="font-display text-lg font-bold tracking-tight">
                  {t('today.optionalCardio')}
                </h2>
                <p className="text-sm text-muted-foreground">{t('today.optionalCardioBody')}</p>
              </div>
              <AddCardioDialog
                userId={userId}
                label={t('today.addCardio')}
                variant="secondary"
                ownerGeneration={snap.ownerGeneration ?? 1}
                gyms={snap.gyms}
                defaultDistanceUnit={snap.distanceUnit ?? 'km'}
                onQueued={() => void refreshOutbox()}
              />
            </section>
            {preferences.walkGoalEnabled && !showWalkFirst && (
              <WalkCard
                todayMeters={todayMeters}
                missingDistanceCount={missingWalkDistance}
                goalEnabled={preferences.walkGoalEnabled}
                goalMeters={preferences.walkGoalMeters}
                disabled={accountChanged}
                onAddWalk={addWalk}
                onImported={() => {
                  router.refresh();
                  setNotice(t('health.imported'));
                }}
              />
            )}
            <WeeklyMachineLoads
              weekSessions={snap.weekSessions}
              now={displayNow}
              weightUnit={preferences.weightUnit}
            />
          </div>
        )}
      </main>

      {!activeDraft && <MobileTabBar />}

      <SyncSheet
        open={syncOpen}
        onOpenChange={setSyncOpen}
        ops={outbox}
        receipts={receipts}
        online={online}
        disabled={accountChanged}
        onRetry={(op) => void retryOperation(op)}
        onCheckReceipt={(op) => void checkReceipt(op)}
        onConfirmed={(op, sessionId) => void confirmFromReceipt(op, sessionId)}
        onDiscard={(op) => void discardOperation(op)}
      />

      {activeDraft && (
        <>
          <PlanSheet
            open={planOpen}
            onOpenChange={setPlanOpen}
            draft={activeDraft}
            disabled={busy || stale}
            setCount={setCount}
            onUndo={
              setCount > 0
                ? () => {
                    setPlanOpen(false);
                    void undoLast();
                  }
                : undefined
            }
            onFinish={
              setCount > 0 && !isComplete
                ? () => {
                    setPlanOpen(false);
                    requestFinish();
                  }
                : undefined
            }
            busy={logging || finishing}
            watchMirror={watchMirror}
            onSelect={(station) => {
              if (station === activeDraft.current) return;
              void selectStation(station);
            }}
          />
          <RecordedSetsSheet
            open={recordedOpen}
            onOpenChange={setRecordedOpen}
            draft={activeDraft}
            disabled={busy}
            weightUnit={activeWeightUnit}
            onEditSet={editSet}
          />
          <MachineDetailsSheet
            open={detailsOpen}
            onOpenChange={setDetailsOpen}
            station={currentStation}
            variant={currentVariant}
            machineNumber={currentMachineNumber}
            setup={currentSetup}
            setupForNumber={(number) =>
              machineSetupFor(
                effectiveSetups,
                currentStation,
                currentVariant,
                normalizeMachineNumber(number),
              )
            }
            setupList={effectiveSetups}
            unidentified={currentIdentityUnknown}
            onSelectEquipment={async (target) => {
              if (!currentIdentityUnknown && target.machineNumber === currentMachineNumber)
                return 'ok';
              const result = await switchMachine(target.machineNumber);
              if (result === 'ok') setDetailsOpen(false);
              return result;
            }}
            onUseUnknown={() => void chooseUnknownMachine()}
            photoUrl={currentPhotoUrl}
            hasSets={currentStationSets > 0}
            weightUnit={activeWeightUnit}
            disabled={busy || stale}
            onSelectVariant={selectVariant}
            onSaveSetup={saveSetup}
            onPickPhoto={pickPhoto}
            onRotatePhoto={rotatePhoto}
            onRemovePhoto={removePhoto}
          />
        </>
      )}

      <AlertDialog open={confirmPartialOpen} onOpenChange={setConfirmPartialOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('workout.confirmTitle')}</AlertDialogTitle>
            <AlertDialogDescription>{t('workout.confirmBody')}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('draft.discardConfirmKeep')}</AlertDialogCancel>
            <AlertDialogAction
              disabled={finishing}
              onClick={(e) => {
                e.preventDefault();
                void commitFinish();
              }}
            >
              {t('workout.confirmSave')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={discardDraftOpen} onOpenChange={setDiscardDraftOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('draft.discardConfirmTitle')}</AlertDialogTitle>
            <AlertDialogDescription>{t('draft.discardConfirmBody')}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('draft.discardConfirmKeep')}</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                void discardCurrentDraft();
              }}
            >
              {t('draft.discardConfirmDiscard')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
