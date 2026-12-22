import type { Worker } from "../../shared/types";

const privacyModeStorageKey = "arcane-agents.privacy-mode.v1";

// Privacy mode keeps the shape of a label (length, spacing, punctuation) but
// hides what it says, so a screenshot of the control room does not reveal
// what each character is working on.
export function maskPrivateText(text: string, privacyMode: boolean): string {
  return privacyMode ? text.replace(/[\p{L}\p{N}]/gu, "x") : text;
}

export function privateCharacterName(worker: Worker, privacyMode: boolean): string {
  return maskPrivateText(worker.displayName ?? worker.name, privacyMode);
}

export function loadPrivacyModeFromStorage(): boolean {
  if (typeof window === "undefined") {
    return false;
  }

  try {
    return window.localStorage.getItem(privacyModeStorageKey) === "on";
  } catch {
    return false;
  }
}

export function persistPrivacyMode(enabled: boolean): void {
  if (typeof window === "undefined") {
    return;
  }

  try {
    window.localStorage.setItem(privacyModeStorageKey, enabled ? "on" : "off");
  } catch {
    // ignore storage errors
  }
}
