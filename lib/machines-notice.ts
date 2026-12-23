// Session-scoped handoff for the "saved" confirmation after finishing a
// Machine Day workout navigates from /machines back to Today. It is consumed
// once and never shown again after a hard reload or in another tab.
export const JUST_SAVED_KEY = 'repnotch.machine-just-saved';
export type JustSavedKind = 'lift' | 'walk' | 'cardio' | 'setup';

export const JUST_SAVED_EVENT = 'repnotch:machine-just-saved';

export function markMachineJustSaved(kind: JustSavedKind): void {
  try {
    if (typeof window === 'undefined') return;
    window.sessionStorage.setItem(JUST_SAVED_KEY, kind);
    // Same-tab notification covers a background flush that finishes just after
    // Today mounts. The marker is also consumed once on mount for the earlier
    // race where the save completed before navigation.
    window.dispatchEvent(new CustomEvent(JUST_SAVED_EVENT, { detail: { kind } }));
  } catch {
    // Storage/event unavailable: the saving screen simply skips the handoff notice.
  }
}

export function consumeMachineJustSaved(): JustSavedKind | null {
  try {
    if (typeof window === 'undefined') return null;
    const value = window.sessionStorage.getItem(JUST_SAVED_KEY);
    if (!value) return null;
    window.sessionStorage.removeItem(JUST_SAVED_KEY);
    return value === 'lift' || value === 'walk' || value === 'cardio' || value === 'setup'
      ? value
      : null;
  } catch {
    return null;
  }
}
