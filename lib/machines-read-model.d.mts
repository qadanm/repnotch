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

export type DayPrimary =
  | 'verify-account'
  | 'loading'
  | 'recover-storage'
  | 'resume'
  | 'pending-finish'
  | 'review-finish'
  | 'view-session'
  | 'start'
  | 'walk'
  | 'start-optional';

export interface ProjectDayInput {
  ownerId: string | null;
  verifiedOwnerId: string | null;
  storage: 'loading' | 'ready' | 'failed';
  draft?: { userId?: string; id: string; sets?: number } | null;
  operations?: ReadonlyArray<{
    userId?: string;
    kind: string;
    status: string;
    serverId?: string | null;
    day?: string | null;
    eventAt?: number;
    complete?: boolean;
  }>;
  confirmedSessions?: ReadonlyArray<{
    sessionId: string;
    userId?: string;
    day: string;
    setCount: number;
    complete?: boolean;
    at: number;
  }>;
  today: string;
  plannedLift: boolean;
  walkEnabled: boolean;
  walkRemainingM: number;
}

export interface DayProjection {
  primary: DayPrimary;
  secondary: string | null;
  canCreateDraft: boolean;
  walkAvailable: boolean;
  draftId?: string;
  sessionId?: string;
  complete?: boolean;
  unresolvedFinish?: number;
}

export function projectDay(input: ProjectDayInput): DayProjection;
export function mayCreateNewDraft(input: {
  userId: string | null;
  draft: { userId?: string } | null;
  operations: ReadonlyArray<{
    userId?: string;
    kind: string;
    status: string;
    serverId?: string | null;
  }>;
}): 'account-mismatch' | 'resume-existing' | 'unresolved-finish' | 'create-explicitly';
export function walkTotals(input: {
  today: string;
  sessions: ReadonlyArray<{ sessionId: string; day: string; walkMeters: number }>;
  operations: ReadonlyArray<{
    kind: string;
    day?: string | null;
    walkMeters?: number;
    status: string;
    serverId?: string | null;
  }>;
}): { confirmed: number; pending: number; attention: number };
