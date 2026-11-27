# Contract: Settings additions to AuthPort, route and microphone preference

Additive to `specs/004-auth-mock/contracts/auth.md`; nothing existing changes shape. `storage` = the service could not
be reached; nothing changed; retryable.

## AuthPort additions (`frontend/src/services/contracts.ts`)

```ts
export type AccountSummary = {
  /** saved projects (slots in use) */
  projects: number;
  /** balance + reserved: every credit the account holds */
  credits: number;
  /** projects queued or preparing (their preparation stops) */
  preparing: number;
};
export type AccountScope = { accountId: string };
export type DeleteAccountScope = AccountScope & { requestId?: string };
export type ActivationResult = Session & { welcomeCredits: number };

export interface AuthPort {
  // … 004 methods unchanged …

  /** active account with a password; revokes the account's other sessions on success */
  changePassword(input: { next: string }, scope: AccountScope): Promise<Outcome<Session, "weak-password" | "no-password" | "storage">>;
  /** active account without a password (Google only) */
  setPassword(input: { next: string }, scope: AccountScope): Promise<Outcome<Session, "weak-password" | "already-set" | "storage">>;
  /** active account: what deletion removes */
  accountSummary(scope: AccountScope): Promise<Outcome<AccountSummary, "storage">>;
  /** active account: immediate and permanent; ends every session; emits { kind: "session" } */
  deleteAccount(scope: DeleteAccountScope): Promise<Outcome<null, "storage">>;
  completeMicrophone(): Promise<Outcome<ActivationResult, "storage">>;
}
```

Rules:

- No session / not `active` → `storage` (the route guard prevents it; the page then reloads to sign-in).
- Settings account operations require the account displayed by the caller to match the active account. The same session
  must remain active through any write.
- `welcomeCredits` reports the grant from this activation. An activation that did not make a new grant returns 0. Account
  data is seeded before activation commits. A failed activation leaves the account in onboarding, where the seed can be
  retried or reused without adding a second welcome row.
- `next` is checked with `isPassword` (≥ 8 characters) before hashing; "entered twice and matching" is a page check.
- `deleteAccount` is idempotent from the user's view: a second call after success returns `storage` and changes nothing;
  the page disables Delete while the first call runs.
- Preparation money changes and the deletion registry write hold the same per-account lock in the mock. Physical data
  removal runs after the registry commit and lock release.
- Passwords never appear in errors, logs or the change feed.

## Hooks (`frontend/src/services/index.tsx`)

`useSavePassword(accountId)`, `useDeleteAccount(accountId)`, and `useAccountSummary(accountId, enabled)`.
`useDeleteAccount` tracks its request ID before calling. The committed session event carries that ID so the initiating tab
can show the one-shot notice (research R5).

## Microphone preference (`frontend/src/services/media/mic-preference.ts`)

```ts
export type MicChoice = { deviceId: string; label: string };
export function saveMicrophone(accountId: string, choice: MicChoice): boolean; // false if storage rejects the write
export function loadMicrophone(accountId: string): MicChoice | null;   // reads the 004 bare-id form too
export function forgetMicrophone(accountId: string): void;
```

The studio keeps passing `loadMicrophone(id)?.deviceId` as `{ ideal }`.

## Demo / test hooks

- `?demo=fail:auth` — the next auth call, Settings calls included, returns `storage`.
- `?demo=reset,signin` — the demo account (`demo@dubbed.test` / `dubbed-demo`), signed in.
- Test ids follow `design-system/quality.md`; the ui-spec names them.

## Profile (AuthPort additions, research R12)

```ts
export type Session = { /* 004 fields */ displayName: string | null; hasPhoto: boolean; createdAt: number };

export interface AuthPort {
  // …
  /** the account's photo (256 × 256 WebP) or null */
  photo(scope: AccountScope): Promise<Blob | null>;
  /** name: trimmed, 1–40 chars or "" (= none); photo: Blob replace · null remove · undefined keep; emits "session" */
  saveProfile(input: { name: string; photo?: Blob | null }, scope: AccountScope): Promise<Outcome<Session, "invalid-name" | "storage">>;
}
```

