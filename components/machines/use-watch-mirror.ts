'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { draftComplete, chosenVariant, chosenMachineNumber } from '@/lib/machines-state';
import { variantName } from '@/lib/machines';
import type { MachineDraft } from '@/lib/machines-state';

export interface MirrorDevice {
  id: string;
  name: string;
  scopes: string[];
}

export interface WatchMirrorController {
  devices: MirrorDevice[];
  deviceId: string;
  setDeviceId: (id: string) => void;
  enabled: boolean;
  setEnabled: (next: boolean) => void;
  status: string | null;
  error: string | null;
}

interface MirrorLease {
  deviceId: string;
  mirrorId: string;
  generation: number;
  sessionId: string;
  epoch: number;
  ownerGeneration: number;
  seq: number;
  expiresAt: number;
}

interface OptInRecord {
  deviceId: string;
  sessionId: string;
}

interface PublishSnapshot {
  mode: 'station' | 'rest' | 'review' | 'ended';
  done: number;
  total: number;
  station: string;
  restEndsAt: number | null;
  key: string;
}

const HEARTBEAT_MS = 20_000;
const LEASE_REUSE_MARGIN_MS = 3_000;

function leaseStorageKey(userId: string, deviceId: string): string {
  return `repnotch.watchMirror.lease.${userId}.${deviceId}`;
}
function optInStorageKey(userId: string): string {
  return `repnotch.watchMirror.optIn.${userId}`;
}
function readJson<T>(key: string): T | null {
  try {
    const raw = window.sessionStorage.getItem(key);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}
function writeJson(key: string, value: unknown): void {
  try {
    window.sessionStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Session storage unavailable: the lease still lives in memory; TTL
    // bounds a lost response and a remount simply asks to enable again.
  }
}
function removeKey(key: string): void {
  try {
    window.sessionStorage.removeItem(key);
  } catch {
    // Ignore storage access failures.
  }
}
function validLease(value: unknown): value is MirrorLease {
  if (!value || typeof value !== 'object') return false;
  const lease = value as Record<string, unknown>;
  return (
    typeof lease.deviceId === 'string' &&
    lease.deviceId.length > 0 &&
    typeof lease.mirrorId === 'string' &&
    lease.mirrorId.length > 0 &&
    Number.isInteger(lease.generation) &&
    (lease.generation as number) >= 1 &&
    typeof lease.sessionId === 'string' &&
    lease.sessionId.length > 0 &&
    Number.isInteger(lease.epoch) &&
    (lease.epoch as number) >= 1 &&
    Number.isInteger(lease.ownerGeneration) &&
    (lease.ownerGeneration as number) >= 1 &&
    Number.isInteger(lease.seq) &&
    (lease.seq as number) >= 0 &&
    Number.isFinite(lease.expiresAt)
  );
}
function validOptIn(value: unknown): value is OptInRecord {
  if (!value || typeof value !== 'object') return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record.deviceId === 'string' &&
    record.deviceId.length > 0 &&
    typeof record.sessionId === 'string' &&
    record.sessionId.length > 0
  );
}

