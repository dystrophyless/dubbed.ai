import { IDBFactory } from "fake-indexeddb";
import { afterEach, expect, it, vi } from "vitest";

afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); });

function openFixture(factory: IDBFactory, name: string, version: number, seed: (db: IDBDatabase) => void) {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = factory.open(name, version);
    request.onupgradeneeded = () => seed(request.result);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function whileBlocked<T>(operation: Promise<T>) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    operation,
    new Promise<"still-blocked">((resolve) => { timer = setTimeout(() => resolve("still-blocked"), 300); }),
  ]).finally(() => clearTimeout(timer));
}

it("adds the Settings stores while preserving v1 accounts and sessions", async () => {
  const factory = new IDBFactory();
  vi.stubGlobal("indexedDB", factory);
  const { currentAccount, hashPassword, read, req } = await import("./auth-db");
  const account = {
    id: "demo", email: "legacy@example.com", passwordHash: await hashPassword("legacy-password"), google: null,
    stage: "active", createdAt: 1, activatedAt: 2, dataDb: "dubbed-mock",
  };
  const old = await openFixture(factory, "dubbed-mock-auth", 1, (database) => {
    const accounts = database.createObjectStore("accounts", { keyPath: "id" });
    accounts.createIndex("email", "email", { unique: true });
    accounts.put(account);
    database.createObjectStore("codes", { keyPath: ["accountId", "purpose"] });
    database.createObjectStore("sessions", { keyPath: "id" }).put({ id: "legacy", accountId: account.id, createdAt: 2, revokedAt: null });
    database.createObjectStore("throttle");
    database.createObjectStore("kv").put("legacy", "current");
  });
  try {
    expect(await whileBlocked(currentAccount().catch(() => "retryable"))).toBe("retryable");
    expect(await whileBlocked(currentAccount().catch(() => "retryable"))).toBe("retryable");
  } finally { old.close(); }
  await vi.waitFor(async () => { expect(await currentAccount()).toEqual(account); });
  expect(await read(["photos", "welcomed"], async (stores) =>
    Promise.all([req(stores.photos.count()), req(stores.welcomed.count())]))).toEqual([0, 0]);
  const newer = await whileBlocked(openFixture(factory, "dubbed-mock-auth", 3, () => undefined));
  try { expect(newer).not.toBe("still-blocked"); }
  finally { if (newer !== "still-blocked") newer.close(); }
  await expect(currentAccount()).rejects.toThrow("Auth storage unavailable.");
});

it("retries a blocked v2 data upgrade and preserves existing history and purchases", async () => {
  const factory = new IDBFactory();
  vi.stubGlobal("indexedDB", factory);
  const { signInTestDemo } = await import("./test-auth");
  const database = await import("./db");
  const purchase = { id: "legacy-purchase", state: "completed" };
  const history = { id: "legacy-history", kind: "adjustment", at: 12, amount: 7 };
  const account = { balance: 127, slotLimit: 2 };
  await signInTestDemo();
  const old = await openFixture(factory, "dubbed-mock", 2, (db) => {
    db.createObjectStore("kv").put(account, "account");
    db.createObjectStore("projects", { keyPath: "id" });
    db.createObjectStore("turns", { keyPath: ["projectId", "n"] });
    db.createObjectStore("takes", { keyPath: ["projectId", "n"] });
    db.createObjectStore("videos", { keyPath: "projectId" });
    db.createObjectStore("results", { keyPath: ["projectId", "number"] });
    db.createObjectStore("purchases", { keyPath: "id" }).put(purchase);
    const historyStore = db.createObjectStore("history", { keyPath: "id" });
    historyStore.createIndex("at", "at");
    historyStore.put(history);
  });
  try {
    expect(await whileBlocked(database.getAll("history").catch(() => "retryable"))).toBe("retryable");
    expect(await whileBlocked(database.getAll("history").catch(() => "retryable"))).toBe("retryable");
  } finally { old.close(); }
  await vi.waitFor(async () => { expect(await database.getAll("history")).toEqual([history]); });
  expect(await database.getAll("purchases")).toEqual([purchase]);
  expect(await database.get("kv", "account")).toEqual(account);
  expect(await database.getAll("cards")).toEqual([]);
  expect(await database.getAll("cardSetups")).toEqual([]);

  // Cached connections must release their handles on a subsequent external upgrade.
  const newer = await whileBlocked(openFixture(factory, "dubbed-mock", 4, () => undefined));
  try { expect(newer).not.toBe("still-blocked"); }
  finally { if (newer !== "still-blocked") newer.close(); }
  await expect(database.getAll("history")).rejects.toMatchObject({ name: "VersionError" });
});
