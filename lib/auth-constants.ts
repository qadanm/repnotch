// Shared cookie names for the session middleware and browser auth helpers.
// SESSION_COOKIE is re-exported from lib/auth.ts for existing imports.
export const SESSION_COOKIE = 'gymcoach-session';
export const LOGOUT_PENDING_COOKIE = 'repnotch-logout-pending';
export const SESSION_TTL_SECONDS = 60 * 60 * 24 * 30; // 30 days