Type / size checks (JPG, PNG, WebP ≤ 5 MB) and the centred square crop happen on the page before `saveProfile`.

## PaymentMethodsPort (new, research R10–R11)

```ts
export type CardBrand = "visa" | "mastercard";
export type SavedCard = {
  id: string; brand: CardBrand; last4: string; expMonth: number; expYear: number;
  addedAt: number; isDefault: boolean; expired: boolean;
};
export type CardSummary = { brand: CardBrand; last4: string };
export type CardSetupState = "awaiting" | "added" | "cancelled" | "failed";
export type CardSetup = { id: string; state: CardSetupState; returnTo: string; setupUrl: string; card: SavedCard | null };
export type DemoCardId = "visa-4242" | "mc-4444" | "visa-0069-expired" | "visa-0002-declines";
export const MAX_CARDS = 5;

export interface PaymentMethodsPort {
  /** default first, then newest */
  list(): Promise<SavedCard[]>;
  startCardSetup(returnTo: string): Promise<Outcome<CardSetup, "limit" | "storage">>;
  getCardSetup(id: string): Promise<Outcome<CardSetup, "not-found">>;
  /** demo provider page only */
  completeCardSetup(id: string, demoCard: DemoCardId): Promise<Outcome<CardSetup, "not-found" | "limit" | "storage">>;
  cancelCardSetup(id: string): Promise<Outcome<CardSetup, "not-found">>;
  setDefault(cardId: string): Promise<Outcome<SavedCard[], "not-found" | "expired" | "storage">>;
  /** removing the default makes the newest remaining valid card the default */
  remove(cardId: string): Promise<Outcome<{ cards: SavedCard[]; newDefault: SavedCard | null }, "not-found" | "storage">>;
}
```

`Services.cards: PaymentMethodsPort`; change-feed kind `"cards"`.

The adapter accepts an optional final `AccountScope` on every cards call and on Credits purchase reads and mutations
(`startPurchase` after its options, `pay` after its options, `cancelPurchase` and `sweep` after their purchase ID).
Production callers pass the displayed account. A delayed payment retains its starting session and fails without changes
if that session is replaced or revoked before its write commits. Existing callers without a scope remain compatible.

## CreditsPort changes (002, additive)

```ts
startPurchase(packId: string, returnTo: ReturnTo, opts?: { cardId?: string }): Promise<Outcome<Purchase, "pack" | "card" | "storage">>;
//   with cardId: charged at once → Purchase.state "completed" | "declined"; "card" = missing or expired, nothing charged
pay(id: PurchaseId, opts?: { saveCard?: boolean; demoCard?: DemoCardId }): Promise<Outcome<Purchase, "not-found" | "storage">>;
//   Purchase gains: card: CardSummary | null; cardSaved: { saved: boolean; reason?: "limit" } | null
// HistoryRow "purchase" gains: card?: CardSummary
```

## Routes (updated)

| Path | Guard | Shell | Notes |
|---|---|---|---|
| `/settings` | `RequireAccount` | ordinary | Profile on desktop and the section list on phones, per approved `ui-spec.md` S1 |
| `/settings/:section` | `RequireAccount` | ordinary | `profile` · `account` · `payment` · `microphone`; unknown → `/settings`; `?setup=<id>` on `payment` shows the add-card result |
| `/checkout/setup/:setupId` | `RequireAccount` | none (provider stand-in) | demo cards; returns to `returnTo?setup=<id>` |

`/settings#microphone` redirects to `/settings/microphone`.

After deletion: this tab goes to `/sign-in` with the one-shot "Account deleted" notice. Other tabs go to `/sign-in?next=…`.

Demo: `?demo=fail:cards` — the next cards call returns `storage`.
