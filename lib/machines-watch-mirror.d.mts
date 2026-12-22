export interface WatchMirrorSnapshot {
  v: 1;
  sessionId: string;
  epoch: number;
  seq: number;
  sentAt: number;
  expiresAt: number;
  mode: 'station' | 'rest' | 'review' | 'ended';
  done: number;
  total: number;
  station: string;
  restEndsAt: number | null;
}
export function validateMirror(snapshot: unknown): snapshot is WatchMirrorSnapshot;
export function acceptMirror(
  current: WatchMirrorSnapshot | null | undefined,
  next: unknown,
  expected: { sessionId: string; epoch: number; now: number },
): WatchMirrorSnapshot | null | undefined;
export function mirrorState(
  snapshot: WatchMirrorSnapshot | null | undefined,
  now: number,
): { kind: 'idle' | 'stale' | 'station' | 'rest' | 'review'; remainingMs: number | null };
