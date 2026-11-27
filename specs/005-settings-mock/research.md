# Research: Settings on mock services

Phase 0 decisions for `plan.md`. Each: decision · rationale · alternatives considered. The spec has no open
clarifications (owner answers 2026-11-18); these resolve the technical unknowns.

## R1 — Settings calls extend `AuthPort`

**Decision**: Three methods are added to the existing `AuthPort` (`contracts/settings.md`): `changePassword`,
`setPassword` (Google-only accounts) and `deleteAccount`, plus one read, `accountSummary`, for the deletion dialog.
The mock implements them in `services/mock/auth.ts` next to sign-in and reset. The existing 004 `changeEmail` (the
sign-up "wrong email?" step) is unchanged and not used by Settings.

**Rationale**: Passwords, sessions and accounts already live behind `AuthPort` and in `dubbed-mock-auth`; a second port
would split one account record across two services and two transactions.

**Alternatives**: a new `SettingsPort` (duplicates session lookup and the transaction helpers); putting deletion on
`AccountPort` (that port reads the account's *data* database, which deletion removes).

## R2 — Password change uses the active session and revokes other sessions

**Decision**: `changePassword({ next })` validates and hashes the new password outside the transaction. One
`dubbed-mock-auth` write checks that the session is active and the account has a password, stores the new hash and
revokes the account's other sessions (FR-007, FR-008). `setPassword({ next })` works only when the account has no
password (`already-set` otherwise) and does not revoke sessions.

**Rationale**: The owner chose a two-field form for signed-in users on 2026-11-26. Other tabs of this browser share the
current session and stay signed in. Other browsers use the account's other session records.

**Alternatives**: require the current password (superseded by the owner decision); revoke all sessions and sign in again
(the spec keeps this browser signed in).

## R3 — Deletion order: registry first, data second

**Decision**: `deleteAccount()` runs one `dubbed-mock-auth` write that removes the account record, its codes, its
throttle entries and all its sessions, clears `kv.current`, and (if the account had been given welcome credits) adds
its email fingerprint (R4). After that commits it emits `{ kind: "session" }` so open tabs release their database
connections, then cleans up the account's data database (`deleteDataDb(account.dataDb)`) and saved microphone choice.
A failure before the auth commit changes nothing (FR-012). The call returns `storage` in that case.

**Rationale**: Once the registry entry is gone, nothing can open the data — no session, no route, no data access — so
the visible result is all-or-nothing (SC-004) even if deleting the data database is slow: `deleteDatabase` waits while
other tabs still hold it open, and those tabs reload on the session event (004 R3) and release it. Any simulated
preparation timers live in tabs that reload, so they stop; nothing is charged or refunded afterwards (spec US3-3).
A data database left behind by a crash is unreachable and is removed by the demo "reset all accounts" sweep; the
server owns real atomicity (`specs/backend-backlog.md`).

**Alternatives**: data first (a failure in the middle leaves a live account with no projects — data loss the user
sees); a "deleting" state (an extra state machine the mock does not need).

## R4 — Welcome credits are not given twice to one email

**Decision**: `dubbed-mock-auth` gets a store `welcomed` (database version 2): key = hex SHA-256 of the normalised email,
value = `{ at }`. Deletion writes the fingerprint for an account that reached `active` (it had received the 120 credits).
Account creation (`signUp`, new-account `google`) checks it and sets `AuthAccount.welcome = false` when found
(otherwise `true`; records from 004 without the field count as `true`). The data database seed reads the flag: with
`welcome` it seeds as today (balance 120 + the welcome history row); without it, balance 0 and no welcome row. The
fingerprint is computed outside the transaction (Web Crypto would let it auto-commit). "Reset all accounts" deletes the
whole auth database, fingerprints included.

**Rationale**: FR-013 — remember only that an email was welcomed, not the address; the grant stays at activation
exactly as 004 FR-007 states, so concurrent activation keeps its "exactly once" guarantee.

**Alternatives**: a fingerprint written at activation for every account (also correct, but changes 004 activation
code for no visible gain); storing the email in clear (FR-013 forbids it); a salted hash (the mock has no server secret
— the backend will use a keyed hash, noted in the backlog).

## R5 — Where the user lands after deletion

**Decision**: Like this tab's own Sign out (004 R12), the deleting tab sets an "own deletion" flag before the call and,
on the session event, goes to plain `/sign-in` (no `next`) and writes a one-shot `sessionStorage` notice
`dubbed.notice = "account-deleted"`; the sign-in page shows it once as a success alert and removes it. Other tabs follow
the ordinary rule (sign-in with `next`, no notice).

**Rationale**: The tab reloads on the account change (004 R3), so router state is lost; `sessionStorage` survives the
`location.replace` in the same tab and does not leak to other tabs.

**Alternatives**: `?deleted=1` in the URL (stays in history and is shareable); a toast before reloading (gone on reload).

## R6 — Microphone panel without asking permission on open

**Decision**: The saved choice becomes `{ deviceId, label }` (localStorage `dubbed.mic.<accountId>`; a bare id from 004
reads as `{ deviceId, label: "" }`). On open the panel shows the saved label (or "Default microphone") without calling
`getUserMedia` (FR-006). "Test microphone" or opening the device list calls the existing `openMicCheck(deviceId)`,
which asks permission and returns the device list with labels; the level and "voice heard" detection are reused from
004 (`detectVoice`, 300 ms of voice; silent hint at 10 s). The test stops itself at 15 s (FR-004) or on Stop, and on
leaving the page. Choosing a device saves it at once and restarts a running test on it. If the saved id is not in the
list, the panel says the default is used (FR-005); the studio already records with `deviceId: { ideal }`, so it falls
back to the default by itself. `devicechange` while testing: if the active track ends, the test stops and shows
"no microphone".

**Rationale**: Reuses the 004 microphone code and the studio's existing preference read; a label is needed because
browsers hide device labels until permission is granted.

**Alternatives**: enumerate devices on open (labels empty without permission — useless list); prompt on open (FR-006).

## R7 — Data for the deletion dialog

**Decision**: `accountSummary()` returns `{ projects, credits, preparing }` read from the account's data database:
`projects` = saved projects (the slots in use), `credits` = balance + reserved (everything the account holds),
`preparing` = number of projects queued or preparing. The dialog fetches it when it opens; while loading the Delete
button is disabled; if it fails the dialog shows the error with "Try again" and still allows Cancel.

**Rationale**: FR-010 needs counts the Settings page does not otherwise show; reading it on demand keeps the page load
to the session only.

**Alternatives**: reuse `AccountPort.get` + the projects list (two queries, and the list is paged).

## R8 — Route and entry points

**Decision**: `/settings` (and `/settings/:section`, R13) is added to the `RequireAccount` group in the ordinary shell
(`ProductShell`), where the account menu already links. The studio's notice links to the Microphone section. The
`/styleguide/templates/settings` template is updated to the section-menu variant (design-architect, owner approval).

**Rationale**: FR-001; the shell links and the studio's `settingsHref` already point at `/settings`.

## R9 — Demo controls and tests

**Decision**: No new presets. `?demo=fail:auth` (existing `failAuth`) makes the next auth call — including the Settings
calls — fail with `storage`. A Google-only account is made through the existing Google stand-in. Unit tests
(`mock/settings.test.ts`) cover R2–R4 and R7; e2e `flow-settings-*.spec.ts` per story, a smoke for `/settings`, and the
mobile layout check.

## R10 — Saved cards live in the account's data database behind a new `PaymentMethodsPort`

**Decision** (owner review 2026-11-18, US4): a new port `PaymentMethodsPort` (`contracts/settings.md`) with the mock in
`services/mock/cards.ts`. Cards are a new store `cards` in the per-account data database (data DB version bump), so
deletion (R3) removes them with everything else and two accounts never see each other's cards (004 R2). A card record is
a provider stand-in reference + brand, last4, expiry, addedAt; the default is a single `kv.defaultCard` id, so "one
default" holds by construction. Expired is derived at read time from the expiry and the current month.

**Rationale**: Cards belong to the account's money data next to purchases and history; one transaction can then charge
a saved card, write the purchase, the history row and the balance (002 R-rules) atomically.

**Alternatives**: in `dubbed-mock-auth` (a second transaction for every saved-card purchase); on `CreditsPort` (mixes
Settings management into the purchase port — kept small instead: R11).

## R11 — Adding a card and paying with one

**Decision**: "Add card" calls `startCardSetup(returnTo)` → a `CardSetup` (`awaiting`) with a URL of a new demo provider
page `/checkout/setup/:setupId`, built from the 002 checkout stand-in (outside the shell, "Demo — no real money", demo
card choices: Visa 4242 valid, Mastercard 4444 valid, Visa 0069 expired, Visa 0002 declined-on-charge). The page calls
`completeCardSetup(id, demoCard)` or `cancelCardSetup(id)` and returns to `returnTo` with `?setup=<id>`; Settings reads
the setup and shows added / cancelled / failed. At 5 valid-or-expired cards `startCardSetup` returns `limit`.
Paying: `CreditsPort.startPurchase(packId, returnTo, { cardId })` with a card charges in the same transaction —
`completed` (credits, history row with the card, slots per 003) or `declined` (nothing changes) — and never leaves
Dubbed. A card that is missing (removed in another tab) or expired returns `card` and charges nothing. Without a card,
002 is unchanged except that the stand-in page offers "Save this card for next time" (`pay(id, { saveCard, demoCard })`);
saving over the limit pays without saving and the result says so (`saved: false, reason: "limit"`).

**Rationale**: Mirrors how real providers work (SetupIntent / hosted page for adding; off-session charge with a stored
reference for paying) without card data ever touching Dubbed (FR-018). The once-per-click guarantee keeps 002's
mechanism (the button is locked while the mutation runs; the mock completes a purchase at most once).

**Alternatives**: a card form inside Settings (Dubbed would handle card numbers — FR-018 forbids); always redirecting
even with a saved card (the owner asked for saved cards precisely to avoid that).

## R12 — Profile name and photo on the account record

**Decision**: `AuthAccount` gains `displayName: string | null` and the auth DB a store `photos` (key account id, value
`Blob` already cropped to 256 × 256 WebP on the page with a canvas). `Session` gains `displayName` and `hasPhoto`;
`AuthPort.photo()` returns the blob for the shell's avatar (object URL, revoked on change). `saveProfile({ name, photo })`
(`photo`: `Blob` = replace, `null` = remove, `undefined` = keep) writes both in one transaction and emits `session`, so
every tab's menu updates (SC-008) — this is a same-account change, which must not trigger the 004 R3 reload (the reload
rule compares account ids, so it does not). Google accounts start with `displayName = google.name` at creation; older
records fall back to `google?.name`. Type and size (JPG/PNG/WebP, ≤ 5 MB) are checked before cropping.

**Rationale**: The name and photo are shown by the shell for the signed-in account; keeping them with the account in
the auth database makes them available as soon as the session is known and deleted with the account (R3).

**Alternatives**: in the data database (the shell would open it just for the menu); storing the original file (up to
5 MB per account in IndexedDB for a 32 px avatar).

## R13 — Section routes

**Decision**: `/settings/:section` supports `profile | account | payment | microphone`. The approved `/settings` index
shows Profile on desktop and the section list on phones. `/settings#microphone` from 004/001 links is kept as
a redirect to `/settings/microphone`; the studio's `settingsHref` changes to `/settings/microphone`. Unknown section →
`/settings`.
