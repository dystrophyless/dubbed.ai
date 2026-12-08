import {
  fail, MAX_CARDS, ok, type AccountScope, type CardSetup, type CardSetupState, type CardSummary, type DemoCardId,
  type PaymentMethodsPort, type SavedCard,
} from "../contracts";
import { emit, read, req, type StoreName } from "./db";

type DemoCard = CardSummary & { expMonth: number; expYear: number; declines: boolean };
type CardRecord = DemoCard & { id: string; ref: string; addedAt: number };
type SetupRecord = { id: string; state: CardSetupState; returnTo: string; cardId: string | null };
type CardStores = Pick<Record<StoreName, IDBObjectStore>, "cards" | "kv">;

export const DEMO_PAYMENT_CARDS: Readonly<Record<DemoCardId, Readonly<DemoCard>>> = {
  "visa-4242": { brand: "visa", last4: "4242", expMonth: 8, expYear: 2028, declines: false },
  "mc-4444": { brand: "mastercard", last4: "4444", expMonth: 11, expYear: 2027, declines: false },
  "visa-0069-expired": { brand: "visa", last4: "0069", expMonth: 3, expYear: 2024, declines: false },
  "visa-0002-declines": { brand: "visa", last4: "0002", expMonth: 12, expYear: 2029, declines: true },
};

const RETURN_TO = "/settings/payment";
const DEFAULT_CARD_KEY = "defaultCard";
const CARD_STORES: StoreName[] = ["cards", "kv"];
const SETUP_STORES: StoreName[] = [...CARD_STORES, "cardSetups"];

export function isCardExpired(card: Pick<DemoCard, "expYear" | "expMonth">, now = Date.now()): boolean {
  // A card expires at the start of the month following the printed expiry.
  return now >= Date.UTC(card.expYear, card.expMonth, 1);
}

export function summarizeCard({ brand, last4 }: CardSummary): CardSummary {
  return { brand, last4 };
}

export function readSavedCard(stores: Pick<CardStores, "cards">, id: string): Promise<CardRecord | undefined> {
  return req(stores.cards.get(id));
}

async function readCards(stores: CardStores) {
  const [records, preferredId] = await Promise.all([
    req(stores.cards.getAll()) as Promise<CardRecord[]>,
    req(stores.kv.get(DEFAULT_CARD_KEY)) as Promise<string | undefined>,
  ]);
  return { records: records.sort((a, b) => b.addedAt - a.addedAt), preferredId };
}

function eligibleDefault(records: CardRecord[], preferredId: string | undefined, now: number): CardRecord | undefined {
  const valid = records.filter((card) => !isCardExpired(card, now));
  return valid.find(({ id }) => id === preferredId) ?? valid[0];
}

function exposeCard(record: CardRecord, defaultId: string | undefined, now: number): SavedCard {
  const { id, expMonth, expYear, addedAt } = record;
  return { ...summarizeCard(record), id, expMonth, expYear, addedAt, isDefault: id === defaultId, expired: isCardExpired(record, now) };
}

function exposeCards(records: CardRecord[], defaultId: string | undefined, now: number): SavedCard[] {
  const cards = records.map((record) => exposeCard(record, defaultId, now));
  return cards.sort((a, b) => Number(b.isDefault) - Number(a.isDefault));
}

function writeDefault(stores: CardStores, defaultId: string | undefined) {
  return defaultId === undefined
    ? req(stores.kv.delete(DEFAULT_CARD_KEY))
    : req(stores.kv.put(defaultId, DEFAULT_CARD_KEY));
}

/** For checkout, call inside the transaction that also commits the purchase and its credit changes. */
export async function saveDemoCard(stores: CardStores, demoCard: DemoCardId, now = Date.now()): Promise<SavedCard | null> {
  const { records, preferredId } = await readCards(stores);
  if (records.length >= MAX_CARDS) return null;
  if (!Object.hasOwn(DEMO_PAYMENT_CARDS, demoCard)) throw new Error("Unknown demo card.");
  // The stand-in provides a separate opaque reference for each successful setup.
  const record: CardRecord = { ...DEMO_PAYMENT_CARDS[demoCard], id: crypto.randomUUID(), ref: crypto.randomUUID(), addedAt: now };
  const defaultCard = eligibleDefault(records, preferredId, now) ?? eligibleDefault([record], undefined, now);
  const defaultId = defaultCard?.id;
  await req(stores.cards.add(record));
  if (preferredId !== defaultId) await writeDefault(stores, defaultId);
  return exposeCard(record, defaultId, now);
}

function setupView(setup: SetupRecord, card: SavedCard | null = null): CardSetup {
  const { id, state } = setup;
  return { id, state, returnTo: RETURN_TO, setupUrl: `/checkout/setup/${id}`, card };
}

async function readSetupView(stores: CardStores, setup: SetupRecord): Promise<CardSetup> {
  if (setup.cardId === null) return setupView(setup);
  const { records, preferredId } = await readCards(stores);
  const record = records.find(({ id }) => id === setup.cardId);
  const now = Date.now();
  const defaultId = eligibleDefault(records, preferredId, now)?.id;
  return setupView(setup, record ? exposeCard(record, defaultId, now) : null);
}

