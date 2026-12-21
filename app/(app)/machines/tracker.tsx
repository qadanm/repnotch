'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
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
  INCH_CM,
  POUND_KG,
  STATION_IDS,
  isStationId,
  isSuggestedLiftDay,
  isVariant,
  localDay,
  machineKey,
  machineNumberPattern,
  metersToMiles,
  normalizeMachineNumber,
  stationCounts,
  stations,
  variantName,
  weeklySummary,
  type MachineGymData,
  type MachineSetupRecord,
  type MachineSnapshot,
  type PreviousResult,
  type StationId,
  type Variant,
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
  newDraft,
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
  listMachinePhotos,
  listOutbox,
  loadDraftRecord,
  migrateLegacyMachineDay,
  mutateDraft,
  newOperationId,
  outboxKey,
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
import { RestTimer } from './components/rest-timer';
import { ReviewCard } from './components/review-card';
import { StationCard } from './components/station-card';
import { TrendsCard } from './components/trends-card';
import { WalkCard } from './components/walk-card';
import { WeekStrip } from './components/week-strip';
import { WeeklyMachineLoads } from './components/weekly-loads';
import type { PhotoActionResult, SetupFormValues } from './components/machine-setup';
import styles from './tracker.module.css';

interface Props {
  userId: string;
  snapshot: MachineSnapshot;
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
  return {
    key: machineKey(station, variant, number),
    equipmentId: null,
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

export default function Tracker({ userId, snapshot }: Props) {
  const t = useTranslations('machines');
  const router = useRouter();
  const locale = useLocale();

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
  const [discardOpKey, setDiscardOpKey] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);
  const [accountChanged, setAccountChanged] = useState(false);
  const [outbox, setOutbox] = useState<MachineOutboxRecord[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [occupiedNotice, setOccupiedNotice] = useState<string | null>(null);
  const [deferSnapshot, setDeferSnapshot] = useState<{
    name: string;
    order: StationId[];
    current: StationId;
    entry: Entry;
  } | null>(null);
  const [photoUrls, setPhotoUrls] = useState<Record<string, string>>({});
  const [nowMs, setNowMs] = useState(0);
  const [online, setOnline] = useState(true);

  const tabIdRef = useRef<string | null>(null);
  const pageInstanceRef = useRef<string | null>(null);
  const loggingRef = useRef(false);
  const undoRef = useRef(false);
  const finishingRef = useRef(false);
  const flushingRef = useRef(false);
  const photoUrlsRef = useRef<Record<string, string>>({});
  const headingRef = useRef<HTMLHeadingElement | null>(null);
  const mountedRef = useRef(true);
  const recordRef = useRef<MachineDraftRecord | null>(null);

  const getTabId = useCallback((): string => {
    if (tabIdRef.current) return tabIdRef.current;
    // Stored per browser tab (sessionStorage survives a reload of this tab,
    // while a second tab gets its own id). Without this, reloading a tab
    // within the short lease would look like another tab editing.
    const storageKey = 'gymcoach-machine-tab';
    try {
      const existing = window.sessionStorage.getItem(storageKey);
      if (existing) {
        tabIdRef.current = existing;
        return existing;
      }
    } catch {
      // Session storage unavailable; fall back to an in-memory id.
    }
    const fresh = hasSecureCrypto()
      ? crypto.randomUUID()
      : `tab-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    tabIdRef.current = fresh;
    try {
      window.sessionStorage.setItem(storageKey, fresh);
    } catch {
      // In-memory id still separates this tab for its lifetime.
    }
    return fresh;
  }, []);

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
    setSnap(snapshot);
  }, [snapshot]);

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
          if (!mountedRef.current) return;
          if (op.kind === 'lift') setNotice(t('status.saved'));
          else if (op.kind === 'walk') setNotice(t('walk.saved'));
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
          const setup = machineSetupFor(snapshot.setups, draft.current, variant, number);
          setEntry(
            prefillEntry(draft, draft.current, variant, {
              setup,
              previous: previousFor(snapshot.previous, draft.current, variant, number),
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
        const recent = loadedOps
          .filter(
            (op) => op.status === 'saved' && op.savedAt != null && Date.now() - op.savedAt < 15_000,
          )
          .sort((a, b) => (b.savedAt ?? 0) - (a.savedAt ?? 0))[0];
        if (recent) {
          setNotice(
            recent.kind === 'lift'
              ? t('status.saved')
              : recent.kind === 'walk'
                ? t('walk.saved')
                : t('setup.saved'),
          );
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
  const effectiveSetups = useMemo(() => {
    const byKey = new Map<string, MachineSetupRecord>();
    for (const setup of snap.setups) byKey.set(setup.key, setup);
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
        equipmentId: existing?.equipmentId ?? null,
        name: existing?.name ?? overlay.name,
      });
    }
    return [...byKey.values()];
  }, [snap.setups, outbox]);

  const displayNow = useMemo(() => new Date(nowMs || snap.now), [nowMs, snap.now]);
  const summary = useMemo(
    () => weeklySummary(snap.weekSessions, displayNow),
    [snap.weekSessions, displayNow],
  );
  const todayKey = localDay(displayNow);
  const todaySummary = summary.days.find((d) => d.day === todayKey);
  const todayMeters = todaySummary?.walkMeters ?? 0;
  const weekDaySet = useMemo(() => new Set(summary.days.map((d) => d.day)), [summary.days]);
  const missingWalkDistance = useMemo(
    () =>
      snap.weekSessions
        .filter((s) => weekDaySet.has(localDay(new Date(s.at))))
        .reduce((n, s) => n + s.missingWalkDistance, 0),
    [snap.weekSessions, weekDaySet],
  );

  const activeDraft = record?.draft ?? null;
  const stale = activeDraft ? isDraftStale(activeDraft, nowMs || activeDraft.startedAt) : false;
  const isComplete = activeDraft ? draftComplete(activeDraft) : false;
  const todayComplete = todaySummary?.full ?? false;
  const displayDate = new Intl.DateTimeFormat(locale, {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  }).format(displayNow);
  const title = activeDraft
    ? t('header.activeTitle')
    : todayComplete
      ? t('header.doneTodayTitle')
      : isSuggestedLiftDay(displayNow)
        ? t('header.liftDayTitle')
        : t('header.walkDayTitle');

  const showWalkFirst = !activeDraft && !isSuggestedLiftDay(displayNow);

  useEffect(() => {
    if (loading || window.location.hash !== '#walk-heading') return;
    const heading = document.getElementById('walk-heading');
    if (heading) heading.scrollIntoView({ block: 'start' });
  }, [loading, activeDraft]);

  const activeOps = outbox.filter((op) => op.status !== 'saved');
  const actionRequiredOps = activeOps.filter((op) => op.status === 'action-required');
  const syncingOps = activeOps.filter((op) => op.status === 'syncing');
  const queuedOps = activeOps.filter((op) => op.status === 'queued');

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
    const base = newDraft(newOperationId(), now);
    const first = STATION_IDS[0]!;
    const firstEntry = prefillEntry(base, first, 'standard', contextFor(base, first, 'standard'));
    const startDraft: MachineDraft = { ...base, entry: firstEntry, entryStation: first };
    try {
      const result = await startOrResumeDraft(userId, getTabId(), startDraft, now);
      setRecord(result.record);
      setEntry(result.record.draft.entry);
      setNotice(null);
      setConflict(false);
      setOccupiedNotice(null);
      setNowMs(now);
    } catch (err) {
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

  function onEntryChange(field: keyof Entry, value: string | boolean) {
    setEntry((prev) => ({ ...prev, [field]: value }) as Entry);
    if (formError) setFormError(null);
  }

  async function logSet() {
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
      const provisional = machineReducer(draft, {
        type: 'LOG_SET',
        station,
        variant,
        machineNumber,
        lb: parsed.lb,
        reps: parsed.reps,
        easy: entry.easy,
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
            easy: entry.easy,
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
      setRecord(nextRecord);
      setEntry(nextRecord.draft.entry);
      setNotice(null);
      setConflict(false);
      setOccupiedNotice(null);
      setDeferSnapshot(null);
      setNowMs(now);
      const changed = nextRecord.draft.current !== station || draftComplete(nextRecord.draft);
      if (changed) {
        window.setTimeout(() => {
          const element = document.getElementById(
            draftComplete(nextRecord.draft) ? 'review-heading' : 'station-heading',
          );
          if (element) {
            (element as HTMLElement).focus({ preventScroll: true });
            element.scrollIntoView({ block: 'nearest' });
          }
        }, 60);
      }
    } catch (err) {
      handleStoreError(err);
    } finally {
      loggingRef.current = false;
      if (mountedRef.current) setLogging(false);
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
      setRecord(nextRecord);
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

  async function swapVariant() {
    if (!record) return;
    if (!ensureCanWrite()) return;
    const draft = record.draft;
    const station = draft.current;
    if (stationSetsOf(draft, station).length > 0) return;
    const current = chosenVariant(draft, station);
    const variant: Variant = current === 'standard' ? 'alternative' : 'standard';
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

  function otherUnfinishedStation(draft: MachineDraft): StationId | null {
    const counts = stationCounts(draft.sets);
    const position = draft.order.indexOf(draft.current);
    for (let step = 1; step < draft.order.length; step++) {
      const candidate = draft.order[(position + step) % draft.order.length]!;
      if (candidate !== draft.current && (counts[candidate] ?? 0) < 2) return candidate;
    }
    return null;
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

  async function chooseAnother() {
    if (!record) return;
    const next = otherUnfinishedStation(record.draft);
    if (next) await selectStation(next);
  }

  // Switches the session's physical machine for this station variant without
  // copying any setup values across; the target machine keeps its own config
  // and progression history.
  async function switchMachine(
    machineNumber: string,
  ): Promise<'ok' | 'invalid' | 'conflict' | 'error'> {
    if (!record) return 'error';
    if (!ensureCanWrite()) return 'conflict';
    if (!machineNumberPattern(machineNumber)) return 'invalid';
    const draft = record.draft;
    const { station, variant } = currentMachine(draft);
    if (stationSetsOf(draft, station).length > 0) return 'conflict';
    const nextEntry = prefillEntry(draft, station, variant, {
      setup: machineSetupFor(effectiveSetups, station, variant, machineNumber),
      previous: previousFor(snap.previous, station, variant, machineNumber),
    });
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
      return switchMachine(values.machineNumber);
    }
    if (!hasSecureCrypto()) {
      setStorageIssue({ code: 'insecure', fatal: false });
      return 'error';
    }
    const now = Date.now();
    const opId = newOperationId();
    const body = buildSetupOperationBody({
      id: opId,
      station,
      variant,
      machineNumber: values.machineNumber,
      seat: values.seat,
      adjustments: values.adjustments,
      stepLb: values.stepLb,
      stackPinsLb: values.stackPinsLb,
    });
    try {
      await enqueueOperation(userId, opId, 'setup', body, now);
      await refreshOutbox();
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
    const { body } = buildWalkOperation({ miles, minutes, at, id: opId });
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

  async function saveMeasurement(
    metric: 'weight' | 'waist',
    value: number,
  ): Promise<string | null> {
    if (!ensureCanWrite()) return t('errors.accountChanged');
    const path = metric === 'weight' ? '/api/bodyweight' : '/api/measurements';
    const body =
      metric === 'weight'
        ? { weightKg: value * POUND_KG }
        : { site: 'WAIST', valueCm: value * INCH_CM };
    try {
      const res = await fetch(path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-account': userId },
        body: JSON.stringify(body),
      });
      const json = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) {
        if (res.status === 401 || res.status === 403) {
          setAccountChanged(true);
          return t('errors.forbidden');
        }
        return json?.error ?? t('errors.generic');
      }
      router.refresh();
      return null;
    } catch {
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
          easy: set.easy === true ? true : set.easy === false ? false : null,
          at: set.at,
        })),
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
      if (op.status === 'saved') setNotice(t('status.saved'));
      else {
        // The queued/syncing banner above shows the distinct outbox state.
        setNotice(null);
        void runFlush();
      }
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

  async function retryOperation(op: MachineOutboxRecord) {
    await retryOutboxOp(userId, op.opId, Date.now());
    await refreshOutbox();
    void runFlush();
  }

  async function discardOperation(op: MachineOutboxRecord) {
    await discardOutboxOp(userId, op.opId);
    setDiscardOpKey(null);
    await refreshOutbox();
  }

  const completedStations = activeDraft
    ? stations.filter((s) => stationSetsOf(activeDraft, s.id).length >= 2).length
    : 0;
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
  const restSetup =
    activeDraft && restStation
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
  function focusNextSet() {
    if (!restStation) return;
    const input = document.getElementById('weight-' + restStation);
    if (input) {
      input.scrollIntoView({ block: 'center' });
      input.focus({ preventScroll: true });
    }
  }
  const storageErrorMessage =
    storageIssue?.code === 'malformed'
      ? t('draft.storageMalformed')
      : storageIssue?.code === 'insecure'
        ? t('draft.insecureContext')
        : storageIssue?.code === 'unavailable'
          ? t('draft.storageUnavailable')
          : '';

  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <p className={styles.date}>{displayDate}</p>
        <h1 className={styles.title}>{title}</h1>
        <WeekStrip summary={summary} now={displayNow} />
        <p className={styles.totals}>
          {t('header.strengthTotals', {
            sets: summary.strengthSets,
            volume: Math.round(summary.strengthVolumeLb).toLocaleString(locale),
            miles: metersToMiles(summary.walkMeters).toFixed(2),
          })}
        </p>
      </header>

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

      {notice && (
        <p role="status" className={styles.statusOk}>
          {notice}
        </p>
      )}

      {actionRequiredOps.length > 0 && (
        <div className={styles.statusError} role="alert">
          {actionRequiredOps.map((op) => (
            <div key={op.key} className={styles.statusRow}>
              <p>
                {t('status.actionRequired', {
                  error: op.lastError ?? t('errors.generic'),
                })}
              </p>
              <div className={styles.buttonRow}>
                <button
                  type="button"
                  className={styles.secondaryButton}
                  onClick={() => void retryOperation(op)}
                >
                  {t('status.retry')}
                </button>
                <Link href="/history" className={styles.secondaryLink}>
                  {t('status.viewHistory')}
                </Link>
                <button
                  type="button"
                  className={styles.linkButton}
                  onClick={() => setDiscardOpKey(outboxKey(userId, op.opId))}
                >
                  {t('status.discard')}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {actionRequiredOps.length === 0 && syncingOps.length > 0 && (
        <p role="status" className={styles.statusQueued}>
          {t('status.syncing')}
        </p>
      )}

      {actionRequiredOps.length === 0 && syncingOps.length === 0 && queuedOps.length > 0 && (
        <div role="status" className={styles.statusQueued}>
          <p>
            {t('status.queued', { count: queuedOps.length })}. {t('status.queuedHint')}
          </p>
          {!online && <p>{t('status.offline')}</p>}
          {queuedOps.some((op) => op.lastError) && (
            <p className={styles.small}>{queuedOps.find((op) => op.lastError)?.lastError}</p>
          )}
        </div>
      )}

      {loading ? (
        <p role="status" className={styles.loading}>
          {t('draft.opening')}
        </p>
      ) : (
        <div className={styles.stack}>
          {showWalkFirst && (
            <WalkCard
              todayMeters={todayMeters}
              missingDistanceCount={missingWalkDistance}
              disabled={accountChanged}
              onAddWalk={addWalk}
              onImported={() => {
                router.refresh();
                setNotice(t('health.imported'));
              }}
            />
          )}
          {activeDraft && stale ? (
            <section className={styles.card} aria-labelledby="stale-heading">
              <h2 id="stale-heading" className={styles.sectionTitle}>
                {t('draft.staleTitle', {
                  date: new Intl.DateTimeFormat(locale, {
                    month: 'short',
                    day: 'numeric',
                    year: 'numeric',
                  }).format(new Date(activeDraft.startedAt)),
                })}
              </h2>
              <p className={styles.hint}>{t('draft.staleBody')}</p>
              <div className={styles.buttonRow}>
                {activeDraft.sets.length > 0 && (
                  <button
                    type="button"
                    className={styles.primaryButton}
                    onClick={requestFinish}
                    disabled={finishing}
                  >
                    {t('draft.staleFinish')}
                  </button>
                )}
                <button
                  type="button"
                  className={styles.secondaryButton}
                  onClick={() => setDiscardDraftOpen(true)}
                  disabled={finishing}
                >
                  {t('draft.staleDiscard')}
                </button>
              </div>
            </section>
          ) : activeDraft && isComplete ? (
            <>
              <ReviewCard
                draft={activeDraft}
                headingRef={headingRef}
                busy={finishing}
                onUndo={() => void undoLast()}
                onFinish={requestFinish}
              />
            </>
          ) : activeDraft ? (
            <>
              {deferSnapshot && (
                <div role="status" className={styles.deferNotice}>
                  <p>{t('workout.movedToEnd', { name: deferSnapshot.name })}</p>
                  <button
                    type="button"
                    className={styles.inlineButton}
                    onClick={() => void undoDefer()}
                    disabled={logging || finishing}
                  >
                    {t('workout.undoDefer')}
                  </button>
                </div>
              )}
              {activeDraft.restEndsAt != null && (
                <RestTimer
                  endsAt={activeDraft.restEndsAt}
                  nextName={restName}
                  nextSetNumber={restSetNumber}
                  nextSetupText={restSetupText}
                  onExtend={() => void extendRest()}
                  onSkip={() => void skipRest()}
                  onReturn={focusNextSet}
                  disabled={logging || finishing}
                />
              )}
              <StationCard
                draft={activeDraft}
                station={activeDraft.current}
                variant={chosenVariant(activeDraft, activeDraft.current)}
                machineNumber={chosenMachineNumber(
                  activeDraft,
                  activeDraft.current,
                  chosenVariant(activeDraft, activeDraft.current),
                )}
                setup={machineSetupFor(
                  effectiveSetups,
                  activeDraft.current,
                  chosenVariant(activeDraft, activeDraft.current),
                  chosenMachineNumber(
                    activeDraft,
                    activeDraft.current,
                    chosenVariant(activeDraft, activeDraft.current),
                  ),
                )}
                previous={previousFor(
                  snap.previous,
                  activeDraft.current,
                  chosenVariant(activeDraft, activeDraft.current),
                  chosenMachineNumber(
                    activeDraft,
                    activeDraft.current,
                    chosenVariant(activeDraft, activeDraft.current),
                  ),
                )}
                photoUrl={
                  photoUrls[
                    photoKey(
                      userId,
                      activeDraft.current,
                      chosenVariant(activeDraft, activeDraft.current),
                      chosenMachineNumber(
                        activeDraft,
                        activeDraft.current,
                        chosenVariant(activeDraft, activeDraft.current),
                      ),
                    )
                  ] ?? null
                }
                entry={entry}
                formError={formError}
                logging={logging}
                disabled={finishing || conflict}
                canDefer={canDefer}
                occupiedNotice={occupiedNotice}
                headingRef={headingRef}
                onEntryChange={onEntryChange}
                onLog={() => void logSet()}
                onSwap={() => void swapVariant()}
                onChooseAnother={() => void chooseAnother()}
                onMoveToEnd={() => void moveToEnd()}
                onSaveSetup={saveSetup}
                onSwitchMachine={switchMachine}
                onPickPhoto={pickPhoto}
                onRotatePhoto={rotatePhoto}
                onRemovePhoto={removePhoto}
              />
              <div className={styles.footerActions}>
                <button
                  type="button"
                  className={styles.secondaryButton}
                  onClick={() => void undoLast()}
                  disabled={activeDraft.sets.length === 0 || logging || finishing}
                >
                  {t('workout.undoSet')}
                </button>
                {activeDraft.sets.length > 0 && (
                  <button
                    type="button"
                    className={styles.secondaryButton}
                    onClick={requestFinish}
                    disabled={logging || finishing}
                  >
                    {t('workout.finishEarly')}
                  </button>
                )}
              </div>
              <details className={styles.listDetails} open={activeDraft.sets.length === 0}>
                <summary>{t('workout.listTitle', { done: completedStations })}</summary>
                <div className={styles.stationList}>
                  {activeDraft.order.map((stationId) => {
                    const variant = chosenVariant(activeDraft, stationId);
                    const name = variantName(stationId, variant);
                    const count = stationSetsOf(activeDraft, stationId).length;
                    return (
                      <button
                        key={stationId}
                        type="button"
                        className={styles.listButton}
                        aria-current={stationId === activeDraft.current ? 'step' : undefined}
                        aria-label={t('workout.listStationAria', { name, count })}
                        disabled={count >= 2 || logging || finishing}
                        onClick={() => void selectStation(stationId)}
                      >
                        {t('workout.listStation', { name, count })}
                      </button>
                    );
                  })}
                </div>
              </details>
            </>
          ) : (
            <section className={styles.card} aria-labelledby="plan-heading">
              <h2 id="plan-heading" className={styles.sectionTitle}>
                {t('header.todayLabel')}
              </h2>
              {todayComplete ? (
                <p className={styles.hint}>{t('plan.completeToday')}</p>
              ) : (
                <p className={styles.hint}>
                  {isSuggestedLiftDay(displayNow) ? t('plan.introLift') : t('plan.introWalk')}
                </p>
              )}
              <p className={styles.guideSummary}>{t('plan.guideSummary')}</p>
              <button
                type="button"
                className={styles.primaryButton}
                onClick={() => void startWorkout()}
              >
                {todayComplete
                  ? t('plan.startAnother')
                  : isSuggestedLiftDay(displayNow)
                    ? t('plan.start')
                    : t('plan.openPlan')}
              </button>
              <Link href="/history" className={styles.inlineLink}>
                {t('plan.historyLink')}
              </Link>
            </section>
          )}

          {!showWalkFirst && (
            <WalkCard
              todayMeters={todayMeters}
              missingDistanceCount={missingWalkDistance}
              disabled={accountChanged}
              onAddWalk={addWalk}
              onImported={() => {
                router.refresh();
                setNotice(t('health.imported'));
              }}
            />
          )}

          <WeeklyMachineLoads weekSessions={snap.weekSessions} now={displayNow} />

          <TrendsCard
            weights={snap.weights}
            waists={snap.waists}
            disabled={accountChanged}
            onSaveMeasurement={saveMeasurement}
          />

          <p className={styles.footerLinkRow}>
            <Link href="/history" className={styles.inlineLink}>
              {t('status.viewHistory')}
            </Link>
          </p>
        </div>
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

      <AlertDialog
        open={discardOpKey != null}
        onOpenChange={(open) => {
          if (!open) setDiscardOpKey(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('status.discard')}</AlertDialogTitle>
            <AlertDialogDescription>{t('status.discardConfirm')}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('draft.discardConfirmKeep')}</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                const target = actionRequiredOps.find(
                  (op) => outboxKey(userId, op.opId) === discardOpKey,
                );
                if (target) void discardOperation(target);
                else setDiscardOpKey(null);
              }}
            >
              {t('draft.discardConfirmDiscard')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </main>
  );
}
