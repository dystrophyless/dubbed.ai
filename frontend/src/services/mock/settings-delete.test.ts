import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { projectId, type Outcome } from "../contracts";
import { loadMicrophone, saveMicrophone } from "../media/mic-preference";
import * as authDb from "./auth-db";
import * as db from "./db";
import { createMockServices } from "./index";
import { signInTestDemo } from "./test-auth";

const email = "settings-delete@example.com";
const password = "settings-fixture-password";
const at = Date.UTC(2026, 10, 19);
const activeProject = projectId("scene-in-preparation");
const savedProject = projectId("saved-scene");
const mic = { deviceId: "studio-mic", label: "Studio mic" };
const unavailable = { ok: false, error: "storage" };
let services: ReturnType<typeof createMockServices>;

function valueOf<T>(outcome: Outcome<T, string>): T {
  if (!outcome.ok) throw new Error(`Expected a successful operation, got ${outcome.error}`);
  return outcome.value;
}

async function onboard(address: string, method: "email" | "google") {
  if (method === "google") {
    return valueOf(await services.auth.google({ email: address, name: "Settings fixture" }));
  }
  valueOf(await services.auth.signUp({ email: address, password }));
  const code = await services.demo!.lastCode(address, "verify");
  if (!code) throw new Error("The new account has no verification code");
  return valueOf(await services.auth.verifyEmail(code));
}

async function startPreparation() {
  await db.write(["projects"], (stores) => {
    for (const id of [activeProject, savedProject]) {
      stores.projects.put({
        id, name: id,
        video: { durationMs: 73_000, width: 1280, height: 720, fileName: "scene.mp4", mime: "video/mp4" },
        section: { startMs: 0, endMs: 73_000 }, state: "draft", run: null, runId: null, failedAtStep: null,
        charged: 0, reserved: 0, notify: false, currentVersion: null, pendingVersion: null, turnsTotal: 0,
        createdAt: at, changedAt: at,
      });
    }
  });
  valueOf(await services.projects.start(activeProject));
}

const currentSessionId = () => authDb.read(["kv"], (stores) => authDb.req(stores.kv.get("current")));
const sessionRecord = (id: string) => authDb.read(["sessions"], (stores) => authDb.req(stores.sessions.get(id)));
const history = async () => (await services.credits.history(1)).rows;
const summary = (accountId = "demo") => services.auth.accountSummary({ accountId });
const remove = (accountId = "demo") => services.auth.deleteAccount({ accountId });

beforeEach(() => {
  services = createMockServices();
  const values = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    setItem: (key: string, value: string) => values.set(key, value),
    getItem: (key: string) => values.get(key) ?? null,
    removeItem: (key: string) => values.delete(key),
  });
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(at);
});

afterEach(async () => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  await db.closeDataDb();
  for (const database of await indexedDB.databases()) {
    if (database.name?.startsWith("dubbed-mock") && database.name !== "dubbed-mock-auth") {
      await db.deleteDataDb(database.name);
    }
  }
  await authDb.deleteAuthDb();
});

it("counts all saved projects, spendable and reserved credits, and active preparation", async () => {
  await signInTestDemo();
  await startPreparation();
  expect(await services.account.get()).toMatchObject({ balance: 47, reserved: 73 });
  expect(await services.projects.get(activeProject)).toMatchObject({ state: "queued" });
  expect(valueOf(await summary())).toEqual({ projects: 2, credits: 120, preparing: 1 });

  vi.setSystemTime(at + 4000);
  expect(await services.projects.get(activeProject)).toMatchObject({ state: "preparing" });
  expect(valueOf(await summary())).toEqual({ projects: 2, credits: 120, preparing: 1 });
});

it("returns a retryable summary failure without changing the account", async () => {
  await signInTestDemo();
  await startPreparation();
  const before = await services.account.get();
  await services.demo!.set({ failAuth: true });

  expect(await summary()).toEqual(unavailable);
  expect(valueOf(await summary())).toEqual({ projects: 2, credits: 120, preparing: 1 });
  expect(await services.account.get()).toEqual(before);
});

