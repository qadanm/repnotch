// Server helpers for the optional native iPhone companion. Raw pairing
// challenges, short codes and bearer tokens are never stored or logged; only
// hashes (and a 4-char token suffix for the browser UI) live in PostgreSQL.
import { createHash, createHmac, randomBytes } from 'node:crypto';
import { ApiError } from '@/lib/api';
import { db } from '@/lib/db';

export const PAIRING_TTL_MS = 5 * 60 * 1000;
export const NATIVE_SCOPES = ['health:import', 'health:receipt:read'] as const;
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no I/O/0/1

function sha256(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

function codePepper(): string {
  return (
    process.env.NATIVE_PAIR_CODE_SECRET ??
    process.env.JWT_SECRET ??
    'repnotch-self-host-pairing-code-pepper'
  );
}

export function hashChallenge(challenge: string): string {
  return sha256(`repnotch-native-challenge:${challenge}`);
}

export function hashPairingCode(normalizedCode: string): string {
  return createHmac('sha256', codePepper())
    .update(`repnotch-native-code:${normalizedCode}`)
    .digest('hex');
}

export function normalizePairingCode(input: string): string | null {
  const normalized = input.toUpperCase().replace(/[\s-]/g, '');
  return /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{8}$/.test(normalized) ? normalized : null;
}

export function hashDeviceToken(token: string): string {
  return sha256(`repnotch-native-token:${token}`);
}

export function generatePairingChallenge(): { challenge: string; code: string } {
  const challenge = randomBytes(32).toString('base64url');
  const bytes = randomBytes(8);
  let code = '';
  for (let i = 0; i < 8; i += 1) code += CODE_ALPHABET[bytes[i]! % CODE_ALPHABET.length];
  return { challenge, code };
}

export function generateDeviceToken(): string {
  return randomBytes(32).toString('base64url');
}

export function nativeDeviceView(device: {
  id: string;
  name: string;
  sourceId: string;
  tokenLast4: string;
  scopes: string[];
  bodyMassOptIn: boolean;
  createdAt: Date;
  lastUsedAt: Date | null;
}) {
  return {
    id: device.id,
    name: device.name,
    sourceId: device.sourceId,
    tokenLast4: device.tokenLast4,
    scopes: device.scopes,
    bodyMassOptIn: device.bodyMassOptIn,
    createdAt: device.createdAt.toISOString(),
    lastUsedAt: device.lastUsedAt?.toISOString() ?? null,
  };
}

export function receiptJson(receipt: {
  operationId: string;
  kind: string;
  status: string;
  reason: string | null;
  sessionId: string | null;
  bodyweightEntryId: string | null;
  fingerprint: string;
  reviewId?: string | null;
  protocolVersion?: number;
  createdAt: Date;
}) {
  return {
    operationId: receipt.operationId,
    kind: receipt.kind,
    status: receipt.status,
    ...(receipt.reason ? { reason: receipt.reason } : {}),
    ...(receipt.sessionId ? { sessionId: receipt.sessionId } : {}),
    ...(receipt.bodyweightEntryId ? { bodyweightEntryId: receipt.bodyweightEntryId } : {}),
    fingerprint: receipt.fingerprint,
    ...(receipt.reviewId ? { reviewId: receipt.reviewId } : {}),
    ...(receipt.protocolVersion !== undefined ? { protocolVersion: receipt.protocolVersion } : {}),
    createdAt: receipt.createdAt.toISOString(),
  };
}

export interface AuthenticatedNativeDevice {
  id: string;
  userId: string;
  sourceId: string;
  bodyMassOptIn: boolean;
  scopes: string[];
  tokenLast4: string;
  name: string;
  tokenHash: string;
  epoch: number;
  deviceId: string;
  accountBinding: string | null;
}

// Bearer-only authentication for native endpoints. No cookie/session is
// accepted here, no wildcard CORS is returned, and a revoked token fails 401.
export async function requireNativeDevice(
  req: Request,
  requiredScope: (typeof NATIVE_SCOPES)[number],
): Promise<AuthenticatedNativeDevice> {
  const header = req.headers.get('authorization') ?? '';
  const match = /^Bearer ([A-Za-z0-9_-]{32,128})$/.exec(header);
  if (!match) throw new ApiError(401, 'A valid paired-device token is required.');
  const tokenHash = hashDeviceToken(match[1]!);
  const device = await db.nativeDevice.findUnique({
    where: { tokenHash },
    select: {
      id: true,
      userId: true,
      sourceId: true,
      bodyMassOptIn: true,
      scopes: true,
      tokenLast4: true,
      name: true,
      revokedAt: true,
      tokenHash: true,
      epoch: true,
      deviceId: true,
      accountBinding: true,
    },
  });
  if (!device || device.revokedAt)
    throw new ApiError(401, 'This paired device was revoked or is invalid.');
  if (!device.scopes.includes(requiredScope))
    throw new ApiError(403, 'This device token lacks the required scope.');
  // Last-used telemetry is optional; never let it block a valid request.
  void db.nativeDevice
    .update({ where: { id: device.id }, data: { lastUsedAt: new Date() } })
    .catch(() => {});
  return {
    id: device.id,
    userId: device.userId,
    sourceId: device.sourceId,
    bodyMassOptIn: device.bodyMassOptIn,
    scopes: device.scopes,
    tokenLast4: device.tokenLast4,
    name: device.name,
    tokenHash: device.tokenHash,
    epoch: device.epoch,
    deviceId: device.deviceId ?? device.id,
    accountBinding: device.accountBinding,
  };
}

// Deployment proxy policy: X-Forwarded-For is only trusted to the configured
// number of proxy hops, counted from the RIGHT (the value appended by our
// reverse proxy). A client-supplied prefix can therefore never choose another
// bucket. Set REPNOTCH_TRUSTED_PROXY_HOPS=0 when the app is exposed directly.
export function trustedProxyHops(): number {
  const raw = process.env.REPNOTCH_TRUSTED_PROXY_HOPS;
  const parsed = raw === undefined ? 1 : Number(raw);
  if (!Number.isFinite(parsed) || parsed < 0) return 1;
  return Math.min(10, Math.floor(parsed));
}

export function clientIp(req: Request): string {
  const hops = trustedProxyHops();
  const forwarded = req.headers.get('x-forwarded-for');
  if (hops > 0 && forwarded) {
    const parts = forwarded
      .split(',')
      .map((part) => part.trim())
      .filter(Boolean);
    const chosen = parts[parts.length - hops];
    if (chosen) return chosen.slice(0, 64);
  }
  const real = req.headers.get('x-real-ip')?.trim();
  return real ? real.slice(0, 64) : 'local';
}

// Stable opaque identity of this database instance. Persisted in PostgreSQL at
// first use; never derived from hostname/env. Restoring the same database
// keeps it; a fresh database gets a new random value.
export async function getServerInstanceId(): Promise<string> {
  const existing = await db.serverInstance.findUnique({ where: { key: 'singleton' } });
  if (existing) return existing.instanceId;
  const instanceId = `inst_${randomBytes(16).toString('hex')}`;
  try {
    const created = await db.serverInstance.create({
      data: { key: 'singleton', instanceId },
    });
    return created.instanceId;
  } catch {
    const raced = await db.serverInstance.findUnique({ where: { key: 'singleton' } });
    if (raced) return raced.instanceId;
    throw new Error('Could not initialize server instance identity.');
  }
}

// Stable pseudonymous per-account binding (never email). Runs inside a
// transaction that already locked the user row.
export async function ensureAccountBinding(
  tx: Pick<typeof db, 'user'>,
  userId: string,
): Promise<string> {
  const current = await tx.user.findUnique({
    where: { id: userId },
    select: { nativeAccountBinding: true },
  });
  if (current?.nativeAccountBinding) return current.nativeAccountBinding;
  const binding = `acct_${randomBytes(16).toString('hex')}`;
  await tx.user.updateMany({
    where: { id: userId, nativeAccountBinding: null },
    data: { nativeAccountBinding: binding },
  });
  const updated = await tx.user.findUnique({
    where: { id: userId },
    select: { nativeAccountBinding: true },
  });
  if (!updated?.nativeAccountBinding) throw new ApiError(500, 'Could not bind native account.');
  return updated.nativeAccountBinding;
}

export function pairingBindingResponse(binding: {
  origin: string;
  instanceId: string;
  accountBinding: string;
  deviceId: string;
  epoch: number;
}) {
  return {
    protocolVersion: 2,
    origin: binding.origin,
    instanceId: binding.instanceId,
    accountBinding: binding.accountBinding,
    deviceId: binding.deviceId,
    epoch: binding.epoch,
  };
}

export function normalizedOrigin(req: Request): string {
  const url = new URL(req.url);
  // The server's externally visible origin comes from deployment headers when
  // present (reverse proxy), normalized without path/credentials.
  const forwardedHost = req.headers.get('x-forwarded-host')?.split(',')[0]?.trim();
  const forwardedProto = req.headers.get('x-forwarded-proto')?.split(',')[0]?.trim();
  const host = forwardedHost || req.headers.get('host') || url.host;
  const proto = forwardedProto || url.protocol.replace(':', '');
  return `${proto === 'https' ? 'https' : proto === 'http' ? 'http' : 'https'}://${host}`.toLowerCase();
}
