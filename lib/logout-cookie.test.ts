// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';
import { LOGOUT_PENDING_COOKIE, SESSION_TTL_SECONDS } from './auth-constants';
import { clearLogoutPendingCookie, setLogoutPendingCookie } from './logout-cookie';

it('keeps an offline sign-out pending for the full session lifetime, then allows explicit removal', () => {
  const setter = vi.spyOn(document, 'cookie', 'set');
  try {
    setLogoutPendingCookie();
    expect(setter).toHaveBeenLastCalledWith(
      expect.stringContaining(
        `${LOGOUT_PENDING_COOKIE}=1; Path=/; SameSite=Lax; Max-Age=${SESSION_TTL_SECONDS}`,
      ),
    );
    clearLogoutPendingCookie();
    expect(setter).toHaveBeenLastCalledWith(
      expect.stringContaining(`${LOGOUT_PENDING_COOKIE}=; Path=/; SameSite=Lax; Max-Age=0`),
    );
  } finally {
    setter.mockRestore();
    clearLogoutPendingCookie();
  }
});
