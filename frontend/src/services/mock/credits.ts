import { fail, ok, purchaseId, type AccountScope, type CreditsPort, type DemoSettings, type HistoryRow, type Purchase, type PurchaseId } from "../contracts";
import { PACKS } from "../rules/credits";
import { slotLimitAfterPurchase } from "../rules/slots";
import { DEMO_PAYMENT_CARDS, isCardExpired, readSavedCard, saveDemoCard, summarizeCard } from "./cards";
import * as db from "./db";

type AccountRecord = { balance: number; slotLimit: number };
const DEFAULT_ACCOUNT: AccountRecord = { balance: 120, slotLimit: 2 };

function withSlots(purchase: Purchase): Purchase {
  return { ...purchase, slotsBefore: purchase.slotsBefore ?? null, slotsAfter: purchase.slotsAfter ?? null,
    card: purchase.card ?? null, cardSaved: purchase.cardSaved ?? null };
}
function emitPurchase(id: PurchaseId): void {
  db.emit({ kind: "purchase", purchaseId: id });
  db.emit({ kind: "credits" });
}
const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
async function complete(s: Record<db.StoreName, IDBObjectStore>, purchase: Purchase, declined: boolean) {
  purchase.finishedAt = Date.now();
  purchase.state = declined ? "declined" : "completed";
  if (!declined) {
    const account = await db.req(s.kv.get("account")) as AccountRecord | undefined ?? { ...DEFAULT_ACCOUNT };
    purchase.slotsBefore = account.slotLimit;
    purchase.slotsAfter = slotLimitAfterPurchase(account.slotLimit);
    purchase.firstPurchase = account.slotLimit === 2;
    account.slotLimit = purchase.slotsAfter;
    account.balance += purchase.pack.credits;
    const row: HistoryRow = { id: crypto.randomUUID(), kind: "purchase", at: purchase.finishedAt,
      amount: purchase.pack.credits, pack: purchase.pack, ...(purchase.card ? { card: purchase.card } : {}) };
    await db.req(s.kv.put(account, "account"));
    await db.req(s.history.put(row));
  }
  await db.req(s.purchases.put(purchase));
}

export const credits: CreditsPort = {
  async packs() { return PACKS; },
  async history(page) {
    const rows = (await db.getAll<HistoryRow>("history")).sort((a, b) => b.at - a.at);
    const pages = Math.max(1, Math.ceil(rows.length / 20));
    return { rows: rows.slice((page - 1) * 20, page * 20), page, pages };
  },
  async startPurchase(packId, returnTo, opts, scope) {
    const pack = PACKS.find((p) => p.id === packId);
    if (!pack) return fail("pack");
    try {
      const bound = await db.bindDataScope(scope);
      const cfg = await db.get<Partial<DemoSettings>>("kv", "settings", bound);
      if (cfg?.failStart) return fail("storage");
      if (cfg?.startDelayMs) await delay(cfg.startDelayMs);
      if (opts?.cardId && cfg?.paymentDelayMs) await delay(cfg.paymentDelayMs);
      const id = purchaseId(crypto.randomUUID());
      const purchase: Purchase = { id, pack: structuredClone(pack), returnTo: structuredClone(returnTo),
        state: "awaiting", checkoutUrl: `/checkout/${id}`, firstPurchase: false, slotsBefore: null, slotsAfter: null,
        createdAt: Date.now(), finishedAt: null, card: null, cardSaved: null };
      const result = await db.write(["purchases", "kv", "history", "cards"], async (s) => {
        if (opts?.cardId) {
          const card = await readSavedCard(s, opts.cardId);
          if (!card || isCardExpired(card)) return fail("card");
          purchase.card = summarizeCard(card);
          await complete(s, purchase, card.declines);
        } else await db.req(s.purchases.put(purchase));
        return ok(purchase);
      }, undefined, bound);
      if (result.ok) emitPurchase(id);
      return result;
    } catch { return fail("storage"); }
  },
  async getPurchase(id, scope) {
    const purchase = await db.get<Purchase>("purchases", id, scope);
    return purchase ? ok(withSlots(purchase)) : fail("not-found");
  },
  async pay(id, opts, scope) {
    try {
      const bound = await db.bindDataScope(scope);
      const initial = await db.get<Purchase>("purchases", id, bound);
      if (!initial) return fail("not-found");
      if (initial.state !== "awaiting") return ok(withSlots(initial));
      const cfg = await db.get<Partial<DemoSettings>>("kv", "settings", bound);
      if (cfg?.failPay) return fail("storage");
      await delay(cfg?.paymentDelayMs ?? 1200);
      const result = await db.write(["purchases", "kv", "history", "cards"], async (s) => {
        const purchase = await db.req(s.purchases.get(id)) as Purchase | undefined;
        if (!purchase || purchase.state !== "awaiting") return { purchase, changed: false, saved: false };
        const demoCard = opts?.demoCard ?? "visa-4242";
        const card = DEMO_PAYMENT_CARDS[demoCard];
        if (!card) throw new Error("Unknown demo card.");
        const declined = cfg?.payment === "declined" || card.declines || isCardExpired(card);
        // Historical 002 provider purchases retain their generic payment label unless card information was requested.
        purchase.card = opts?.saveCard || opts?.demoCard ? summarizeCard(card) : null;
        purchase.cardSaved = null;
        let saved = false;
        if (!declined && opts?.saveCard) {
          saved = Boolean(await saveDemoCard(s, demoCard));
          purchase.cardSaved = saved ? { saved: true } : { saved: false, reason: "limit" };
        }
        await complete(s, purchase, declined);
        return { purchase, changed: true, saved };
      }, undefined, bound);
      if (result.changed) emitPurchase(id);
      if (result.saved) db.emit({ kind: "cards" });
      return result.purchase ? ok(withSlots(result.purchase)) : fail("not-found");
    } catch { return fail("storage"); }
  },
  async cancelPurchase(id, scope?: AccountScope) {
    const result = await db.write(["purchases"], async (s) => {
      const purchase = await db.req(s.purchases.get(id)) as Purchase | undefined;
      if (!purchase || purchase.state !== "awaiting") return { purchase, changed: false };
      purchase.state = "cancelled";
      purchase.finishedAt = Date.now();
      s.purchases.put(purchase);
      return { purchase, changed: true };
    }, undefined, scope);
    if (result.changed) emitPurchase(id);
    return result.purchase ? ok(withSlots(result.purchase)) : fail("not-found");
  },
  async sweep(keep, scope) {
    const cancelled = await db.write(["purchases"], async (s) => {
      const purchases = await db.req(s.purchases.getAll()) as Purchase[];
      const ids: PurchaseId[] = [];
      for (const purchase of purchases) {
        if (purchase.state !== "awaiting" || purchase.id === keep) continue;
        purchase.state = "cancelled";
        purchase.finishedAt = Date.now();
        s.purchases.put(purchase);
        ids.push(purchase.id);
      }
      return ids;
    }, undefined, scope);
    for (const id of cancelled) emitPurchase(id);
  },
};