it("leaves session, projects, credit history and microphone intact when the deletion write aborts", async () => {
  await signInTestDemo();
  await startPreparation();
  saveMicrophone("demo", mic);
  const before = { session: await services.auth.session(), account: await services.account.get(), rows: await history() };
  const events: string[] = [];
  const stop = services.subscribe(({ kind }) => events.push(kind));
  const write = authDb.write;
  const abort = vi.spyOn(authDb, "write").mockImplementationOnce((stores, work) => write(stores, async (records) => {
    const result = await work(records);
    records.accounts.transaction.abort();
    return result;
  }));
  try {
    expect(await remove()).toEqual(unavailable);
    expect(abort).toHaveBeenCalledOnce();
    expect(await services.auth.session()).toEqual(before.session);
    expect(await services.account.get()).toEqual(before.account);
    expect(await history()).toEqual(before.rows);
    expect(await services.projects.get(activeProject)).toMatchObject({ state: "queued", reserved: 73 });
    expect(loadMicrophone("demo")).toEqual(mic);
    expect(events).not.toContain("session");

    expect(valueOf(await remove())).toBeNull();
    expect(await services.auth.session()).toBeNull();
    expect(loadMicrophone("demo")).toBeNull();
  } finally {
    stop();
    abort.mockRestore();
  }
});

it("commits concurrent deletions once and cuts off old sessions and preparing projects", async () => {
  await signInTestDemo();
  const unrelated = await currentSessionId() as string;
  saveMicrophone("demo", mic);
  const original = await onboard(email, "email");
  valueOf(await services.auth.completeMicrophone());
  const firstSession = await currentSessionId() as string;
  valueOf(await services.auth.signIn({ email, password }));
  const secondSession = await currentSessionId() as string;
  expect(firstSession).not.toBe(secondSession);
  await startPreparation();
  const originalDb = `dubbed-mock-${original.accountId}`;
  expect((await indexedDB.databases()).map(({ name }) => name)).toContain(originalDb);
  saveMicrophone(original.accountId, mic);
  await authDb.write(["photos", "codes", "throttle"], (s) => {
    s.photos.put(new Blob(["old photo"], { type: "image/webp" }), original.accountId);
    s.photos.put(new Blob(["demo photo"], { type: "image/webp" }), "demo");
    s.codes.put({ accountId: original.accountId, purpose: "reset-ticket", ticket: "gone", expiresAt: at + 1000 });
    s.throttle.put({ wrong: 1, lockedUntil: null }, email);
  });

  const events: string[] = [];
  const stop = services.subscribe(({ kind }) => events.push(kind));
  try {
    const results = await Promise.all([remove(original.accountId), createMockServices().auth.deleteAccount({ accountId: original.accountId })]);
    expect(results).toHaveLength(2);
    expect(results).toContainEqual({ ok: true, value: null });
    expect(results).toContainEqual(unavailable);
    expect(await remove(original.accountId)).toEqual(unavailable);
    expect(events.filter((kind) => kind === "session")).toHaveLength(1);

    expect(await services.auth.session()).toBeNull();
    expect(await sessionRecord(firstSession)).toBeUndefined();
    expect(await sessionRecord(secondSession)).toBeUndefined();
    expect(await sessionRecord(unrelated)).toMatchObject({ accountId: "demo", revokedAt: null });
    await authDb.read(["photos", "codes", "throttle"], async (s) => {
      expect(await authDb.req(s.photos.get(original.accountId))).toBeUndefined();
      expect(await authDb.req(s.photos.get("demo"))).toBeInstanceOf(Blob);
      expect(await authDb.req(s.codes.get([original.accountId, "reset-ticket"]))).toBeUndefined();
      expect(await authDb.req(s.throttle.get(email))).toBeUndefined();
    });
    expect(loadMicrophone(original.accountId)).toBeNull();
    expect(loadMicrophone("demo")).toEqual(mic);
    vi.setSystemTime(at + 60_000);
    expect((await indexedDB.databases()).map(({ name }) => name)).not.toContain(originalDb);
    expect(await services.auth.signIn({ email, password })).toEqual({ ok: false, error: "wrong-credentials" });
    expect(events).not.toContain("credits");

    await signInTestDemo();
    expect(await services.projects.get(activeProject)).toBeNull();
    expect(await services.account.get()).toMatchObject({ balance: 120, reserved: 0 });
  } finally {
    stop();
  }
});

