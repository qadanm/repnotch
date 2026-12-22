'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Check, Copy, Link2, RefreshCw, ShieldCheck, Smartphone, Trash2 } from 'lucide-react';
import { Card, CardContent, CardHeader } from '@/components/ui/card';

interface DeviceView {
  id: string;
  name: string;
  sourceId: string;
  tokenLast4: string;
  scopes: string[];
  bodyMassOptIn: boolean;
  createdAt: string;
  lastUsedAt: string | null;
}

interface Challenge {
  challenge: string;
  code: string;
  expiresAt: number;
  qr: string;
  host: string;
}

function formatCountdown(seconds: number): string {
  const safe = Math.max(0, seconds);
  return `${Math.floor(safe / 60)}:${String(safe % 60).padStart(2, '0')}`;
}

// Settings > Apple Health companion. Pairing is created by an authenticated
// browser request and displayed locally as a QR code (generated client-side,
// never via a remote image service) plus an 8-character manual code. The raw
// challenge/code/token are never logged; only a 4-char token suffix appears in
// the paired-device list. Existing Apple Health file import stays available.
export function NativeHealthSection({ userId }: { userId: string }) {
  const t = useTranslations('machines.nativeHealth');
  const [devices, setDevices] = useState<DeviceView[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [revoking, setRevoking] = useState<string | null>(null);
  const [pairing, setPairing] = useState<Challenge | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [copied, setCopied] = useState(false);
  const hostRef = useRef('');

  const loadDevices = useCallback(async () => {
    try {
      const res = await fetch('/api/native/devices', { cache: 'no-store' });
      if (!res.ok) throw new Error('load failed');
      const json = (await res.json()) as { devices?: DeviceView[] };
      setDevices(json.devices ?? []);
      setError(null);
    } catch {
      setError(t('loadError'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void loadDevices();
  }, [loadDevices]);

  useEffect(() => {
    if (!pairing) return;
    const timer = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(timer);
  }, [pairing]);

  useEffect(() => {
    hostRef.current = window.location.origin;
  }, []);

  const remaining = pairing ? Math.max(0, Math.ceil((pairing.expiresAt - now) / 1000)) : 0;
  const expired = pairing != null && remaining === 0;

  async function startPairing() {
    if (busy) return;
    setBusy(true);
    setError(null);
    setCopied(false);
    try {
      const res = await fetch('/api/native/pairing/challenge', {
        method: 'POST',
        headers: { 'x-account': userId },
      });
      const json = (await res.json().catch(() => null)) as {
        challenge?: string;
        code?: string;
        expiresAt?: string;
      } | null;
      if (!res.ok || !json?.challenge || !json.code || !json.expiresAt) {
        throw new Error('challenge failed');
      }
      const host = hostRef.current || window.location.origin;
      const qrPayload = `repnotch://pair?host=${encodeURIComponent(host)}&challenge=${encodeURIComponent(json.challenge)}`;
      const QRCode = (await import('qrcode')).default;
      const qr = await QRCode.toDataURL(qrPayload, {
        width: 480,
        margin: 1,
        errorCorrectionLevel: 'M',
        color: { dark: '#141716', light: '#ffffff' },
      });
      const expiresAt = Date.parse(json.expiresAt);
      setNow(Date.now());
      setPairing({
        challenge: json.challenge,
        code: json.code,
        expiresAt: Number.isFinite(expiresAt) ? expiresAt : Date.now() + 5 * 60_000,
        qr,
        host,
      });
    } catch {
      setError(t('challengeError'));
      setPairing(null);
    } finally {
      setBusy(false);
    }
  }

  async function revokeDevice(id: string) {
    setRevoking(id);
    try {
      await fetch(`/api/native/devices/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: { 'x-account': userId },
      });
      await loadDevices();
    } finally {
      setRevoking(null);
    }
  }

  async function revokeAll() {
    setRevoking('all');
    try {
      await fetch('/api/native/devices', {
        method: 'DELETE',
        headers: { 'x-account': userId },
      });
      await loadDevices();
    } finally {
      setRevoking(null);
    }
  }

  async function copyCode() {
    if (!pairing) return;
    try {
      await navigator.clipboard.writeText(pairing.code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard may be unavailable on non-secure contexts; the code stays visible.
    }
  }

  return (
    <Card>
      <CardHeader className="pb-3">
        <h2 className="flex items-center gap-2 text-base font-semibold">
          <Smartphone className="size-4" aria-hidden="true" />
          {t('title')}
        </h2>
      </CardHeader>
      <CardContent className="grid gap-4 text-sm">
        <p className="leading-relaxed text-muted-foreground">{t('description')}</p>
        <p className="text-xs leading-relaxed text-muted-foreground">{t('fileImportNote')}</p>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void startPairing()}
            disabled={busy}
            className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
          >
            <Link2 className="size-4" aria-hidden="true" />
            {busy ? t('scanning') : t('pairButton')}
          </button>
          <button
            type="button"
            onClick={() => void loadDevices()}
            className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-border px-3 text-sm font-semibold hover:bg-secondary"
          >
            <RefreshCw className="size-4" aria-hidden="true" />
            {t('refresh')}
          </button>
        </div>

        {pairing && (
          <div className="grid gap-4 rounded-xl border border-border bg-background p-4 sm:grid-cols-[auto_minmax(0,1fr)]">
            <div className="grid justify-items-center gap-2">
              {expired ? (
                <div className="flex size-[220px] items-center justify-center rounded-xl border border-dashed border-border p-4 text-center text-sm text-muted-foreground">
                  {t('expired')}
                </div>
              ) : (
                // eslint-disable-next-line @next/next/no-img-element -- locally generated data URL, never fetched
                <img
                  src={pairing.qr}
                  alt={t('qrLabel')}
                  width={220}
                  height={220}
                  className="size-[220px] rounded-xl border border-border bg-white p-1"
                />
              )}
            </div>
            <div className="grid min-w-0 content-start gap-2">
              <p
                role="status"
                aria-live="polite"
                className={[
                  'text-sm font-semibold',
                  expired ? 'text-[hsl(var(--accent-text))]' : 'text-foreground',
                ].join(' ')}
              >
                {expired ? t('expired') : t('pairingFor', { time: formatCountdown(remaining) })}
              </p>
              <div className="grid gap-1">
                <span className="font-mono text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                  {t('manualCode')}
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  <code
                    data-testid="native-pairing-code"
                    className="rounded-lg border border-border bg-card px-3 py-2 font-mono text-xl font-bold tracking-[0.18em]"
                  >
                    {pairing.code.slice(0, 4)}-{pairing.code.slice(4)}
                  </code>
                  <button
                    type="button"
                    onClick={() => void copyCode()}
                    className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-border px-3 text-xs font-semibold hover:bg-secondary"
                  >
                    {copied ? (
                      <Check className="size-4" aria-hidden="true" />
                    ) : (
                      <Copy className="size-4" aria-hidden="true" />
                    )}
                    {copied ? t('copied') : t('copyCode')}
                  </button>
                </div>
              </div>
              <p className="text-xs leading-relaxed text-muted-foreground">
                {t('hostNote', { host: pairing.host })}
              </p>
            </div>
          </div>
        )}

        {error && (
          <p role="alert" className="font-semibold text-[hsl(var(--accent-text))]">
            {error}
          </p>
        )}

        <div className="grid gap-2 border-t border-border pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display text-base font-bold">{t('devicesTitle')}</h3>
            {devices.length > 0 && (
              <button
                type="button"
                onClick={() => void revokeAll()}
                disabled={revoking != null}
                className="inline-flex min-h-11 items-center rounded-lg border border-border px-3 text-xs font-semibold hover:bg-secondary disabled:opacity-50"
              >
                {t('revokeAll')}
              </button>
            )}
          </div>
          {loading ? (
            <p className="text-muted-foreground">{t('scanning')}</p>
          ) : devices.length === 0 ? (
            <p className="text-muted-foreground">{t('noDevices')}</p>
          ) : (
            <ul className="grid gap-2">
              {devices.map((device) => (
                <li
                  key={device.id}
                  data-testid="native-device-row"
                  className="grid gap-2 rounded-xl border border-border bg-background p-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="break-words font-semibold">{device.name}</p>
                      <p className="font-mono text-[11px] text-muted-foreground">
                        {t('sourceId')}: {device.sourceId.slice(0, 8)}… · token …{device.tokenLast4}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void revokeDevice(device.id)}
                      disabled={revoking != null}
                      className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-border px-3 text-xs font-semibold hover:bg-secondary disabled:opacity-50"
                    >
                      <Trash2 className="size-4" aria-hidden="true" />
                      {revoking === device.id ? '…' : t('revoke')}
                    </button>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {t('pairedOn')} {new Date(device.createdAt).toLocaleDateString()} ·{' '}
                    {t('lastUsed')}:{' '}
                    {device.lastUsedAt
                      ? new Date(device.lastUsedAt).toLocaleString()
                      : t('neverUsed')}
                  </p>
                  <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <ShieldCheck className="size-3.5 shrink-0" aria-hidden="true" />
                    {device.bodyMassOptIn ? t('bodyMassOn') : t('bodyMassOff')}
                  </p>
                </li>
              ))}
            </ul>
          )}
          <p className="text-xs leading-relaxed text-muted-foreground">{t('scopeNote')}</p>
          <p className="text-xs leading-relaxed text-muted-foreground">{t('experimentalNote')}</p>
        </div>
      </CardContent>
    </Card>
  );
}
