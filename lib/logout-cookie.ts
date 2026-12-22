import { LOGOUT_PENDING_COOKIE } from '@/lib/auth-constants';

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
  writeCookie('1', 86_400);
}

export function clearLogoutPendingCookie(): void {
  writeCookie('', 0);
}
