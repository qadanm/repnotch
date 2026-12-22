export type TodayKind =
  | 'loading'
  | 'recover'
  | 'resume'
  | 'view-session'
  | 'start'
  | 'walk'
  | 'overview';

export interface TodayAction {
  kind: TodayKind;
  enabled: boolean;
  draftId?: string;
}

export interface TodayInput {
  storage: 'loading' | 'ready' | 'failed';
  draft: { id: string } | null;
  liftedToday: boolean;
  plannedLift: boolean;
  walkEnabled: boolean;
  walkRemainingM: number;
}

export function todayAction(input: TodayInput): TodayAction;

export type SyncOperationStatus = 'queued' | 'pending' | 'syncing' | 'action-required' | 'saved';

export interface SyncOperation {
  status: SyncOperationStatus | string;
}

export type SyncState =
  | { kind: 'idle'; count: 0 }
  | { kind: 'syncing'; count: number }
  | { kind: 'pending'; count: number }
  | { kind: 'action-required'; count: number; actionRequired: number };

export function syncStatus(operations: readonly SyncOperation[]): SyncState;

export type CorrectionMode = 'draft' | 'amend-history' | 'reconcile-before-edit';
export function correctionMode(input: {
  draftId?: string | null;
  localId?: string | null;
  submitted: boolean;
  receipt?: { status?: string; sessionId?: string | null } | null;
}): CorrectionMode;

export interface PlannedDay {
  weekday: number;
  offsetDays: number;
  dateKey: string;
}

export function normalizeTrainingDays(days: readonly unknown[] | null | undefined): number[];
export function isTrainingDay(
  now: Date,
  trainingDays: readonly unknown[] | null | undefined,
): boolean;
export function nextPlannedDay(
  now: Date,
  trainingDays: readonly unknown[] | null | undefined,
): PlannedDay | null;
