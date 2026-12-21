export interface DecisionWork {
  machine: string;
  load: number;
  reps: number;
  reserve: boolean | undefined | null;
}

export interface DecisionSlot {
  id: string;
  sets: DecisionWork[];
}

export type PinReason = 'new-machine' | 'check-stack' | 'repeat' | 'top' | 'gap' | 'one-notch';

export interface PinDecision {
  load: number | null;
  reason: PinReason;
}

export function nextPin(
  machine: string,
  stack: readonly number[],
  previous: readonly DecisionWork[],
): PinDecision;

export function defer<T extends { id: string; sets: readonly unknown[] }>(
  queue: readonly T[],
  id: string,
): T[];

export function isComplete(queue: readonly DecisionSlot[], plan: readonly string[]): boolean;

export function restLeft(end: number, now: number): number;
