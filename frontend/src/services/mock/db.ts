/*
 * IndexedDB for the mock adapter (research R2): database `dubbed-mock`. Blobs (source video, takes, rendered results)
 * live here so they survive reloads. A BroadcastChannel tells other tabs what changed.
 */

import type { AccountScope, ChangeEvent, HistoryRow, ProjectId } from "../contracts";
import { balanceFromHistory, runAmount } from "../rules/credits";
import { currentAccount, type AuthAccount } from "./auth-db";
import * as authDb from "./auth-db";

export const WELCOME_CREDITS = 120;
export const welcomeRow = (at: number): HistoryRow => ({ id: "welcome", kind: "welcome", at, amount: WELCOME_CREDITS });

const DB_VERSION = 3;
export const STORES = ["kv", "projects", "turns", "takes", "videos", "results", "history", "purchases", "cards", "cardSetups"] as const;
export type StoreName = (typeof STORES)[number];

let dbPromise: Promise<IDBDatabase> | null = null;
let openedAccountId: string | null = null;
const blockedOpens = new Set<string>();
const deletedAccounts = new Set<string>();
const writeTransactions = new WeakMap<IDBDatabase, Set<IDBTransaction>>();
const activationSeeds = new Map<string, Promise<number>>();

function abortWrites(db: IDBDatabase) {
  for (const tx of writeTransactions.get(db) ?? []) {
    try { tx.abort(); } catch { /* already complete */ }
  }
}

export class DataAccessError extends Error {
  readonly reason: "guest" | "inactive" | "account-changed";
  constructor(reason: "guest" | "inactive" | "account-changed") {
    super("Active account required; reload after an account change.");
    this.name = "DataAccessError";
    this.reason = reason;
  }
}

/** The account whose data this tab has opened (R3); null until its first data access. */
export function currentAccountId(): string | null { return openedAccountId; }

type DataScope = AccountScope & { sessionId: string };
/** Bind long provider operations to the account and session that began them. */
export async function bindDataScope(scope?: AccountScope): Promise<DataScope> {
  return authDb.read(["kv", "sessions", "accounts"], async (s) => {
    const id = await authDb.req(s.kv.get("current")) as string | undefined;
    const session = id ? await authDb.req(s.sessions.get(id)) as authDb.AuthSession | undefined : undefined;
    const account = session ? await authDb.req(s.accounts.get(session.accountId)) as AuthAccount | undefined : undefined;
    if (!session || session.revokedAt !== null || !account || account.stage !== "active" ||
      deletedAccounts.has(account.id) || (scope && scope.accountId !== account.id) ||
      (scope && "sessionId" in scope && scope.sessionId !== session.id)) throw new DataAccessError("account-changed");
    return { accountId: account.id, sessionId: session.id };
  });
}

async function open(scope?: AccountScope): Promise<IDBDatabase> {
  const account = await currentAccount();
  if (!account || deletedAccounts.has(account.id)) throw new DataAccessError("guest");
  if (account.stage !== "active") throw new DataAccessError("inactive");
  // Never retarget an in-flight adapter to another account: R3 requires a full page reload.
  if ((scope && scope.accountId !== account.id) || (openedAccountId !== null && openedAccountId !== account.id)) {
    throw new DataAccessError("account-changed");
  }
  if (dbPromise) return dbPromise;
  const previousAccountId = openedAccountId;
  openedAccountId = account.id;
  const opening = connectAccountDb(account, () => {
    // Keep the account binding until this adapter is explicitly reset or reloaded.
    if (dbPromise === opening) dbPromise = null;
  }).catch((error: unknown) => {
    if (dbPromise === opening) {
      dbPromise = null;
      openedAccountId = previousAccountId;
    }
    throw error;
  });
  dbPromise = opening;
  return opening;
}

