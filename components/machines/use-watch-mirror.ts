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

const HEARTBEAT_MS = 20_000;

// Foreground-only, opt-in read-only mirror control. It sends a sparse snapshot
// (station label, x/16, optional rest deadline) from the real local draft to
// the owner's paired device via same-origin POST while the active session is
// open. Default off; disabling, finishing, leaving the session or page hide
// clears the server projection. No weights, reps, notes, photos, health data
// or tokens are sent, and the watch can never mutate the workout.
export function useWatchMirror({
  userId,
  draft,
}: {
  userId: string;
  draft: MachineDraft | null;
}): WatchMirrorController {
  const [devices, setDevices] = useState<MirrorDevice[]>([]);
  const [deviceId, setDeviceId] = useState('');
  const [enabled, setEnabledState] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const seqRef = useRef(0);
  const sessionRef = useRef<string | null>(null);
  const enabledRef = useRef(false);
  const deviceIdRef = useRef('');
  const snapshotRef = useRef<{
    deviceId: string;
    sessionId: string;
    epoch: number;
    seq: number;
    mode: 'station' | 'rest' | 'review' | 'ended';
    done: number;
    total: number;
    station: string;
    restEndsAt: number | null;
    key: string;
  } | null>(null);
  const lastKeyRef = useRef<string | null>(null);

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
        if (cancelled) return;
        setDevices(usable);
        setDeviceId((current) => {
          if (current && usable.some((device) => device.id === current)) return current;
          return usable[0]?.id ?? '';
        });
      } catch {
        // No paired device discovered; mirror controls stay hidden.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [draftActive, userId]);

  let currentStation = '';
  let mode: 'station' | 'rest' | 'review' | 'ended' = 'ended';
  let done = 0;
  let restEndsAt: number | null = null;
  let key = 'ended';
  if (draft) {
    const station = draft.current;
    const variant = chosenVariant(draft, station);
    const number = chosenMachineNumber(draft, station, variant);
    currentStation = `${variantName(station, variant)}${number ? ` #${number}` : ''}`;
    done = draft.sets.length;
    const restActive = draft.restEndsAt != null && draft.restEndsAt > Date.now();
    restEndsAt = restActive ? draft.restEndsAt : null;
    mode = restActive ? 'rest' : draftComplete(draft) ? 'review' : 'station';
    key = [draft.id, station, variant, number, done, restEndsAt ?? 'none', mode].join('|');
  }
  snapshotRef.current =
    draft && deviceId
      ? {
          deviceId,
          sessionId: draft.id,
          epoch: 1,
          seq: 0,
          mode,
          done,
          total: 16,
          station: currentStation,
          restEndsAt,
          key,
        }
      : null;
  deviceIdRef.current = deviceId;

  const postMirror = useCallback(
    async (payload: Record<string, unknown>, keepalive = false) => {
      const res = await fetch('/api/native/watch/mirror', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-account': userId },
        cache: 'no-store',
        keepalive,
        body: JSON.stringify(payload),
      });
      return res;
    },
    [userId],
  );

  const sendSnapshot = useCallback(
    async (force: boolean) => {
      if (!enabledRef.current) return;
      const snap = snapshotRef.current;
      if (!snap || !snap.deviceId || snap.mode === 'ended') return;
      if (!force && lastKeyRef.current === snap.key) return;
      if (sessionRef.current !== snap.sessionId) {
        sessionRef.current = snap.sessionId;
        seqRef.current = 0;
      }
      seqRef.current += 1;
      const payload = {
        deviceId: snap.deviceId,
        sessionId: snap.sessionId,
        epoch: snap.epoch,
        seq: seqRef.current,
        mode: snap.mode,
        done: snap.done,
        total: snap.total,
        station: snap.station,
        restEndsAt: snap.restEndsAt,
      };
      lastKeyRef.current = snap.key;
      try {
        const res = await postMirror(payload);
        if (!res.ok) {
          if (res.status === 409) {
            setStatus('Another tab sent a newer update for this session.');
            return;
          }
          const json = (await res.json().catch(() => null)) as { error?: string } | null;
          setError(json?.error ?? 'Could not update the watch mirror.');
          setStatus(null);
          return;
        }
        setError(null);
        setStatus(`Mirroring · last update sent ${new Date().toLocaleTimeString()}`);
      } catch {
        setError('Could not reach the server to update the watch mirror.');
        setStatus(null);
      }
    },
    [postMirror],
  );

  const clearMirror = useCallback(
    async (targetDeviceId: string, keepalive = false) => {
      if (!targetDeviceId) return;
      try {
        await postMirror({ deviceId: targetDeviceId, disabled: true }, keepalive);
      } catch {
        // Expiry (60s) bounds a failed clear; the watch also shows stale.
      }
    },
    [postMirror],
  );

  const setEnabled = useCallback(
    (next: boolean) => {
      if (next && !deviceIdRef.current) return;
      enabledRef.current = next;
      setEnabledState(next);
      if (!next) {
        lastKeyRef.current = null;
        const target = deviceIdRef.current;
        setStatus(null);
        setError(null);
        void clearMirror(target);
      }
    },
    [clearMirror],
  );

  // Send immediately on enable and on every meaningful draft change; send a
  // restrained 20s heartbeat only while the active session stays in foreground.
  useEffect(() => {
    if (!enabled || !deviceId || !draft) return;
    const sessionId = draft.id;
    const targetDevice = deviceId;
    lastKeyRef.current = null;
    void sendSnapshot(true);
    const heartbeat = window.setInterval(() => {
      if (document.visibilityState === 'visible') void sendSnapshot(true);
    }, HEARTBEAT_MS);
    const onPageHide = () => {
      void clearMirror(targetDevice, true);
    };
    window.addEventListener('pagehide', onPageHide);
    return () => {
      window.clearInterval(heartbeat);
      window.removeEventListener('pagehide', onPageHide);
      void clearMirror(targetDevice, true);
      // Session changed/left: force a fresh send if the same hook stays enabled.
      if (sessionRef.current === sessionId) {
        sessionRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, deviceId, draft?.id]);

  useEffect(() => {
    if (!enabled || !deviceId || !draft) return;
    void sendSnapshot(false);
    // The key covers station/variant/machine/progress/rest-deadline/mode.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, enabled, deviceId]);

  return {
    devices,
    deviceId,
    setDeviceId: (id: string) => {
      setDeviceId(id);
      setDevices((current) => current);
    },
    enabled,
    setEnabled,
    status,
    error,
  };
}
