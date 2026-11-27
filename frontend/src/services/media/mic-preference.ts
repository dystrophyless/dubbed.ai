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

export function forgetMicrophone(accountId: string): void {
  try {
    localStorage.removeItem(key(accountId));
  } catch {
    // Storage may be disabled or unavailable.
  }
}