it.each(["email", "google"] as const)("allows address reuse by %s with a new empty account and no second welcome grant", async (method) => {
  const original = await onboard(" SETTINGS-DELETE@EXAMPLE.COM ", "email");
  expect(valueOf(await services.auth.completeMicrophone())).toMatchObject({ stage: "active", welcomeCredits: 120 });
  expect(await history()).toMatchObject([{ kind: "welcome", amount: 120 }]);
  valueOf(await remove(original.accountId));
  const fingerprints = await authDb.read(["welcomed"], (s) => authDb.req(s.welcomed.getAllKeys()));
  expect(fingerprints).toEqual([expect.stringMatching(/^[0-9a-f]{64}$/)]);

  const next = await onboard(email, method);
  expect(next.accountId).not.toBe(original.accountId);
  expect(valueOf(await services.auth.completeMicrophone())).toMatchObject({ stage: "active", welcomeCredits: 0 });
  expect(await services.account.get()).toEqual({ balance: 0, reserved: 0, slotLimit: 2, slotsUsed: 0 });
  expect(await history()).toEqual([]);
});

it("requires an active session and preserves welcome eligibility for a removed, never-activated account", async () => {
  expect(await summary()).toEqual(unavailable);
  expect(await remove()).toEqual(unavailable);
  const pending = await onboard(email, "google");
  expect(pending.stage).toBe("microphone");
  expect(await summary(pending.accountId)).toEqual(unavailable);
  expect(await remove(pending.accountId)).toEqual(unavailable);
  expect(await services.auth.session()).toMatchObject({ accountId: pending.accountId, stage: "microphone" });

  // Model removal outside Settings before activation. This address has no previous grant.
  await services.auth.signOut();
  await authDb.write(["accounts"], (stores) => { stores.accounts.delete(pending.accountId); });
  const next = await onboard(email, "email");
  expect(next.accountId).not.toBe(pending.accountId);
  expect(valueOf(await services.auth.completeMicrophone())).toMatchObject({ welcomeCredits: 120 });
  expect(await services.account.get()).toMatchObject({ balance: 120 });
  expect(await history()).toMatchObject([{ kind: "welcome", amount: 120 }]);
});

it("does not summarize or delete the new session from a stale account dialog", async () => {
  await signInTestDemo();
  const current = await onboard(email, "google");
  valueOf(await services.auth.completeMicrophone());
  expect(await summary()).toEqual(unavailable);
  expect(await remove()).toEqual(unavailable);
  expect(await services.auth.session()).toMatchObject({ accountId: current.accountId, stage: "active" });
  expect(valueOf(await summary(current.accountId))).toEqual({ projects: 0, credits: 120, preparing: 0 });
});

it("invalidates the account and aborts data writes before a blocked physical removal finishes", async () => {
  await signInTestDemo();
  await startPreparation();
  const other = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("dubbed-mock");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  let writeStarted!: () => void;
  const started = new Promise<void>((resolve) => { writeStarted = resolve; });
  const heldWrite = db.write(["projects"], (s) => new Promise<void>((_resolve, reject) => {
    const pump = () => {
      const request = s.projects.get(activeProject);
      request.onsuccess = pump;
      request.onerror = () => reject(request.error);
    };
    pump();
    writeStarted();
  }));
  void heldWrite.catch(() => undefined);
  await started;

  let onCommit!: () => void;
  const commit = new Promise<void>((resolve) => { onCommit = resolve; });
  const stop = services.subscribe((event) => { if (event.accountDeletion?.accountId === "demo") onCommit(); });
  const deletion = remove();
  try {
    await commit;
    expect(await services.auth.session()).toBeNull();
    await expect(heldWrite).rejects.toBeDefined();
    await expect(db.get("projects", activeProject)).rejects.toMatchObject({ reason: "guest" });
  } finally {
    stop();
    other.close();
  }
  expect(valueOf(await deletion)).toBeNull();
});

