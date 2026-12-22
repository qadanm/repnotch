// Synchronous privacy fail-close for logout/account switches. Replaces the
// current document with the same public generic shell as /offline.html before
// any navigation is attempted. If the navigation cannot complete (for example
// WebKit refusing an offline navigation), no previous-account DOM remains and
// React's detached root cannot reassert it.
const SHELL = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
    <meta name="theme-color" content="#f4f1e9" />
    <meta name="robots" content="noindex" />
    <title>Offline · Repnotch</title>
    <style>
      :root { color-scheme: light; --ink: #171714; --paper: #f4f1e9; --muted: #67645b; --line: #d7d1c4; --card: #fbf9f4; }
      @media (prefers-color-scheme: dark) { :root { color-scheme: dark; --ink: #f3efe5; --paper: #141412; --muted: #b3ada0; --line: #3b382f; --card: #1d1c18; } }
      * { box-sizing: border-box; }
      body { margin: 0; min-height: 100svh; display: grid; place-items: center; padding: 24px; background: var(--paper); color: var(--ink); font: 16px/1.5 ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif; }
      main { width: min(100%, 30rem); padding: clamp(24px, 6vw, 40px); border: 1px solid var(--line); border-radius: 24px; background: var(--card); }
      .label { margin: 0 0 14px; font: 700 11px/1.2 ui-monospace, SFMono-Regular, Menlo, monospace; letter-spacing: 0.12em; text-transform: uppercase; color: var(--muted); }
      h1 { margin: 0 0 12px; font-size: clamp(2rem, 8vw, 2.75rem); line-height: 1.04; letter-spacing: -0.035em; }
      p { margin: 0 0 18px; color: var(--muted); }
      .note { padding: 12px 14px; border: 1px solid var(--line); border-radius: 14px; color: var(--ink); font-size: 0.92rem; }
      a { display: inline-flex; align-items: center; justify-content: center; min-height: 48px; margin-top: 20px; padding: 0 20px; border-radius: 12px; background: var(--ink); color: var(--paper); font-weight: 700; text-decoration: none; }
    </style>
  </head>
  <body>
    <main>
      <p class="label">Repnotch · Offline shell</p>
      <h1>You’re offline.</h1>
      <p>This new tab has no Repnotch app loaded. Nothing private from another account or session is shown here.</p>
      <p class="note">Your unfinished draft and queued entries remain in this device’s account-scoped storage. Reconnect and open Repnotch to continue them. If you signed out while offline, the next connection completes sign-out before loading your account.</p>
      <a href="/">Try again</a>
    </main>
  </body>
</html>`;

export function renderFailClosedShell(): void {
  if (typeof document === 'undefined') return;
  try {
    document.open();
    document.write(SHELL);
    document.close();
  } catch {
    // If document replacement is unavailable, still clear the private DOM.
    try {
      if (document.body) document.body.textContent = 'You’re offline. Reconnect and open Repnotch.';
    } catch {
      // Nothing else can be done synchronously; navigation/TTL still apply.
    }
  }
}