function connectAccountDb(account: AuthAccount, onVersionChange?: () => void): Promise<IDBDatabase> {
  const name = account.dataDb;
  if (blockedOpens.has(name)) return Promise.reject(new Error("Data storage upgrade blocked."));
  return new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(name, DB_VERSION);
    let blocked = false;
    req.onblocked = () => {
      blockedOpens.add(name);
      blocked = true;
      reject(new Error("Data storage upgrade blocked."));
    };
    req.onupgradeneeded = (event) => {
      const db = req.result;
      db.createObjectStore("cards", { keyPath: "id" });
      db.createObjectStore("cardSetups", { keyPath: "id" });
      if (event.oldVersion >= 2) return;
      if (!db.objectStoreNames.contains("kv")) db.createObjectStore("kv");
      if (!db.objectStoreNames.contains("projects")) db.createObjectStore("projects", { keyPath: "id" });
      if (!db.objectStoreNames.contains("turns")) db.createObjectStore("turns", { keyPath: ["projectId", "n"] });
      if (!db.objectStoreNames.contains("takes")) db.createObjectStore("takes", { keyPath: ["projectId", "n"] });
      if (!db.objectStoreNames.contains("videos")) db.createObjectStore("videos", { keyPath: "projectId" });
      if (!db.objectStoreNames.contains("results")) db.createObjectStore("results", { keyPath: ["projectId", "number"] });
      db.createObjectStore("purchases", { keyPath: "id" });
      const history = db.createObjectStore("history", { keyPath: "id" });
      history.createIndex("at", "at");
      const tx = req.transaction!;
      const grant = account.welcome === false && event.oldVersion === 0 ? 0 : WELCOME_CREDITS;
      if (event.oldVersion === 0) tx.objectStore("kv").put({ balance: grant, slotLimit: 2 }, "account");
      const projects = tx.objectStore("projects");
      // Both reads and all seeds belong to the version-change transaction: an upgrade is all or nothing.
      const all = projects.getAll();
      all.onsuccess = () => {
        const records = all.result as { id: ProjectId; name: string; createdAt: number; changedAt: number; reserved: number; charged: number }[];
        const at = records.length ? Math.min(...records.map((p) => p.createdAt)) : Date.now();
        const rows: HistoryRow[] = grant ? [welcomeRow(at)] : [];
        for (const p of records) {
          if (p.reserved <= 0 && p.charged <= 0) continue;
          const runId = crypto.randomUUID();
          rows.push({ id: runId, kind: "run", at: p.createdAt, updatedAt: p.changedAt,
            projectId: p.id, projectName: p.name, reserved: p.reserved, charged: p.charged, returned: 0,
            state: p.reserved > 0 ? "reserved" : "charged", amount: runAmount(p) });
          projects.put({ ...p, runId });
        }
        const account = tx.objectStore("kv").get("account");
        account.onsuccess = () => {
          const difference = (account.result?.balance ?? grant) - balanceFromHistory(rows);
          if (difference !== 0) rows.push({ id: crypto.randomUUID(), kind: "adjustment", at: Date.now(), amount: difference });
          for (const row of rows) history.put(row);
        };
      };
    };
    req.onsuccess = () => {
      const db = req.result;
      if (blocked) { db.close(); blockedOpens.delete(name); return; }
      db.onversionchange = (event) => {
        if (event.newVersion === null) abortWrites(db);
        db.close();
        onVersionChange?.();
      };
      resolve(db);
    };
    req.onerror = () => {
      if (blocked) blockedOpens.delete(name);
      reject(req.error);
    };
  });
}

const done = <T>(req: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });

/** Prepare isolated data before the registry exposes it to active-account reads. Safe to retry before committing activation. */
export function seedForActivation(account: AuthAccount): Promise<number> {
  const pending = activationSeeds.get(account.id);
  if (pending) return pending;
  const seeded = connectAccountDb(account).then(async (db) => {
    try {
      const tx = db.transaction(["kv", "history"]);
      const [record, row] = await Promise.all([
        done(tx.objectStore("kv").get("account")),
        done(tx.objectStore("history").get("welcome")) as Promise<HistoryRow | undefined>,
      ]);
      const amount = row?.kind === "welcome" ? row.amount : 0;
      if (!record || amount !== (account.welcome === false ? 0 : WELCOME_CREDITS)) throw new Error("Account seed unavailable.");
      return amount;
    } finally { db.close(); }
  }).finally(() => activationSeeds.delete(account.id));
  activationSeeds.set(account.id, seeded);
  return seeded;
}

const txDone = (tx: IDBTransaction) =>
  new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });

export async function get<T>(store: StoreName, key: IDBValidKey, scope?: AccountScope): Promise<T | undefined> {
  const db = await open(scope);
  return done(db.transaction(store).objectStore(store).get(key)) as Promise<T | undefined>;
}

export async function getAll<T>(store: StoreName, range?: IDBKeyRange): Promise<T[]> {
  const db = await open();
  return done(db.transaction(store).objectStore(store).getAll(range)) as Promise<T[]>;
}

