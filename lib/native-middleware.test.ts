import { describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { middleware } from '@/middleware';

const run = (path: string) => middleware(new NextRequest(`http://gymcoach.local:3000${path}`));

describe('native companion middleware boundaries', () => {
  it('allows cookie-less pairing and device bearer routes to reach their own auth', async () => {
    for (const path of [
      '/api/native/pair',
      '/api/native/connection',
      '/api/native/health-events',
      '/api/native/device',
      '/api/native/receipts/00000000-0000-4000-8000-000000000000',
      '/api/native/watch/projection',
    ]) {
      const res = await run(path);
      expect(res.headers.get('x-middleware-next'), path).toBe('1');
    }
  });

  it('keeps browser-authenticated native management routes behind the session', async () => {
    for (const path of [
      '/api/native/pairing/challenge',
      '/api/native/devices',
      '/api/native/devices/abc',
      '/api/native/reviews',
      '/api/native/reviews/abc/resolve',
      '/api/native/watch/mirror',
    ]) {
      const res = await run(path);
      expect(res.status, path).toBe(401);
    }
  });
});
