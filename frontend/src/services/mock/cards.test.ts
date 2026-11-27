import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { DemoCardId, Outcome } from "../contracts";
import { deleteAuthDb } from "./auth-db";
import { closeDataDb, deleteDataDb } from "./db";
import { createMockServices } from "./index";
import { signInTestDemo } from "./test-auth";

const returnTo = "/settings/payment";
const firstDay = Date.UTC(2026, 10, 19);
const failure = { ok: false, error: "storage" };
const missing = { ok: false, error: "not-found" };
let services: ReturnType<typeof createMockServices>;
let dataNames: Set<string>;

function valueOf<T>(outcome: Outcome<T, string>): T {
  if (!outcome.ok) throw new Error(`Expected a successful operation, got ${outcome.error}`);
  return outcome.value;
}

async function addCard(demoCard: DemoCardId) {
  const setup = valueOf(await services.cards.startCardSetup(returnTo));
  const result = valueOf(await services.cards.completeCardSetup(setup.id, demoCard));
  expect(result.state).toBe("added");
  if (!result.card) throw new Error("The added card is missing from the provider result");
  return result.card;
}

beforeEach(async () => {
  services = createMockServices();
  dataNames = new Set(["dubbed-mock"]);
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(firstDay);
  await signInTestDemo();
});

afterEach(async () => {
  vi.useRealTimers();
  await closeDataDb();
  for (const name of dataNames) await deleteDataDb(name);
  await deleteAuthDb();
});

it("returns a resumable setup and saves the first valid card as default", async () => {
  expect(await services.cards.list()).toEqual([]);
  const setup = valueOf(await services.cards.startCardSetup(returnTo));
  expect(setup).toMatchObject({ state: "awaiting", returnTo, setupUrl: `/checkout/setup/${setup.id}`, card: null });
  expect(await services.cards.list()).toEqual([]);
  expect(valueOf(await services.cards.getCardSetup(setup.id))).toEqual(setup);

  const before = await services.account.get();
  const added = valueOf(await services.cards.completeCardSetup(setup.id, "visa-4242"));
  expect(added).toMatchObject({
    state: "added",
    card: { brand: "visa", last4: "4242", expMonth: 8, expYear: 2028, addedAt: firstDay, isDefault: true, expired: false },
  });
  expect(valueOf(await services.cards.getCardSetup(setup.id))).toEqual(added);
  expect(await services.cards.list()).toEqual([added.card]);
  expect(await services.account.get()).toEqual(before);
});

it("leaves the saved cards alone when the provider setup is cancelled", async () => {
  const saved = await addCard("visa-4242");
  const setup = valueOf(await services.cards.startCardSetup(returnTo));
  const cancelled = valueOf(await services.cards.cancelCardSetup(setup.id));
  expect(cancelled).toMatchObject({ id: setup.id, returnTo, state: "cancelled", card: null });
  expect(valueOf(await services.cards.getCardSetup(setup.id))).toEqual(cancelled);
  expect(await services.cards.list()).toEqual([saved]);
});

it("leaves cards and credits alone after a setup storage failure and supports retry", async () => {
  await services.demo!.set({ failCards: true });
  expect(await services.cards.startCardSetup(returnTo)).toEqual(failure);
  const setup = valueOf(await services.cards.startCardSetup(returnTo));
  const before = await services.account.get();

  await services.demo!.set({ failCards: true });
  expect(await services.cards.completeCardSetup(setup.id, "mc-4444")).toEqual(failure);
  expect(await services.cards.list()).toEqual([]);
  expect(await services.account.get()).toEqual(before);

  expect(await addCard("mc-4444")).toMatchObject({ brand: "mastercard", last4: "4444", isDefault: true });
});

it("lists the selected default first, then orders other cards newest first", async () => {
  const first = await addCard("visa-4242");
  vi.setSystemTime(firstDay + 1000);
  const second = await addCard("mc-4444");
  vi.setSystemTime(firstDay + 2000);
  const last = await addCard("visa-0002-declines");
  expect((await services.cards.list()).map(({ id }) => id)).toEqual([first.id, last.id, second.id]);

  await expect(services.cards.setDefault(second.id)).resolves.toMatchObject({ ok: true, value: [
    { id: second.id, isDefault: true }, { id: last.id, isDefault: false }, { id: first.id, isDefault: false },
  ] });
  expect((await services.cards.list()).map(({ id }) => id)).toEqual([second.id, last.id, first.id]);
});

it("never chooses an expired default and picks the newest valid card when removing the default", async () => {
  const first = await addCard("visa-4242");
  vi.setSystemTime(firstDay + 1000);
  const second = await addCard("mc-4444");
  vi.setSystemTime(firstDay + 2000);
  const expired = await addCard("visa-0069-expired");

  expect(expired).toMatchObject({ last4: "0069", isDefault: false, expired: true });
  expect(await services.cards.setDefault(expired.id)).toEqual({ ok: false, error: "expired" });
  const rejectedChange = await services.cards.list();
  expect(rejectedChange.filter(({ isDefault }) => isDefault).map(({ id }) => id)).toEqual([first.id]);

  const removed = valueOf(await services.cards.remove(first.id));
  expect(removed.newDefault).toMatchObject({ id: second.id, isDefault: true });
  expect(removed.cards.map(({ id }) => id)).toEqual([second.id, expired.id]);
  expect(valueOf(await services.cards.remove(second.id))).toMatchObject({
    newDefault: null, cards: [{ id: expired.id, isDefault: false, expired: true }],
  });
  expect(valueOf(await services.cards.remove(expired.id))).toEqual({ cards: [], newDefault: null });
  expect(await services.cards.remove(expired.id)).toEqual(missing);
  expect(await services.cards.list()).toEqual([]);
});

