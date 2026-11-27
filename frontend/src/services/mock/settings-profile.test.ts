import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as authDb from "./auth-db";
import { createMockProfile, profileDisplayName } from "./profile";
import { createMockServices } from "./index";

const scope = { accountId: "demo" };
const photo = () => new Blob(["cropped photo"], { type: "image/webp" });

describe("account-scoped profile storage", () => {
  const emit = vi.fn();
  let failure = false;
  const profile = createMockProfile({ emit, consumeFailure: () => {
    const result = failure; failure = false; return result;
  } });

  beforeEach(async () => {
    vi.restoreAllMocks(); emit.mockClear(); failure = false;
    await authDb.deleteAuthDb();
    await authDb.signInDemo();
  });
  afterEach(() => vi.restoreAllMocks());

  it("adapts legacy names without replacing an explicitly cleared name", () => {
    expect(profileDisplayName({ google: null })).toBeNull();
    expect(profileDisplayName({ google: { name: "Google Name" } })).toBe("Google Name");
    expect(profileDisplayName({ google: { name: "Google Name" }, displayName: null })).toBeNull();
  });

  it("normalizes names, stores a photo and emits only after committed data is readable", async () => {
    const saved = await profile.saveProfile({ name: "  Ada  ", photo: photo() }, scope);
    expect(saved).toMatchObject({ ok: true, value: { account: { id: "demo", displayName: "Ada" }, hasPhoto: true } });
    expect(await (await profile.photo(scope))?.text()).toBe("cropped photo");
    expect(emit).toHaveBeenCalledExactlyOnceWith({ kind: "session" });
    expect(await authDb.currentAccount()).toMatchObject({ displayName: "Ada" });
  });

  it("keeps omitted photos and removes photos explicitly in the same name update", async () => {
    await profile.saveProfile({ name: "Ada", photo: photo() }, scope);
    expect(await profile.saveProfile({ name: "A".repeat(40) }, scope)).toMatchObject({ ok: true, value: { hasPhoto: true } });
    expect(await profile.saveProfile({ name: "   ", photo: null }, scope)).toMatchObject({ ok: true,
      value: { account: { displayName: null }, hasPhoto: false } });
    expect(await profile.photo(scope)).toBeNull();
  });

  it("rejects invalid names and simulated storage failures without changing either field", async () => {
    await profile.saveProfile({ name: "Original", photo: photo() }, scope);
    emit.mockClear();
    expect(await profile.saveProfile({ name: "A".repeat(41), photo: null }, scope)).toEqual({ ok: false, error: "invalid-name" });
    failure = true;
    expect(await profile.saveProfile({ name: "Changed", photo: null }, scope)).toEqual({ ok: false, error: "storage" });
    expect(await authDb.currentAccount()).toMatchObject({ displayName: "Original" });
    expect(await profile.photo(scope)).not.toBeNull();
    expect(emit).not.toHaveBeenCalled();
  });

  it("rejects a different account and never returns its photo", async () => {
    await profile.saveProfile({ name: "Original", photo: photo() }, scope);
    expect(await profile.saveProfile({ name: "Wrong" }, { accountId: "another" })).toEqual({ ok: false, error: "storage" });
    expect(await profile.photo({ accountId: "another" })).toBeNull();
    expect(await authDb.currentAccount()).toMatchObject({ displayName: "Original" });
  });

  it("rechecks the session at the atomic write", async () => {
    const write = authDb.write;
    vi.spyOn(authDb, "write").mockImplementationOnce(async (stores, fn) => {
      await authDb.signInDemo(); // Same account, different session: the initiated action is stale.
      return write(stores, fn);
    });
    expect(await profile.saveProfile({ name: "Stale", photo: photo() }, scope)).toEqual({ ok: false, error: "storage" });
    expect(await profile.photo(scope)).toBeNull();
    expect(emit).not.toHaveBeenCalled();
  });

  it("requires an active account for reads and writes", async () => {
    await profile.saveProfile({ name: "Original", photo: photo() }, scope);
    emit.mockClear();
    await authDb.write(["accounts"], async (stores) => {
      const account = await authDb.req(stores.accounts.get("demo")) as authDb.AuthAccount;
      stores.accounts.put({ ...account, stage: "microphone" });
    });
    expect(await profile.saveProfile({ name: "Wrong", photo: null }, scope)).toEqual({ ok: false, error: "storage" });
    expect(await profile.photo(scope)).toBeNull();
    expect(await authDb.currentAccount()).toMatchObject({ displayName: "Original" });
    await authDb.write(["kv"], (stores) => { stores.kv.delete("current"); });
    expect(await profile.saveProfile({ name: "Guest" }, scope)).toEqual({ ok: false, error: "storage" });
    expect(await profile.photo(scope)).toBeNull();
    expect(emit).not.toHaveBeenCalled();
  });

  it("rolls back the name if the photo write fails", async () => {
    await profile.saveProfile({ name: "Original" }, scope);
    emit.mockClear();
    const put = IDBObjectStore.prototype.put;
    vi.spyOn(IDBObjectStore.prototype, "put").mockImplementation(function (this: IDBObjectStore, value, key) {
      if (this.name === "photos") throw new DOMException("Storage refused", "QuotaExceededError");
      return key === undefined ? put.call(this, value) : put.call(this, value, key);
    });
    expect(await profile.saveProfile({ name: "Changed", photo: photo() }, scope)).toEqual({ ok: false, error: "storage" });
    expect(await authDb.currentAccount()).toMatchObject({ displayName: "Original" });
    expect(await profile.photo(scope)).toBeNull();
    expect(emit).not.toHaveBeenCalled();
  });

  it("rejects failed reads instead of pretending the photo was removed", async () => {
    vi.spyOn(authDb, "read").mockRejectedValueOnce(new Error("Storage unavailable"));
    await expect(profile.photo(scope)).rejects.toThrow("Storage unavailable");
  });
});

