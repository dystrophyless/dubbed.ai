# Backend backlog

Review findings that live only inside the mock backend (`frontend/src/services/mock/**`) and are left for the real
server (FastAPI + PostgreSQL) to own. Each entry: where it came from, the scenario, what the server must guarantee.

The mock already handles many of these (0.1.1–0.1.9); they are listed so the server is built to the same guarantees.

## Guarantees the server must keep (from fixes already made in the mock)

- Money and state are decided in one transaction: reserve on Start, charge for finished steps and refund the rest on
  cancel, full refund on failure, slot limit checked at write time.
- A cancel that arrives after preparation finished returns a typed error (`state`), never a refund; removing a
  project in preparation is refused (`state`), never a silent paid cancel.
- An aborted take or upload writes nothing, even if the abort arrives just before commit.
- An older render can't publish over a newer build of the same version.
- Account balance, reserve and slots come from one consistent snapshot.
- A purchase completes at most once: provider confirmation / webhook is idempotent and re-reads purchase state in the transaction.
- The credit history row and balance change are written in one transaction; each project run has one row, updated in place.
- Abandoned checkout expiry is owned by the provider session; the mock cancels awaiting purchases when Credits opens
  (research R5, `specs/002-credits-flow-mock/research.md`).

## Auth (004)

- Deliver verification and reset codes by email and store them on the server; codes and reset tickets are single-use
  and expire on the server (FR-005, FR-021; `specs/004-auth-mock/research.md`).
- Replace the Google stand-in with Google OAuth and the mock's salted SHA-256 password hashes with argon2 or bcrypt.
- Enforce rate limits and sign-in lockout on the server: 5 wrong attempts per email lock sign-in for 1 minute; reset
  requests are throttled identically for existing and unknown emails (FR-013, FR-021).
- Revoke sessions across devices on password reset and sign-out; reset ends all other sessions, while sign-out revokes
  the current session across its open tabs (FR-015, FR-022).
- Enforce one account per normalised email even under concurrent sign-ups; grant welcome credits exactly once in the
  same transaction as account activation (FR-007, FR-008).

## Open

- **Slot limit for purchases made before feature 003** (code review of 003, 2026-11-16). The mock raises the stored
  limit by one step per completed purchase from 0.3.0 on; an account that already had several completed purchases in
  0.2.x keeps 10 instead of the FR-001 value (e.g. 3 purchases → 20). The server must set each account's limit from its
  completed purchases once at migration (`min(50, 10 + 5 × (n − 1))`, 2 with none) and then apply one step per
  completion in the purchase transaction, never above 50. Demo presets are not part of that backfill.

### From the 004 pre-commit review (mock-only, left for the server)

- `services/mock/auth.ts:275–283`, `auth-db.ts:74–80` — a password reset revokes the old session records but then
  replaces the browser-wide `kv.current`, so other tabs of the same browser read the new session and stay signed in
  (US5-5 holds only across browsers/devices). The server needs distinct per-client sessions and delivered revocation.
- `services/mock/auth.ts:164–175` — activation commits stage `active` before the data database is opened and seeded;
  if that open fails, `completeMicrophone` returns `storage` after the stage changed and without a session event. The
  server must activate and grant the welcome credits in one transaction.

## Settings (005)

- Delete an account in one server transaction: registry, sessions, codes, projects, takes, results, credits, history,
  slots; stop running preparation with no further charge or refund; revoke every session; delete stored media after
  commit (FR-011, FR-012; `specs/005-settings-mock/research.md` R3).
- Keep a keyed (server-secret) hash of every email that received welcome credits, written in the deletion transaction,
  and check it when an account is created, so the 120 credits are never granted twice to one email (FR-013, R4).
- Password change: validate the active session and the new password server-side, and revoke the account's other sessions
  in the transaction that updates the password (FR-007, FR-008, R2).
- Saved cards: store only the payment provider's customer / payment-method references; add cards through the provider's
  hosted setup flow; charge saved cards off-session with idempotency keys, handle 3-D Secure / "requires action" by
  sending the user to the provider; detach a card at the provider when it is removed or the account is deleted
  (FR-018…FR-022; `specs/005-settings-mock/research.md` R10–R11).
- Profile photos: validate type and size server-side, re-encode, strip metadata (FR-024, R12).
- Session check and purchase commit share one transaction / lock on the server, so a sign-out or session revocation
  can't land between them (code review of 005, 2026-12-08; mock: `services/mock/db.ts`, `services/mock/credits.ts`).
- Account deletion: after the logical delete commits, physical cleanup of stored data runs from a durable queue with
  retries, so an interrupted cleanup never leaves orphaned data (code review of 005, 2026-12-08; mock: `services/mock/auth.ts`).
- Saved-card purchases: besides the idempotency key per attempt, refuse a second saved-card charge for the same account
  while one is in progress, so a user who leaves Credits mid-payment and clicks Buy again on return is not charged twice
  (re-review of 005 fixes, 2026-12-08; the client guard in `features/credits/purchase-guard.ts` is only a safety net).
- Card setup: the setup state lives at the provider / server; a setup abandoned mid-Save (Back before the response)
  expires there and can't be completed later from a stale page (re-review of 005 fixes, 2026-12-08).
- Mock only, dropped with the mock: `?demo=fail:cardwrite` does not fail Cancel; test F's `holdStore('purchases')`
  barrier also holds the new page's sweep (re-review of 005 fixes, 2026-12-08).

## Accepted client limits (005, owner 2026-12-08)

- After a card action returns `expired` / `not-found`, the card's actions are enabled again for the moment until the
  list refresh lands.
- A microphone choice saved in another tab exactly while Settings opens can be missed until the next change or reload.