// Foreground-only, opt-in read-only mirror control. It sends a sparse snapshot
// (station label, x/16, optional absolute rest deadline) from the local draft
// to the owner's paired device using a server-allocated lease:
//   start -> generation + mirrorId (monotonic, server authority)
//   publish -> exact lease + strictly increasing seq (exact duplicate is
//              idempotent server-side; a conflicting duplicate is rejected)
//   stop -> exact generation + mirrorId tombstone
// The lease is preserved across hook remounts only while unexpired; a stopped
// or expired lease is never silently revived. Default off; disabling, finishing
// or losing the draft stops the exact lease. No weights, reps, notes, photos,
// health data or tokens are sent, and the watch can never mutate the workout.
export function useWatchMirror({
  userId,
  draft,
}: {
  userId: string;
  draft: MachineDraft | null;
}): WatchMirrorController {
  const [devices, setDevices] = useState<MirrorDevice[]>([]);
  const [deviceId, setDeviceIdState] = useState('');
  const [enabled, setEnabledState] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const enabledRef = useRef(false);
  const deviceIdRef = useRef('');
  const leaseRef = useRef<MirrorLease | null>(null);
  const draftRef = useRef<MachineDraft | null>(draft);
  const snapshotRef = useRef<PublishSnapshot | null>(null);
  const userIdRef = useRef(userId);
  const lastKeyRef = useRef<string | null>(null);
  const intentRef = useRef(0);
  const publishingRef = useRef(false);
  const mountedRef = useRef(true);
  const mountedOnceRef = useRef(false);

  userIdRef.current = userId;
  draftRef.current = draft;
  deviceIdRef.current = deviceId;

  // Build the sparse snapshot for the current draft on every render.
  let snapshot: PublishSnapshot | null = null;
  if (draft) {
    const station = draft.current;
    const variant = chosenVariant(draft, station);
    const number = chosenMachineNumber(draft, station, variant);
    const stationLabel = `${variantName(station, variant)}${number ? ` #${number}` : ''}`;
    const done = draft.sets.length;
    const restActive = draft.restEndsAt != null && draft.restEndsAt > Date.now();
    const restEndsAt = restActive ? draft.restEndsAt : null;
    const mode: PublishSnapshot['mode'] = restActive
      ? 'rest'
      : draftComplete(draft)
        ? 'review'
        : 'station';
    snapshot = {
      mode,
      done,
      total: 16,
      station: stationLabel,
      restEndsAt,
      key: [draft.id, station, variant, number, done, restEndsAt ?? 'none', mode].join('|'),
    };
  }
  snapshotRef.current = snapshot;

  const clearLocalLease = useCallback(() => {
    const lease = leaseRef.current;
    leaseRef.current = null;
    lastKeyRef.current = null;
    if (lease) removeKey(leaseStorageKey(userIdRef.current, lease.deviceId));
    removeKey(optInStorageKey(userIdRef.current));
    return lease;
  }, []);

  const disableLocally = useCallback(
    (message: string | null) => {
      intentRef.current += 1;
      enabledRef.current = false;
      setEnabledState(false);
      clearLocalLease();
      setStatus(null);
      setError(message);
    },
    [clearLocalLease],
  );

  const postMirror = useCallback(async (payload: Record<string, unknown>, keepalive = false) => {
    return fetch('/api/native/watch/mirror', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-account': userIdRef.current },
      cache: 'no-store',
      keepalive,
      body: JSON.stringify(payload),
    });
  }, []);

  const stopLease = useCallback(
    async (lease: MirrorLease, keepalive = false) => {
      if (!lease.deviceId) return;
      try {
        await postMirror(
          {
            action: 'stop',
            deviceId: lease.deviceId,
            mirrorId: lease.mirrorId,
            generation: lease.generation,
            sessionId: lease.sessionId,
            epoch: lease.epoch,
          },
          keepalive,
        );
      } catch {
        // The 60s server TTL bounds a failed exact stop; Watch also shows stale.
      }
    },
    [postMirror],
  );

  const publishSnapshot = useCallback(
    async (force: boolean) => {
      if (!enabledRef.current || publishingRef.current) return;
      const lease = leaseRef.current;
      const snap = snapshotRef.current;
      if (!lease || !snap || snap.mode === 'ended') return;
      if (lease.deviceId !== deviceIdRef.current || lease.sessionId !== snap.key.split('|')[0]) {
        return;
      }
      if (!force && lastKeyRef.current === snap.key) return;
      const generation = lease.generation;
      const intent = intentRef.current;
      const keyAtSend = snap.key;
      const nextSeq = lease.seq + 1;
      // Persist the attempted sequence before awaiting the network. If the
      // response is lost after commit, the next attempt uses a higher sequence
      // rather than replaying a conflicting payload at the same seq.
      leaseRef.current = { ...lease, seq: nextSeq };
      writeJson(leaseStorageKey(userIdRef.current, lease.deviceId), leaseRef.current);
      publishingRef.current = true;
      try {
        const res = await postMirror({
          action: 'publish',
          deviceId: lease.deviceId,
          mirrorId: lease.mirrorId,
          generation: lease.generation,
          sessionId: lease.sessionId,
          epoch: lease.epoch,
          seq: nextSeq,
          mode: snap.mode,
          done: snap.done,
          total: snap.total,
          station: snap.station,
          restEndsAt: snap.restEndsAt,
        });
        // Generation gate after the awaited response: ignore it entirely if the
        // user stopped/switched device or the draft changed while in flight.
        const currentLease = leaseRef.current;
        if (
          !mountedRef.current ||
          !enabledRef.current ||
          intent !== intentRef.current ||
          !currentLease ||
          currentLease.generation !== generation ||
          currentLease.mirrorId !== lease.mirrorId ||
          currentLease.deviceId !== lease.deviceId ||
          currentLease.sessionId !== lease.sessionId
        ) {
          return;
        }
        if (res.ok) {
          const json = (await res.json().catch(() => null)) as {
            snapshot?: { seq?: unknown; expiresAt?: unknown };
          } | null;
          const serverSeq = typeof json?.snapshot?.seq === 'number' ? json.snapshot.seq : nextSeq;
          const expiresAt =
            typeof json?.snapshot?.expiresAt === 'number'
              ? json.snapshot.expiresAt
              : currentLease.expiresAt;
          leaseRef.current = { ...currentLease, seq: serverSeq, expiresAt };
          writeJson(leaseStorageKey(userIdRef.current, lease.deviceId), leaseRef.current);
          lastKeyRef.current = keyAtSend;
          setError(null);
          setStatus(`Mirroring · last update sent ${new Date().toLocaleTimeString()}`);
          return;
        }
        if (res.status === 409) {
          const json = (await res.json().catch(() => null)) as { code?: string } | null;
          if (json?.code === 'staleSequence') {
            disableLocally(
              'Another update claimed this mirror lease. Turn mirroring on again to start a new read-only lease.',
            );
          } else {
            disableLocally(
              'The mirror lease ended. Turn mirroring on again to start a new read-only lease.',
            );
          }
          return;
        }
        const json = (await res.json().catch(() => null)) as { error?: string } | null;
        if ([400, 401, 403, 404].includes(res.status)) {
          disableLocally(json?.error ?? 'Could not update the watch mirror.');
        } else {
          setError(json?.error ?? 'Could not update the watch mirror.');
          setStatus(null);
        }
      } catch {
        if (
          mountedRef.current &&
          enabledRef.current &&
          intent === intentRef.current &&
          leaseRef.current?.generation === generation
        ) {
          setError('Could not reach the server to update the watch mirror.');
          setStatus(null);
        }
      } finally {
        publishingRef.current = false;
      }
    },
    [disableLocally, postMirror],
  );

  // Discover paired devices with the read-only mirror scope while a draft is active.
  const draftActive = draft !== null;
  useEffect(() => {
    if (!draftActive) return;
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch('/api/native/devices', { cache: 'no-store' });
        if (!res.ok) return;
        const json = (await res.json()) as { devices?: MirrorDevice[] };
        const usable = (json.devices ?? []).filter((device) =>
          device.scopes.includes('health:receipt:read'),
        );
        if (cancelled || !mountedRef.current) return;
        setDevices(usable);
        const storedOptIn = readJson<OptInRecord>(optInStorageKey(userId));
        const preferredOptIn =
          validOptIn(storedOptIn) && usable.some((device) => device.id === storedOptIn.deviceId)
            ? storedOptIn.deviceId
            : '';
        setDeviceIdState((current) => {
          if (current && usable.some((device) => device.id === current)) return current;
          return preferredOptIn || usable[0]?.id || '';
        });
      } catch {
        // No paired device discovered; mirror controls stay hidden.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [draftActive, userId]);

  // Preserve an unexpired opt-in lease across a hook remount for the same
  // active draft/device. An expired or missing lease stays off and requires an
  // explicit user toggle instead of silently allocating/reviving authority.
  useEffect(() => {
    if (!draft || !deviceId) return;
    if (mountedOnceRef.current) return;
    mountedOnceRef.current = true;
    const optIn = readJson<OptInRecord>(optInStorageKey(userId));
    if (!validOptIn(optIn) || optIn.sessionId !== draft.id || optIn.deviceId !== deviceId) {
      return;
    }
    const lease = readJson<MirrorLease>(leaseStorageKey(userId, deviceId));
    if (
      !validLease(lease) ||
      lease.deviceId !== deviceId ||
      lease.sessionId !== draft.id ||
      lease.expiresAt <= Date.now() + LEASE_REUSE_MARGIN_MS
    ) {
      removeKey(optInStorageKey(userId));
      if (lease) removeKey(leaseStorageKey(userId, deviceId));
      return;
    }
    leaseRef.current = lease;
    enabledRef.current = true;
    setEnabledState(true);
    lastKeyRef.current = null;
    setStatus('Mirroring · restored active lease');
    setError(null);
  }, [deviceId, draft, userId]);

  const endMirroring = useCallback(() => {
    const lease = clearLocalLease();
    intentRef.current += 1;
    enabledRef.current = false;
    setEnabledState(false);
    setStatus(null);
    setError(null);
    if (lease) void stopLease(lease);
  }, [clearLocalLease, stopLease]);

  const setEnabled = useCallback(
    (next: boolean) => {
      if (!next) {
        endMirroring();
        return;
      }
      if (enabledRef.current) return;
      const targetDeviceId = deviceIdRef.current;
      const currentDraft = draftRef.current;
      const currentUserId = userIdRef.current;
      if (!targetDeviceId || !currentDraft) return;
      const intent = intentRef.current + 1;
      intentRef.current = intent;
      enabledRef.current = true;
      setEnabledState(true);
      setError(null);
      setStatus('Starting read-only mirror…');
      writeJson(optInStorageKey(currentUserId), {
        deviceId: targetDeviceId,
        sessionId: currentDraft.id,
      } satisfies OptInRecord);
      void (async () => {
        const storageKey = leaseStorageKey(currentUserId, targetDeviceId);
        let lease = readJson<MirrorLease>(storageKey);
        const reusable =
          validLease(lease) &&
          lease.deviceId === targetDeviceId &&
          lease.sessionId === currentDraft.id &&
          lease.expiresAt > Date.now() + LEASE_REUSE_MARGIN_MS;
        if (!reusable) {
          lease = null;
          try {
            const res = await fetch('/api/native/watch/mirror', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'x-account': currentUserId,
              },
              cache: 'no-store',
              body: JSON.stringify({
                action: 'start',
                deviceId: targetDeviceId,
                sessionId: currentDraft.id,
                total: 16,
              }),
            });
            const json = (await res.json().catch(() => null)) as {
              lease?: Partial<MirrorLease>;
              error?: string;
            } | null;
            if (!res.ok || !json?.lease) {
              if (mountedRef.current && intent === intentRef.current && enabledRef.current) {
                disableLocally(json?.error ?? 'Could not start the watch mirror lease.');
              }
              return;
            }
            const fresh = json.lease;
            const nextLease: MirrorLease = {
              deviceId: targetDeviceId,
              mirrorId: String(fresh.mirrorId ?? ''),
              generation: Number(fresh.generation ?? 0),
              sessionId: String(fresh.sessionId ?? ''),
              epoch: Number(fresh.epoch ?? 0),
              ownerGeneration: Number(fresh.ownerGeneration ?? 0),
              seq: Number(fresh.seq ?? 0),
              expiresAt: Number(fresh.expiresAt ?? 0),
            };
            if (!validLease(nextLease)) {
              if (mountedRef.current && intent === intentRef.current && enabledRef.current) {
                disableLocally('Could not start the watch mirror lease.');
              }
              return;
            }
            lease = nextLease;
          } catch {
            if (mountedRef.current && intent === intentRef.current && enabledRef.current) {
              disableLocally('Could not reach the server to start the watch mirror.');
            }
            return;
          }
        }
        if (!lease) return;
        // Local intent/selection gate after start: if stopped, switched draft,
        // switched device, or account changed while starting, immediately stop
        // the exact newly allocated lease and never publish.
        if (
          !mountedRef.current ||
          !enabledRef.current ||
          intent !== intentRef.current ||
          deviceIdRef.current !== targetDeviceId ||
          draftRef.current?.id !== currentDraft.id ||
          userIdRef.current !== currentUserId
        ) {
          void stopLease(lease);
          return;
        }
        leaseRef.current = lease;
        writeJson(storageKey, lease);
        lastKeyRef.current = null;
        setError(null);
        await publishSnapshot(true);
      })();
    },
    [disableLocally, endMirroring, publishSnapshot, stopLease],
  );

  const setDeviceId = useCallback((id: string) => {
    if (enabledRef.current) return;
    setDeviceIdState(id);
  }, []);

  // A new/ended draft never inherits mirror authority. Leaving or finishing the
  // draft that owned the active lease stops that exact generation.
  const activeDraftId = draft?.id ?? null;
  const previousDraftIdRef = useRef<string | null>(activeDraftId);
  useEffect(() => {
    if (previousDraftIdRef.current === activeDraftId) return;
    previousDraftIdRef.current = activeDraftId;
    if (enabledRef.current) endMirroring();
  }, [activeDraftId, endMirroring]);

  // Best-effort exact stop if the hook truly unmounts (navigation/tab close);
  // pagehide/background events are not trusted to deliver a clear, so the 60s
  // server TTL and Watch stale state cover those cases.
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (enabledRef.current) {
        const lease = clearLocalLease();
        enabledRef.current = false;
        if (lease) void stopLease(lease, true);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Restrained 20s heartbeat and draft-change publish, foreground-visible only.
  const draftKey = snapshot?.key ?? null;
  useEffect(() => {
    if (!enabled || !deviceId || !draft) return;
    const tick = () => {
      if (document.visibilityState === 'visible' && enabledRef.current) {
        void publishSnapshot(true);
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') tick();
    };
    const heartbeat = window.setInterval(tick, HEARTBEAT_MS);
    document.addEventListener('visibilitychange', onVisibility);
    if (leaseRef.current) void publishSnapshot(true);
    return () => {
      window.clearInterval(heartbeat);
      document.removeEventListener('visibilitychange', onVisibility);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, deviceId, draft?.id, draftKey]);

  return {
    devices,
    deviceId,
    setDeviceId,
    enabled,
    setEnabled,
    status,
    error,
  };
}
