import { LOGOUT_PENDING_COOKIE, SESSION_TTL_SECONDS } from '@/lib/auth-constants';

// Browser-side offline sign-out marker. It is intentionally not a credential
// and grants nothing: its only server-side effect is to make middleware treat
// the request as signed out and clear both cookies on the next response.
function writeCookie(value: string, maxAge: number): void {
  if (typeof document === 'undefined') return;
  const secure =
    typeof window !== 'undefined' && window.location.protocol === 'https:' ? '; Secure' : '';
  document.cookie = `${LOGOUT_PENDING_COOKIE}=${value}; Path=/; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}

export function setLogoutPendingCookie(): void {
  // A phone can stay offline for days. The marker must cover the entire
  // remaining lifetime of the session it prevents from being reused.
  writeCookie('1', SESSION_TTL_SECONDS);
}

export function clearLogoutPendingCookie(): void {
  writeCookie('', 0);
}
