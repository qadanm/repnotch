export function canonical(value: unknown): string;
export function fingerprint(value: unknown): string;
export function receiptDecision(
  req: { owner: string; generation: number; opId: string; body: unknown },
  row:
    | {
        owner: string;
        generation: number;
        opId: string;
        fingerprint: string;
        state: string;
        sessionId?: string;
        reviewId?: string;
      }
    | null
    | undefined,
  currentGeneration: number,
): { state: string; sessionId?: string; reviewId?: string };
export function resolutionDecision(
  req: { owner: string; reviewId: string; key: string; body: Record<string, unknown> },
  review:
    | {
        owner: string;
        id: string;
        state: string;
        resolutionKey?: string | null;
        resolutionFingerprint?: string | null;
        targetId?: string | null;
        targetRevision?: number | null;
        targetKind?: string | null;
        sourceIdentity?: string | null;
      }
    | null
    | undefined,
  target:
    | {
        owner: string;
        id: string;
        revision: number;
        kind: string;
        finished: boolean;
        provenance?: string | null;
        sourceIdentity?: string | null;
      }
    | null
    | undefined,
): 'not_found' | 'replay' | 'conflict' | 'apply';
export function relinkPortable(
  payload: Record<string, unknown>,
  refs: Record<string, number>,
  links: readonly string[],
  allowed: readonly string[],
): Record<string, unknown>;
