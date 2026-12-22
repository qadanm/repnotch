import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { signSession } from '@/lib/auth';
import { LOGOUT_PENDING_COOKIE, SESSION_COOKIE } from '@/lib/auth-constants';
import { middleware } from '@/middleware';

const ORIGIN = 'https://gym.example';

function request(path: string, cookies: Record<string, string> = {}, method = 'GET'): NextRequest {
  const cookie = Object.entries(cookies)
    .map(([name, value]) => `${name}=${value}`)
    .join('; ');
  return new NextRequest(ORIGIN + path, {
    method,
    headers: cookie ? { cookie } : {},
  });
}

function deletedCookies(res: Response): string[] {
  return res.headers.getSetCookie().map((line) => line.split('=')[0] ?? '');
}

function target(res: Response): string | null {
  const location = res.headers.get('location');
  return location === null ? null : location.replace(ORIGIN, '');
}

let session: string;

beforeEach(async () => {
  vi.stubEnv('JWT_SECRET', 'unit-test-secret-at-least-32-characters');
  session = await signSession({ userId: 'user-1', email: 'a@b.c' });
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('Phase 5 private auth/offline middleware policy', () => {
  it('marks authenticated pages and auth pages private, no-store', async () => {
    const page = await middleware(request('/', { [SESSION_COOKIE]: session }));
    expect(page.status).toBe(200);
    expect(page.headers.get('x-middleware-next')).toBe('1');
    expect(page.headers.get('cache-control')).toBe('private, no-store');

    const login = await middleware(request('/login'));
    expect(login.headers.get('x-middleware-next')).toBe('1');
    expect(login.headers.get('cache-control')).toBe('private, no-store');

    const api = await middleware(request('/api/machines', { [SESSION_COOKIE]: session }));
    expect(api.headers.get('cache-control')).toBe('private, no-store');
  });

  it('treats a pending offline-logout marker as signed out even with a valid session cookie', async () => {
    const cookies = { [SESSION_COOKIE]: session, [LOGOUT_PENDING_COOKIE]: '1' };

    const page = await middleware(request('/', cookies));
    expect(page.status).toBe(307);
    expect(target(page)).toBe('/login');
    expect(page.headers.get('cache-control')).toBe('private, no-store');
    expect(deletedCookies(page).sort()).toEqual([LOGOUT_PENDING_COOKIE, SESSION_COOKIE].sort());

    const login = await middleware(request('/login', cookies));
    expect(login.headers.get('x-middleware-next')).toBe('1');
    expect(target(login)).toBeNull();
    expect(login.headers.get('cache-control')).toBe('private, no-store');
    expect(deletedCookies(login).sort()).toEqual([LOGOUT_PENDING_COOKIE, SESSION_COOKIE].sort());

    const api = await middleware(request('/api/machines', cookies));
    expect(api.status).toBe(401);
    expect(api.headers.get('cache-control')).toBe('private, no-store');
    expect(deletedCookies(api).sort()).toEqual([LOGOUT_PENDING_COOKIE, SESSION_COOKIE].sort());
  });

  it('leaves login/register cookie replacement to the route so a failed sign-in stays signed out', async () => {
    const cookies = { [SESSION_COOKIE]: session, [LOGOUT_PENDING_COOKIE]: '1' };
    for (const path of ['/api/auth/login', '/api/auth/register']) {
      const res = await middleware(request(path, cookies, 'POST'));
      expect(res.headers.get('x-middleware-next')).toBe('1');
      expect(res.headers.get('cache-control')).toBe('private, no-store');
      // Middleware must not delete the session cookie here: the route overwrites
      // it on success, while a failure leaves the pending marker in place.
      expect(deletedCookies(res)).toEqual([]);
    }
  });

  it('clears an invalid or expired session cookie while redirecting to login', async () => {
    const res = await middleware(request('/history', { [SESSION_COOKIE]: 'not-a-token' }));
    expect(res.status).toBe(307);
    expect(target(res)).toBe('/login');
    expect(deletedCookies(res)).toContain(SESSION_COOKIE);
    expect(res.headers.get('cache-control')).toBe('private, no-store');
  });
});
