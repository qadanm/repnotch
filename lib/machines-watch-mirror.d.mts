export const MIRROR_MAX_TTL_MS: number;
export const MIRROR_CLOCK_SKEW_MS: number;
export type MirrorMode = 'station' | 'rest' | 'review' | 'ended';
export interface WatchMirrorSnapshot {
  v: 1;
  generation: number;
  mirrorId: string;
  sessionId: string;
  epoch: number;
  seq: number;
  sentAt: number;
  expiresAt: number;
  mode: MirrorMode;
  done: number;
  total: number;
  station: string;
  restEndsAt: number | null;
}
export interface WatchMirrorFence {
  generation: number;
  mirrorId: string | null;
  sessionId: string | null;
  epoch: number | null;
  ownerGeneration: number | null;
  active: boolean;
  stoppedAt: number | null;
  expiresAt: number | null;
}
export interface WatchMirrorLease {
  generation: number;
  mirrorId: string;
  sessionId: string;
  epoch: number;
  ownerGeneration: number;
  seq: number;
  expiresAt: number;
}
export interface MirrorReceiverState {
  generation: number;
  mirrorId: string | null;
  seq: number;
  clear: boolean;
  snapshot: WatchMirrorSnapshot | null;
}
export type MirrorEnvelope =
  | { kind: 'snapshot'; snapshot: WatchMirrorSnapshot }
  | { kind: 'clear'; generation: number; mirrorId: string };
export function validateMirror(snapshot: unknown): snapshot is WatchMirrorSnapshot;
export function validateMirrorFence(fence: unknown, now?: number): fence is WatchMirrorFence;
export function validateMirrorLease(lease: unknown): lease is WatchMirrorLease;
export function createMirrorReceiverState(): MirrorReceiverState;
export function applyMirrorEnvelope(
  state: MirrorReceiverState | null | undefined,
  envelope: MirrorEnvelope | null | undefined,
  nowMs?: number,
): { accepted: boolean; state: MirrorReceiverState };
export function acceptMirror(
  current: WatchMirrorSnapshot | null | undefined,
  next: unknown,
  expected?: { now: number; generation?: number },
): WatchMirrorSnapshot | null | undefined;
export function mirrorState(
  snapshot: WatchMirrorSnapshot | null | undefined,
  now: number,
): { kind: 'idle' | 'stale' | 'station' | 'rest' | 'review'; remainingMs: number | null };