/** Read related records from a single consistent IndexedDB snapshot. */
export async function read<T>(stores: StoreName[], fn: (s: Record<StoreName, IDBObjectStore>) => Promise<T> | T, scope?: AccountScope): Promise<T> {
  const db = await open(scope);
  const tx = db.transaction(stores, "readonly");
  const map = Object.fromEntries(stores.map((name) => [name, tx.objectStore(name)])) as Record<StoreName, IDBObjectStore>;
  return fn(map);
}

/** All records of a project in a store keyed by [projectId, n]. */
export const byProject = (projectId: string) => IDBKeyRange.bound([projectId, -Infinity], [projectId, Infinity]);

/**
 * One atomic write across stores. `fn` receives the stores and may read/write; resolves after commit — so a value
 * written here is durable when the promise resolves (takes are "saved" only then, research R5).
 */
export async function write<T>(stores: StoreName[], fn: (s: Record<StoreName, IDBObjectStore>) => Promise<T> | T, signal?: AbortSignal, scope?: AccountScope): Promise<T> {
  const bound = scope ? await bindDataScope(scope) : undefined;
  const db = await open(bound);
  const tx = db.transaction(stores, "readwrite");
  const writes = writeTransactions.get(db) ?? new Set<IDBTransaction>();
  writeTransactions.set(db, writes);
  writes.add(tx);
  const map = Object.fromEntries(stores.map((name) => [name, tx.objectStore(name)])) as Record<StoreName, IDBObjectStore>;
  const committed = txDone(tx);
  // Keep the data transaction open while validating the separate auth store before commit.
  let keepAlive = Boolean(bound);
  const pump = () => {
    if (!keepAlive) return;
    try { tx.objectStore(stores[0]!).count().onsuccess = pump; } catch { /* aborted */ }
  };
  pump();
  // Observe commit failures immediately, including when a request/callback fails before we await the commit.
  void committed.catch(() => undefined);
  const onAbort = () => {
    try { tx.abort(); } catch { /* already completed or aborted */ }
  };
  signal?.addEventListener("abort", onAbort, { once: true });
  try {
    if (signal?.aborted) throw new DOMException("Write cancelled.", "AbortError");
    const result = await fn(map);
    if (bound) await bindDataScope(bound);
    keepAlive = false;
    await committed;
    return result;
  } catch (error) {
    keepAlive = false;
    // A synchronous put failure must roll back earlier puts in this transaction too.
    try { tx.abort(); } catch { /* already completed or aborted */ }
    await committed.catch(() => undefined);
    throw error;
  } finally {
    writes.delete(tx);
    signal?.removeEventListener("abort", onAbort);
  }
}

export const req = done;

export async function clearAll(): Promise<void> {
  await write([...STORES], (s) => {
    for (const name of STORES) s[name].clear();
  });
}

/** Release this tab's connection, e.g. when simulating a full reload in unit tests. */
export async function closeDataDb(): Promise<void> {
  const pending = dbPromise;
  if (pending) (await pending).close();
  dbPromise = null;
  openedAccountId = null;
  deletedAccounts.clear();
}

/** Delete an account's data without opening it (demo reset). */
export async function deleteDataDb(name: string): Promise<void> {
  const pending = dbPromise;
  const removal = done(indexedDB.deleteDatabase(name));
  void pending?.then((db) => {
    if (db.name === name) {
      db.close();
      if (dbPromise === pending) {
        dbPromise = null;
        openedAccountId = null;
      }
    }
  }).catch(() => undefined);
  await removal;
}

export async function registeredAndOrphanedDataDbs(registered: readonly string[]): Promise<Set<string>> {
  const names = new Set(registered);
  const all = await indexedDB.databases?.().catch(() => []) ?? [];
  for (const { name } of all) {
    if (name && /^dubbed-mock-[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(name)) names.add(name);
  }
  names.delete("dubbed-mock");
  return names;
}

/* ---------- change feed ---------- */

const listeners = new Set<(e: ChangeEvent) => void>();
const channel = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel("dubbed-mock-changes") : null;
channel?.addEventListener("message", (e: MessageEvent<ChangeEvent>) => dispatch(e.data));

function dispatch(event: ChangeEvent) {
  const deleted = event.accountDeletion?.accountId;
  if (deleted) {
    deletedAccounts.add(deleted);
    if (openedAccountId === deleted) void dbPromise?.then(abortWrites).catch(() => undefined);
  }
  if (event.kind === "reset") deletedAccounts.delete("demo");
  listeners.forEach((listener) => listener(event));
}

export function emit(e: ChangeEvent): void {
  dispatch(e);
  channel?.postMessage(e);
}

export function subscribe(listener: (e: ChangeEvent) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
