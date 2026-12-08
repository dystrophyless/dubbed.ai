import { signInTestDemo } from "./test-auth";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DemoCardId, HistoryRow, Outcome } from "../contracts";
import { PACKS } from "../rules/credits";
import * as db from "./db";
import { createMockServices } from "./index";

describe("mock credits catalog and history", () => {
  const services = createMockServices();
  beforeEach(async () => {
    await signInTestDemo();
    await db.write(["history"], (s) => { s.history.clear(); });
  });

  it("returns the packs", async () => {
    expect(await services.credits.packs()).toEqual(PACKS);
  });

  it("pages 45 rows newest first", async () => {
    const rows: HistoryRow[] = Array.from({ length: 45 }, (_, at) => ({ id: String(at), kind: "adjustment", at, amount: 1 }));
    await db.write(["history"], (s) => { for (const row of rows) s.history.put(row); });
    const sorted = [...rows].reverse();
    for (const page of [1, 2, 3]) {
      expect(await services.credits.history(page)).toEqual({ rows: sorted.slice((page - 1) * 20, page * 20), page, pages: 3 });
    }
  });

  it("returns one empty page for an empty store", async () => {
    expect(await services.credits.history(1)).toEqual({ rows: [], page: 1, pages: 1 });
  });
});

// Saved-card payments share the same money/slot/history transaction as provider checkout.
describe("saved cards and checkout payment", () => {
  const services = createMockServices();
  beforeEach(async () => {
    await signInTestDemo();
    await services.demo!.reset();
    await signInTestDemo();
    await services.demo!.set({ paymentDelayMs: 0 });
  });
  afterEach(() => vi.restoreAllMocks());
  const value = <T>(r: Outcome<T, string>): T => { if (!r.ok) throw new Error(r.error); return r.value; };
  const add = async (demo: DemoCardId) => {
    const setup = value(await services.cards.startCardSetup("/settings/payment"));
    return value(await services.cards.completeCardSetup(setup.id, demo)).card!;
  };
  const purchases = async () => (await services.credits.history(1)).rows.filter((r) => r.kind === "purchase");

  it("pays a saved card once and commits the card snapshot, history, credits and slot increase", async () => {
    const card = await add("visa-4242");
    const purchase = value(await services.credits.startPurchase(PACKS[1]!.id, null, { cardId: card.id }, { accountId: "demo" }));
    expect(purchase).toMatchObject({ state: "completed", card: { brand: "visa", last4: "4242" }, slotsBefore: 2, slotsAfter: 10 });
    expect(await services.account.get()).toMatchObject({ balance: 120 + purchase.pack.credits, slotLimit: 10 });
    await Promise.all([services.credits.pay(purchase.id), services.credits.pay(purchase.id)]);
    expect(await purchases()).toMatchObject([{ card: purchase.card, amount: purchase.pack.credits }]);
    expect(await services.account.get()).toMatchObject({ balance: 120 + purchase.pack.credits, slotLimit: 10 });
  });

  it("missing and expired cards add no purchase, credits, history or slots", async () => {
    const expired = await add("visa-0069-expired");
    const before = await services.account.get();
    for (const cardId of ["missing", expired.id]) {
      expect(await services.credits.startPurchase(PACKS[0]!.id, null, { cardId })).toEqual({ ok: false, error: "card" });
      expect(await services.account.get()).toEqual(before);
      expect(await purchases()).toEqual([]);
      expect(await db.getAll("purchases")).toEqual([]);
    }
  });

  it("a declined saved card leaves credits, history and slots unchanged", async () => {
    const card = await add("visa-0002-declines");
    const before = await services.account.get();
    const result = value(await services.credits.startPurchase(PACKS[0]!.id, null, { cardId: card.id }));
    expect(result).toMatchObject({ state: "declined", card: { last4: "0002" }, slotsBefore: null, slotsAfter: null });
    expect(await services.account.get()).toEqual(before);
    expect(await purchases()).toEqual([]);
  });

  it("checkout saves once, keeps its receipt, and pays without saving at capacity", async () => {
    const purchase = value(await services.credits.startPurchase(PACKS[0]!.id, null));
    const [one, two] = await Promise.all([services.credits.pay(purchase.id, { saveCard: true }), services.credits.pay(purchase.id, { saveCard: true })]);
    expect(value(one)).toEqual(value(two));
    expect(value(one)).toMatchObject({ state: "completed", cardSaved: { saved: true }, card: { last4: "4242" } });
    expect(await services.cards.list()).toHaveLength(1);
    expect(await purchases()).toHaveLength(1);
    for (let i = 1; i < 5; i++) await add("mc-4444");
    const next = value(await services.credits.startPurchase(PACKS[0]!.id, null));
    const full = value(await services.credits.pay(next.id, { saveCard: true }));
    expect(full).toMatchObject({ state: "completed", cardSaved: { saved: false, reason: "limit" }, slotsBefore: 10, slotsAfter: 15 });
    expect(value(await services.credits.getPurchase(next.id))).toEqual(full);
    expect(await services.cards.list()).toHaveLength(5);
    expect(await purchases()).toHaveLength(2);
  });

  it("a failed or declined checkout never saves a card or adds money", async () => {
    const purchase = value(await services.credits.startPurchase(PACKS[0]!.id, null));
    const before = await services.account.get();
    await services.demo!.set({ failPay: true });
    expect(await services.credits.pay(purchase.id, { saveCard: true })).toEqual({ ok: false, error: "storage" });
    await services.demo!.set({ failPay: false });
    expect(value(await services.credits.pay(purchase.id, { saveCard: true, demoCard: "visa-0002-declines" })).state).toBe("declined");
    expect(await services.account.get()).toEqual(before);
    expect(await services.cards.list()).toEqual([]);
    expect(await purchases()).toEqual([]);
  });

  it("a caller bound to a different displayed account cannot create a purchase", async () => {
    expect(await services.credits.startPurchase(PACKS[0]!.id, null, undefined, { accountId: "another" })).toEqual({ ok: false, error: "storage" });
    expect(await db.getAll("purchases")).toEqual([]);
  });

  it("rechecks a selected card in the purchase transaction after another caller removes it", async () => {
    const card = await add("visa-4242");
    const original = db.write;
    vi.spyOn(db, "write").mockImplementationOnce(async (stores, work, signal, scope) => {
      await original(["cards"], (s) => { s.cards.delete(card.id); });
      return original(stores, work, signal, scope);
    });
    expect(await services.credits.startPurchase(PACKS[0]!.id, null, { cardId: card.id })).toEqual({ ok: false, error: "card" });
    expect(await services.account.get()).toMatchObject({ balance: 120, slotLimit: 2 });
    expect(await purchases()).toEqual([]);
    expect(await db.getAll("purchases")).toEqual([]);
  });

  it("a new session during the provider delay cannot complete the old session's payment", async () => {
    const purchase = value(await services.credits.startPurchase(PACKS[0]!.id, null));
    const original = db.get;
    vi.spyOn(db, "get").mockImplementation(async (store, key, scope) => {
      const result = await original(store, key, scope);
      if (key === "settings") await signInTestDemo();
      return result;
    });
    expect(await services.credits.pay(purchase.id, { saveCard: true }, { accountId: "demo" })).toEqual({ ok: false, error: "storage" });
    expect(await services.account.get()).toMatchObject({ balance: 120, slotLimit: 2 });
    expect(await services.cards.list()).toEqual([]);
    expect(await purchases()).toEqual([]);
  });
});
