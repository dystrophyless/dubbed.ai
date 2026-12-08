const pending = new Map<string, Promise<void>>();

/** Serialize preparation money changes with registry deletion for this account. */
export function withAccountDataLock<T>(accountId: string, work: () => Promise<T>): Promise<T> {
  const locks = globalThis.navigator?.locks;
  if (locks?.request) return locks.request(`dubbed:account-data:${accountId}`, work);

  // The local fallback is also used by the Node adapter tests.
  const result = (pending.get(accountId) ?? Promise.resolve()).then(work);
  const tail = result.then(() => undefined, () => undefined);
  pending.set(accountId, tail);
  void tail.then(() => { if (pending.get(accountId) === tail) pending.delete(accountId); });
  return result;
}