it("seeds the welcome balance for a legacy active account with no welcome flag", async () => {
  await signInTestDemo();
  const account = await authDb.currentAccount();
  if (!account) throw new Error("The legacy account fixture was not installed");
  delete account.welcome;
  await authDb.write(["accounts"], (stores) => { stores.accounts.put(account); });

  expect(await services.account.get()).toEqual({ balance: 120, reserved: 0, slotLimit: 2, slotsUsed: 0 });
  expect(await history()).toMatchObject([{ kind: "welcome", amount: 120 }]);
});

it("keeps the account in onboarding if welcome storage fails and reports the actual grant after retry", async () => {
  const account = await onboard(email, "google");
  const open = indexedDB.open.bind(indexedDB);
  const fail = vi.spyOn(indexedDB, "open").mockImplementation((name, version) => {
    if (name === `dubbed-mock-${account.accountId}`) throw new DOMException("Simulated seed failure", "UnknownError");
    return open(name, version);
  });
  try {
    expect(await services.auth.completeMicrophone()).toEqual(unavailable);
    expect(await services.auth.session()).toMatchObject({ stage: "microphone", accountId: account.accountId });
    expect(await remove(account.accountId)).toEqual(unavailable);
  } finally { fail.mockRestore(); }
  expect(valueOf(await services.auth.completeMicrophone())).toMatchObject({ stage: "active", welcomeCredits: 120 });
  expect(await history()).toMatchObject([{ kind: "welcome", amount: 120 }]);
  expect(valueOf(await services.auth.completeMicrophone())).toMatchObject({ stage: "active", welcomeCredits: 0 });
});

it("reuses the provisional welcome seed when final registry activation fails", async () => {
  const account = await onboard(email, "google");
  const abort = vi.spyOn(authDb, "write").mockRejectedValueOnce(new Error("Simulated registry failure"));
  try {
    expect(await services.auth.completeMicrophone()).toEqual(unavailable);
    expect(await services.auth.session()).toMatchObject({ stage: "microphone" });
    await expect(services.account.get()).rejects.toMatchObject({ reason: "inactive" });
  } finally { abort.mockRestore(); }
  expect(valueOf(await services.auth.completeMicrophone())).toMatchObject({ stage: "active", welcomeCredits: 120 });
  expect(await authDb.currentAccount()).toMatchObject({ id: account.accountId, stage: "active" });
  expect(await history()).toEqual([expect.objectContaining({ id: "welcome", amount: 120 })]);
});

it("sweeps a structurally app-owned orphan on demo reset without deleting unrelated databases", async () => {
  const orphan = "dubbed-mock-81c7872f-8a46-428d-8feb-853422c85005";
  const unrelated = "dubbed-mock-personal-notes";
  for (const name of [orphan, unrelated]) {
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(name);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    database.close();
  }
  await services.demo!.reset();
  const survivors = (await indexedDB.databases()).map(({ name }) => name);
  expect(survivors).not.toContain(orphan);
  expect(survivors).toContain(unrelated);
});

it("still clears registered data when database enumeration is unavailable", async () => {
  const account = await onboard(email, "google");
  valueOf(await services.auth.completeMicrophone());
  const unavailableEnumeration = vi.spyOn(indexedDB, "databases").mockRejectedValueOnce(new Error("Unavailable"));
  await services.demo!.reset();
  unavailableEnumeration.mockRestore();
  expect((await indexedDB.databases()).map(({ name }) => name)).not.toContain(`dubbed-mock-${account.accountId}`);
});
