// Persistent per-browser-tab identity for Machine Day draft leases and outbox
// claims. sessionStorage survives a reload of the same tab while a second tab
// gets its own id. Shared by Today's direct Start, the tracker and tests.
import { hasSecureCrypto } from '@/lib/machines-store';

export const MACHINE_TAB_STORAGE_KEY = 'gymcoach-machine-tab';

export function getMachineTabId(): string {
  try {
    const existing = window.sessionStorage.getItem(MACHINE_TAB_STORAGE_KEY);
    if (existing) return existing;
  } catch {
    // Session storage unavailable; fall back to an in-memory id for this page.
  }
  const fresh = hasSecureCrypto()
    ? crypto.randomUUID()
    : `tab-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  try {
    window.sessionStorage.setItem(MACHINE_TAB_STORAGE_KEY, fresh);
  } catch {
    // In-memory id still separates this page for its lifetime.
  }
  return fresh;
}

let memoryTabId: string | null = null;

// Stable in-memory fallback for callers that cannot rely on sessionStorage.
export function getMachineTabIdCached(): string {
  if (memoryTabId) return memoryTabId;
  memoryTabId = getMachineTabId();
  return memoryTabId;
}
