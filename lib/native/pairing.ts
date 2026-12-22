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
  };
}

export function clientIp(req: Request): string {
  const forwarded = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  return forwarded || req.headers.get('x-real-ip') || 'local';
}