describe("profile through AuthPort", () => {
  const services = createMockServices();
  beforeEach(async () => { await authDb.deleteAuthDb(); await authDb.signInDemo(); });
  afterEach(() => authDb.deleteAuthDb());

  it("returns confirmed names, photo presence and the real member-since date on save, session and sign-in", async () => {
    const original = await services.auth.session();
    expect(original).toMatchObject({ displayName: null, hasPhoto: false, createdAt: expect.any(Number) });
    const saved = await services.auth.saveProfile({ name: "  Ada Lovelace  ", photo: photo() }, scope);
    expect(saved).toMatchObject({ ok: true, value: { displayName: "Ada Lovelace", hasPhoto: true, createdAt: original!.createdAt } });
    if (!saved.ok) throw new Error(saved.error);
    expect(await services.auth.session()).toEqual(saved.value);
    expect(await services.auth.signIn({ email: "demo@dubbed.test", password: "dubbed-demo" })).toEqual(saved);
    expect(await services.auth.changePassword({ next: "another-password" }, scope)).toMatchObject({ ok: true, value: { hasPhoto: true, displayName: "Ada Lovelace" } });
    expect(await (await services.auth.photo(scope))?.text()).toBe("cropped photo");
  });

  it("uses a new Google name, falls back for a legacy account and respects an explicitly cleared name", async () => {
    const google = await services.auth.google({ email: "profile-google@example.test", name: "Google Name" });
    expect(google).toMatchObject({ ok: true, value: { displayName: "Google Name", hasPhoto: false } });
    await authDb.signInDemo();
    await authDb.write(["accounts"], async (s) => {
      const legacy = await authDb.req(s.accounts.get("demo")) as authDb.AuthAccount;
      delete legacy.displayName;
      s.accounts.put({ ...legacy, google: { name: "Legacy Name" }, createdAt: 123456 });
    });
    expect(await services.auth.session()).toMatchObject({ displayName: "Legacy Name", createdAt: 123456 });
    expect(await services.auth.saveProfile({ name: "" }, scope)).toMatchObject({ ok: true, value: { displayName: null } });
    expect(await services.auth.session()).toMatchObject({ googleName: "Legacy Name", displayName: null });
  });
});
