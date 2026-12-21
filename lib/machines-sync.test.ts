import { describe, expect, it } from 'vitest';
import {
  MAX_RETRYABLE_ATTEMPTS,
  buildLiftOperationBody,
  buildSetupOperationBody,
  buildWalkOperation,
  classifyResponse,
  parseOperationBody,
  retryDelayMs,
} from './machines-sync';
import { outboxKey } from './machines-store';

const UUID = '11111111-2222-4333-8444-555555555555';

describe('outbox operation helpers', () => {
  it('keys entries by account and operation UUID', () => {
    expect(outboxKey('user-a', UUID)).toBe(`user-a|${UUID}`);
  });

  it('builds an immutable walk body with the client event time', () => {
    const { opId, body } = buildWalkOperation({ miles: 0.5, minutes: 10, at: 123456, id: UUID });
    expect(opId).toBe(UUID);
    expect(JSON.parse(body)).toEqual({
      kind: 'walk',
      id: UUID,
      miles: 0.5,
      minutes: 10,
      at: 123456,
    });
  });

  it('builds lift and setup bodies without dropping fields', () => {
    const lift = JSON.parse(
      buildLiftOperationBody(UUID, [
        {
          station: 'leg-press',
          variant: 'standard',
          machineNumber: '',
          lb: 50,
          reps: 12,
          easy: true,
          at: 10,
        },
      ]),
    );
    expect(lift).toMatchObject({ kind: 'lift', id: UUID });
    expect(lift.sets[0]).toMatchObject({ station: 'leg-press', lb: 50, easy: true, at: 10 });
    const setup = JSON.parse(
      buildSetupOperationBody({
        id: UUID,
        station: 'leg-press',
        variant: 'alternative',
        machineNumber: '2',
        seat: '4',
        adjustments: 'Pad',
        stepLb: 5,
        stackPinsLb: [50, 55],
      }),
    );
    expect(setup).toMatchObject({ kind: 'setup', station: 'leg-press', variant: 'alternative' });
  });

  it('parses operation bodies to their endpoint and rejects malformed ones', () => {
    const walk = buildWalkOperation({ miles: 1, minutes: 20, at: 5, id: UUID });
    expect(parseOperationBody({ kind: 'walk', body: walk.body })?.endpoint).toBe('/api/machines');
    const setupBody = buildSetupOperationBody({
      id: UUID,
      station: 'leg-press',
      variant: 'standard',
      machineNumber: '',
      seat: '',
      adjustments: '',
      stepLb: null,
      stackPinsLb: [],
    });
    expect(parseOperationBody({ kind: 'setup', body: setupBody })?.endpoint).toBe(
      '/api/machines/setup',
    );
    expect(parseOperationBody({ kind: 'lift', body: 'not json' })).toBeNull();
    expect(parseOperationBody({ kind: 'lift', body: '{"kind":"walk"}' })).toBeNull();
    expect(parseOperationBody({ kind: 'setup', body: '{"kind":"setup"}' })).toBeNull();
  });
});

describe('outbox response and retry policy', () => {
  it('uses bounded exponential backoff and honours Retry-After', () => {
    expect(retryDelayMs(1)).toBe(2000);
    expect(retryDelayMs(2)).toBe(4000);
    expect(retryDelayMs(10)).toBe(60_000);
    expect(retryDelayMs(1, 3)).toBe(3000);
    expect(retryDelayMs(1, 10000)).toBe(600_000);
  });

  it('treats a 2xx with the original id or setup as saved', () => {
    expect(classifyResponse('lift', 200, { id: 's1' }, null, 1)).toMatchObject({
      outcome: 'saved',
      serverId: 's1',
    });
    expect(classifyResponse('walk', 200, { id: 's2' }, null, 1)).toMatchObject({
      outcome: 'saved',
      serverId: 's2',
    });
    expect(classifyResponse('setup', 200, { setup: { key: 'k' } }, null, 1).outcome).toBe('saved');
    // A malformed 2xx is retried, never trusted as saved.
    expect(classifyResponse('lift', 200, { ok: true }, null, 1).outcome).toBe('retry');
    expect(classifyResponse('lift', 200, null, null, 1).outcome).toBe('retry');
    expect(classifyResponse('setup', 200, { id: 'x' }, null, 1).outcome).toBe('retry');
  });

  it('keeps permanent 4xx as action-required without automatic retries', () => {
    for (const status of [400, 409, 422, 404]) {
      const result = classifyResponse('lift', status, { error: 'bad data' }, null, 1);
      expect(result.outcome).toBe('action-required');
      expect(result.error).toBe('bad data');
    }
    expect(classifyResponse('lift', 401, { error: 'Unauthorized' }, null, 1).outcome).toBe(
      'action-required',
    );
    expect(
      classifyResponse('lift', 400, { error: 'bad' }, null, MAX_RETRYABLE_ATTEMPTS).outcome,
    ).toBe('action-required');
  });

  it('retries 408, 429 and 5xx with a bounded attempt count', () => {
    expect(
      classifyResponse('walk', 429, { error: 'slow', retryAfterSec: 7 }, null, 1),
    ).toMatchObject({
      outcome: 'retry',
      retryAfterSec: 7,
    });
    expect(classifyResponse('walk', 429, null, '4', 1)).toMatchObject({
      outcome: 'retry',
      retryAfterSec: 4,
    });
    expect(classifyResponse('lift', 408, null, null, 1).outcome).toBe('retry');
    expect(classifyResponse('lift', 503, { error: 'down' }, null, 1).outcome).toBe('retry');
    expect(
      classifyResponse('lift', 503, { error: 'down' }, null, MAX_RETRYABLE_ATTEMPTS).outcome,
    ).toBe('action-required');
    expect(
      classifyResponse('lift', 429, { error: 'slow' }, null, MAX_RETRYABLE_ATTEMPTS).outcome,
    ).toBe('action-required');
  });
});
