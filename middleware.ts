import { NextResponse, type NextRequest } from 'next/server';
import { verifySession } from '@/lib/auth';
import { LOGOUT_PENDING_COOKIE, SESSION_COOKIE } from '@/lib/auth-constants';

// Routes reachable without a valid session.
// /api/auth/logout is public: replaying it without a cookie does nothing
// harmful and lets the client clear state even if the JWT has expired.
// /api/health is the container and uptime probe (exact path only): it answers
// a fixed ok/unavailable body and nothing else.
const PUBLIC_PATHS = new Set([
  '/login',
  '/signup',
  '/mcp',
  '/mcp/health',
  '/api/locale',
  '/api/health',
  '/api/auth/login',
  '/api/auth/register',
  '/api/auth/logout',
]);

// Native companion routes authenticated by their own one-time pairing
// challenge or bearer token instead of the browser session cookie. These must
// bypass the cookie middleware or a cookie-less companion can never pair,
// verify, read receipts/projections or post events. They never accept the
// session cookie as authorization; each route enforces its own credential.
function isNativeBearerOrPairingPath(pathname: string): boolean {
  return (
    pathname === '/api/native/pair' ||
    pathname === '/api/native/connection' ||
    pathname === '/api/native/health-events' ||
    pathname === '/api/native/device' ||
    pathname.startsWith('/api/native/receipts/') ||
    pathname === '/api/native/watch/projection'
  );
}

// Query parameters the login and signup pages accept: none, neither page reads
// any. A parameter added to these pages later must be listed here. Next.js's
// own `_rsc` key (on its client-side page requests) needs no entry: it is
// removed from the URL before the middleware sees it (checked on a production
// server: `/login?_rsc=...` is served, not redirected).
export const AUTH_PAGE_QUERY_ALLOWLIST: ReadonlySet<string> = new Set();

// An auth redirect of a request that is not a page read (a form POST sent by
// the browser itself) answers 303: the browser then fetches the target with a
// GET and no body. The default 307 would make it send the body, the password
// included, again to the new URL.
function redirectStatus(req: NextRequest): 303 | 307 {
  return req.method === 'GET' || req.method === 'HEAD' ? 307 : 303;
}

// The same URL without the parameters that are not in the allowlist, or null
// when there is nothing to remove (or the request is not a page read).
function withoutForeignQuery(req: NextRequest): URL | null {
  if (req.method !== 'GET' && req.method !== 'HEAD') return null;
  const url = req.nextUrl.clone();
  let removed = false;
  for (const name of [...url.searchParams.keys()]) {
    if (AUTH_PAGE_QUERY_ALLOWLIST.has(name)) continue;
    url.searchParams.delete(name);
    removed = true;
  }
  return removed ? url : null;
}

const NO_STORE = { key: 'Cache-Control', value: 'private, no-store' } as const;

function withNoStore(res: NextResponse): NextResponse {
  res.headers.set(NO_STORE.key, NO_STORE.value);
  return res;
}

// Clears stale auth cookies. For login/register endpoints only the pending
// logout marker is removed so the new session cookie set by the route wins.
function withCookiePolicy(
  res: NextResponse,
  pathname: string,
  pendingLogout: boolean,
  hadInvalidSession: boolean,
): NextResponse {
  if (pathname === '/api/auth/login' || pathname === '/api/auth/register') {
    // The route owns these cookies: on success it sets the new session and
    // clears the pending-logout marker; on failure the old marker stays so a
    // failed sign-in cannot silently re-enter the previous account.
    return withNoStore(res);
  }
  if (pendingLogout) {
    res.cookies.delete(SESSION_COOKIE);
    res.cookies.delete(LOGOUT_PENDING_COOKIE);
  } else if (hadInvalidSession) {
    res.cookies.delete(SESSION_COOKIE);
  }
  return withNoStore(res);
}

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  const isPublic = PUBLIC_PATHS.has(pathname) || isNativeBearerOrPairingPath(pathname);
  // An offline sign-out sets this short-lived, non-httpOnly marker before the
  // network logout request. While present the browser is treated as signed out
  // even if the old httpOnly session cookie is still in the jar, and the
  // response clears both cookies. This makes offline logout fail closed on the
  // next online request and prevents a stale tab/worker from reasserting the
  // previous owner.
  const pendingLogout = req.cookies.get(LOGOUT_PENDING_COOKIE)?.value === '1';
  const rawToken = req.cookies.get(SESSION_COOKIE)?.value;
  const session = !pendingLogout && rawToken ? await verifySession(rawToken) : null;
  const hadInvalidSession = rawToken !== undefined && session === null && !pendingLogout;
  const finish = (res: NextResponse) =>
    withCookiePolicy(res, pathname, pendingLogout, hadInvalidSession);

  if (isPublic) {
    if (pathname === '/login' || pathname === '/signup') {
      // Already signed in: send to the dashboard, without the query string.
      if (session) {
        const url = req.nextUrl.clone();
        url.pathname = '/';
        url.search = '';
        return finish(NextResponse.redirect(url, redirectStatus(req)));
      }
      // A query string on these pages is never ours. Before #593 a form
      // submitted before the page was interactive went out as a GET, with the
      // email and the password in it; an old cached copy of the page can still
      // do that. Answer with the bare page, so the address bar, the history
      // entry and the service worker cache never keep such a URL.
      const clean = withoutForeignQuery(req);
      if (clean) return finish(NextResponse.redirect(clean, redirectStatus(req)));
    }
    return finish(NextResponse.next());
  }

  if (!session) {
    // API: 401 JSON. Pages: redirect to /login.
    if (pathname.startsWith('/api/')) {
      return finish(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }));
    }
    // The login page takes no parameter, so nothing of the refused URL's
    // query string is carried over to it.
    const url = req.nextUrl.clone();
    url.pathname = '/login';
    url.search = '';
    return finish(NextResponse.redirect(url, redirectStatus(req)));
  }

  return finish(NextResponse.next());
}

export const config = {
  matcher: [
    // Exclude static resources and PWA assets. The retired /exercise-media
    // folder stays excluded too so an old frame URL answers 404 instead of
    // redirecting to /login (no such files are distributed any more).
    '/((?!_next/static|_next/image|exercise-media/|icons|brand|manifest.json|favicon.ico|offline.html|sw.js|workbox-|worker-|fallback-).*)',
  ],
};