it("keeps a card valid through its expiry month and no longer offers it as default afterwards", async () => {
  const saved = await addCard("visa-4242");
  vi.setSystemTime(Date.UTC(saved.expYear, saved.expMonth, 1) - 48 * 60 * 60 * 1000);
  expect(await services.cards.list()).toMatchObject([{ id: saved.id, isDefault: true, expired: false }]);
  vi.setSystemTime(Date.UTC(saved.expYear, saved.expMonth, 2));
  expect(await services.cards.list()).toMatchObject([{ id: saved.id, isDefault: false, expired: true }]);
});

it("counts expired cards toward the five-card cap and checks the cap again at completion", async () => {
  for (const demoCard of ["visa-4242", "mc-4444", "visa-0069-expired", "visa-0002-declines"] as const) {
    await addCard(demoCard);
  }
  expect(await services.cards.list()).toHaveLength(4);
  const fifth = valueOf(await services.cards.startCardSetup(returnTo));
  const extra = valueOf(await services.cards.startCardSetup(returnTo));
  valueOf(await services.cards.completeCardSetup(fifth.id, "visa-4242"));
  const full = await services.cards.list();
  expect(full).toHaveLength(5);
  const limit = { ok: false, error: "limit" };
  expect(await services.cards.startCardSetup(returnTo)).toEqual(limit);
  expect(await services.cards.completeCardSetup(extra.id, "mc-4444")).toEqual(limit);
  expect(await services.cards.list()).toEqual(full);
});

it("keeps saved cards and provider setup IDs private to their account", async () => {
  const ownCard = await addCard("visa-4242");
  const ownSetup = valueOf(await services.cards.startCardSetup(returnTo));
  await closeDataDb();

  const other = valueOf(await services.auth.google({ email: "cards@example.com", name: "Other account" }));
  dataNames.add(`dubbed-mock-${other.accountId}`);
  valueOf(await services.auth.completeMicrophone());
  expect(await services.cards.list()).toEqual([]);
  expect(await services.cards.getCardSetup(ownSetup.id)).toEqual(missing);
  expect(await services.cards.completeCardSetup(ownSetup.id, "mc-4444")).toEqual(missing);
  expect(await services.cards.cancelCardSetup(ownSetup.id)).toEqual(missing);
  expect(await services.cards.setDefault(ownCard.id)).toEqual(missing);
  expect(await services.cards.remove(ownCard.id)).toEqual(missing);
  const otherCard = await addCard("mc-4444");
  expect(otherCard.isDefault).toBe(true);

  await closeDataDb();
  await signInTestDemo();
  expect(await services.cards.list()).toEqual([ownCard]);
  expect(valueOf(await services.cards.getCardSetup(ownSetup.id)).state).toBe("awaiting");
  expect(await services.cards.remove(otherCard.id)).toEqual(missing);
});

it("does not commit a scoped card write after its session changes", async () => {
  const before = await services.cards.list();
  const { write } = await import("./db");
  await expect(write(["cards"], async (s) => {
    await new Promise<void>((resolve, reject) => {
      const request = s.cards.put({ id: "stale", brand: "visa", last4: "4242" });
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
    });
    await signInTestDemo();
  }, undefined, { accountId: "demo" })).rejects.toThrow();
  expect(await services.cards.list()).toEqual(before);
});

it("rejects stale account mutations and emits only confirmed card changes", async () => {
  const events: string[] = [];
  const off = services.subscribe((e) => events.push(e.kind));
  try {
    expect(await services.cards.startCardSetup(returnTo, { accountId: "other" })).toEqual(failure);
    const setup = valueOf(await services.cards.startCardSetup(returnTo, { accountId: "demo" }));
    await services.demo!.set({ failCards: true });
    expect(await services.cards.completeCardSetup(setup.id, "visa-4242", { accountId: "demo" })).toEqual(failure);
    expect(events).not.toContain("cards");
    expect(valueOf(await services.cards.getCardSetup(setup.id)).state).toBe("awaiting");
    const added = valueOf(await services.cards.completeCardSetup(setup.id, "visa-4242", { accountId: "demo" }));
    expect(events.filter((e) => e === "cards")).toHaveLength(1);
    expect(await services.cards.completeCardSetup(setup.id, "mc-4444")).toEqual({ ok: true, value: added });
    expect(events.filter((e) => e === "cards")).toHaveLength(1);
    expect(await services.cards.list()).toHaveLength(1);
  } finally { off(); }
});
