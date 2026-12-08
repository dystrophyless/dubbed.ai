const key = (accountId: string) => `dubbed.mic.${accountId}`;

export type MicChoice = { deviceId: string; label: string };

export function saveMicrophone(accountId: string, choice: MicChoice): boolean {
  try {
    localStorage.setItem(key(accountId), JSON.stringify(choice));
    return true;
  } catch {
    return false;
  }
}

export function loadMicrophone(accountId: string): MicChoice | null {
  try {
    const stored = localStorage.getItem(key(accountId));
    if (!stored) return null;
    if (!stored.startsWith("{")) return { deviceId: stored, label: "" };
    const choice = JSON.parse(stored) as Partial<MicChoice> | null;
    return choice && typeof choice.deviceId === "string" && typeof choice.label === "string"
      ? { deviceId: choice.deviceId, label: choice.label }
      : null;
  } catch {
    return null;
  }
}

/** Calls `onChange` with the stored choice when ANOTHER tab saves or clears this account's microphone. Returns the unsubscribe. */
export function subscribeMicrophone(accountId: string, onChange: (choice: MicChoice | null) => void): () => void {
  const listener = (event: StorageEvent) => {
    if (event.key === null || event.key === key(accountId)) onChange(loadMicrophone(accountId));
  };
  window.addEventListener("storage", listener);
  return () => window.removeEventListener("storage", listener);
}

export function forgetMicrophone(accountId: string): void {
  try {
    localStorage.removeItem(key(accountId));
  } catch {
    // Storage may be disabled or unavailable.
  }
}
