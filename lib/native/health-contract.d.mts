export type HealthEventKind = 'walk' | 'body-mass' | 'delete-walk' | 'delete-body-mass';
export interface HealthEvent {
  version: 1;
  operationId: string;
  source: 'apple-health';
  sourceId: string;
  kind: HealthEventKind;
  eventAt: string;
  payload: { endAt: string; distanceM: number | null } | { kg: number } | Record<string, never>;
}
export function validateHealthEvent(event: unknown): event is HealthEvent;
export function classifyHealthEvent(
  event: unknown,
  options?: { bodyMassOptIn?: boolean },
):
  | 'invalid'
  | 'permission-required'
  | 'review-missing-distance'
  | 'review-source-deletion'
  | 'review-import';
export function canonicalHealthEvent(event: HealthEvent): string;
export function healthReceiptDecision(
  incoming: unknown,
  previous: HealthEvent | null | undefined,
): 'invalid' | 'new' | 'duplicate' | 'conflict';