type ScopedCardWrites = <T>(
  stores: StoreName[],
  work: (stores: Record<StoreName, IDBObjectStore>) => Promise<T> | T,
  scope?: AccountScope,
) => Promise<T>;

export function createMockCards({ consumeFailure, write }: {
  /** "read" = the list: only a read fault hits it; every other call is a write and takes either */
  consumeFailure: (kind?: "read") => boolean;
  write: ScopedCardWrites;
}) {
  return {
    async list(scope?: AccountScope) {
      if (consumeFailure("read")) throw new Error("Card storage unavailable.");
      return read(CARD_STORES, async (stores) => {
        const { records, preferredId } = await readCards(stores);
        const now = Date.now();
        return exposeCards(records, eligibleDefault(records, preferredId, now)?.id, now);
      }, scope);
    },

    async startCardSetup(returnTo: string, scope?: AccountScope) {
      if (consumeFailure() || returnTo !== RETURN_TO) return fail("storage");
      try {
        return await write(["cards", "cardSetups"], async (stores) => {
          if (await req(stores.cards.count()) >= MAX_CARDS) return fail("limit");
          const setup: SetupRecord = { id: crypto.randomUUID(), returnTo, state: "awaiting", cardId: null };
          await req(stores.cardSetups.add(setup));
          return ok(setupView(setup));
        }, scope);
      } catch { return fail("storage"); }
    },

    async getCardSetup(id: string, scope?: AccountScope) {
      try {
        return await read(SETUP_STORES, async (stores) => {
          const setup = await req(stores.cardSetups.get(id)) as SetupRecord | undefined;
          return setup ? ok(await readSetupView(stores, setup)) : fail("not-found");
        }, scope);
      } catch { return fail("not-found"); }
    },

    async completeCardSetup(id: string, demoCard: DemoCardId, scope?: AccountScope) {
      if (consumeFailure()) return fail("storage");
      try {
        const result = await write(SETUP_STORES, async (stores) => {
          const setup = await req(stores.cardSetups.get(id)) as SetupRecord | undefined;
          if (!setup) return { outcome: fail("not-found"), changed: false };
          if (setup.state === "failed") return { outcome: fail("limit"), changed: false };
          if (setup.state !== "awaiting") return { outcome: ok(await readSetupView(stores, setup)), changed: false };
          const card = await saveDemoCard(stores, demoCard);
          if (!card) {
            await req(stores.cardSetups.put({ ...setup, state: "failed" } satisfies SetupRecord));
            return { outcome: fail("limit"), changed: false };
          }
          const added: SetupRecord = { ...setup, state: "added", cardId: card.id };
          await req(stores.cardSetups.put(added));
          return { outcome: ok(setupView(added, card)), changed: true };
        }, scope);
        if (result.changed) emit({ kind: "cards" });
        return result.outcome;
      } catch { return fail("storage"); }
    },

    async cancelCardSetup(id: string, scope?: AccountScope) {
      try {
        return await write(SETUP_STORES, async (stores) => {
          const setup = await req(stores.cardSetups.get(id)) as SetupRecord | undefined;
          if (!setup) return fail("not-found");
          if (setup.state !== "awaiting") return ok(await readSetupView(stores, setup));
          const cancelled: SetupRecord = { ...setup, state: "cancelled" };
          await req(stores.cardSetups.put(cancelled));
          return ok(setupView(cancelled));
        }, scope);
      } catch { return fail("not-found"); }
    },

    async setDefault(id: string, scope?: AccountScope) {
      if (consumeFailure()) return fail("storage");
      try {
        const result = await write(CARD_STORES, async (stores) => {
          const { records } = await readCards(stores);
          const selected = records.find((card) => card.id === id);
          if (!selected) return fail("not-found");
          const now = Date.now();
          if (isCardExpired(selected, now)) return fail("expired");
          await writeDefault(stores, id);
          return ok(exposeCards(records, id, now));
        }, scope);
        if (result.ok) emit({ kind: "cards" });
        return result;
      } catch { return fail("storage"); }
    },

    async remove(id: string, scope?: AccountScope) {
      if (consumeFailure()) return fail("storage");
      try {
        const result = await write(CARD_STORES, async (stores) => {
          const { records, preferredId } = await readCards(stores);
          if (!records.some((card) => card.id === id)) return fail("not-found");
          const remaining = records.filter((card) => card.id !== id);
          const now = Date.now();
          const previousDefault = eligibleDefault(records, preferredId, now);
          const defaultCard = eligibleDefault(remaining, preferredId, now);
          const defaultId = defaultCard?.id;
          await req(stores.cards.delete(id));
          if (preferredId !== defaultId) await writeDefault(stores, defaultId);
          return ok({
            cards: exposeCards(remaining, defaultId, now),
            newDefault: defaultCard && defaultId !== previousDefault?.id ? exposeCard(defaultCard, defaultId, now) : null,
          });
        }, scope);
        if (result.ok) emit({ kind: "cards" });
        return result;
      } catch { return fail("storage"); }
    },
  } satisfies PaymentMethodsPort;
}
