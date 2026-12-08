import { afterEach, beforeEach, expect, it } from "vitest";
import { createMockServices } from "./index";
import * as authDb from "./auth-db";
import * as dataDb from "./db";
import { signInTestDemo, watchAuthSecrets } from "./test-auth";

const demo = "demo@dubbed.test";
const oldPassword = "dubbed-demo";
const next = "another-demo-password";
let services: ReturnType<typeof createMockServices>;

const currentId = () => authDb.read(["kv"], (s) => authDb.req(s.kv.get("current"))) as Promise<string>;
const accountSessions = () => authDb.read(["sessions"], (s) => authDb.req(s.sessions.getAll())) as Promise<authDb.AuthSession[]>;
const change = (password: string, accountId = "demo") => services.auth.changePassword({ next: password }, { accountId });
const set = (password: string, accountId = "demo") => services.auth.setPassword({ next: password }, { accountId });

beforeEach(() => { services = createMockServices(); });
afterEach(async () => {
  await dataDb.deleteDataDb("dubbed-mock");
  await authDb.deleteAuthDb();
});

it("changes the hash and revokes only the account's other sessions", async () => {
  await signInTestDemo();
  const other = await currentId();
  await signInTestDemo();
  const current = await currentId();
  await authDb.write(["sessions"], (stores) => {
    stores.sessions.put({ id: "unrelated", accountId: "another-account", createdAt: 10, revokedAt: null });
  });
  const secrets = watchAuthSecrets(services, [oldPassword, next]);
  try {
    const result = await change(next);
    expect(result).toMatchObject({ ok: true, value: { email: demo, stage: "active" } });
    expect(await currentId()).toBe(current);
    expect(await services.auth.session()).toMatchObject({ email: demo, hasPassword: true });
    expect(await accountSessions()).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: other, revokedAt: expect.any(Number) }),
      expect.objectContaining({ id: current, revokedAt: null }),
      expect.objectContaining({ id: "unrelated", revokedAt: null }),
    ]));
    await authDb.write(["kv"], (s) => { s.kv.put(other, "current"); });
    expect(await services.auth.session()).toBeNull();
    const rejected = await services.auth.signIn({ email: demo, password: oldPassword });
    expect(rejected).toEqual({ ok: false, error: "wrong-credentials" });
    const accepted = await services.auth.signIn({ email: demo, password: next });
    expect(accepted).toMatchObject({ ok: true, value: { accountId: "demo" } });
    secrets.check(result, rejected, accepted);
  } finally { secrets.stop(); }
});

it("refuses both password operations without an active session", async () => {
  const storage = { ok: false, error: "storage" };
  for (const state of ["guest", "revoked", "onboarding"]) {
    let accountId = "demo";
    if (state === "revoked") {
      await signInTestDemo();
      const id = await currentId();
      await authDb.write(["sessions"], (stores) => {
        stores.sessions.put({ id, accountId: "demo", createdAt: 10, revokedAt: 20 });
      });
    } else if (state === "onboarding") {
      const google = await services.auth.google({ email: "onboarding@example.com", name: "Onboarding" });
      if (!google.ok) throw new Error("Google setup failed");
      accountId = google.value.accountId;
    }
    expect(await change(next, accountId)).toEqual(storage);
    expect(await set(next, accountId)).toEqual(storage);
  }
});

it("preserves the password and sessions after a weak password or a storage failure", async () => {
  await signInTestDemo();
  await signInTestDemo();
  const before = await accountSessions();
  expect(await change("1234567")).toEqual({ ok: false, error: "weak-password" });
  await services.demo!.set({ failAuth: true });
  expect(await change(next)).toEqual({ ok: false, error: "storage" });
  expect(await accountSessions()).toEqual(before);
  expect(await services.auth.signIn({ email: demo, password: oldPassword })).toMatchObject({ ok: true });
  expect(await services.auth.signIn({ email: demo, password: next })).toEqual({ ok: false, error: "wrong-credentials" });
});

it("sets the first password only for an active Google-only account", async () => {
  await signInTestDemo();
  expect(await set(next)).toEqual({ ok: false, error: "already-set" });
  const identity = { email: "alex@example.com", name: "Alex Rivera" };
  const google = await services.auth.google(identity);
  if (!google.ok) throw new Error("Google setup failed");
  const accountId = google.value.accountId;
  try {
    await services.auth.completeMicrophone();
    await services.auth.google(identity);
    const before = await accountSessions();
    expect(await change(next, accountId)).toEqual({ ok: false, error: "no-password" });
    expect(await set("1234567", accountId)).toEqual({ ok: false, error: "weak-password" });
    expect(await set(next, accountId)).toMatchObject({ ok: true, value: { accountId, hasPassword: true } });
    expect(await accountSessions()).toEqual(before);
    expect(await set(next, accountId)).toEqual({ ok: false, error: "already-set" });
    expect(await services.auth.signIn({ email: identity.email, password: next })).toMatchObject({ ok: true });
  } finally { await dataDb.deleteDataDb(`dubbed-mock-${accountId}`); }
});

it("rejects a password change from an account dialog left open after the browser signs in as someone else", async () => {
  await signInTestDemo();
  const displayed = await services.auth.session();
  if (!displayed) throw new Error("Expected the demo account");
  const identity = { email: "another@example.com", name: "Another account" };
  const signedIn = await services.auth.google(identity);
  if (!signedIn.ok) throw new Error("Expected the second account");
  try {
    await services.auth.completeMicrophone();
    const existingPassword = "second-account-password";
    expect(await set(existingPassword, signedIn.value.accountId)).toMatchObject({ ok: true });
    const result = await change(next, displayed.accountId);
    const changedSignIn = await services.auth.signIn({ email: identity.email, password: next });
    const priorSignIn = await services.auth.signIn({ email: identity.email, password: existingPassword });
    expect(result).toEqual({ ok: false, error: "storage" });
    expect(changedSignIn).toEqual({ ok: false, error: "wrong-credentials" });
    expect(priorSignIn).toMatchObject({ ok: true });
  } finally { await dataDb.deleteDataDb(`dubbed-mock-${signedIn.value.accountId}`); }
});
