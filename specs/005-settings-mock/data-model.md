# Data model: Settings on mock services

Extends `specs/004-auth-mock/data-model.md`. Only changes are listed.

## Auth database `dubbed-mock-auth` (version 1 → 2)

### AuthAccount (changed)

| Field | Change | Rule |
|---|---|---|
| `passwordHash` | written by `changePassword` / `setPassword` | new password ≥ 8 characters (`isPassword`) |
| `welcome` | **new**, `boolean`, optional | `false` when the email's fingerprint is in `welcomed` at creation; absent = `true` (004 records) |

Deleted by `deleteAccount` together with its sessions, codes (`[id, *]`) and sign-in throttle entries keyed by email.

### Welcomed (new store `welcomed`)

| Key | Value |
|---|---|
| hex SHA-256 of the normalised email | `{ at: number }` — when the account that received the credits was deleted |

Written only by `deleteAccount` for an account whose `stage` was `active`. Never read back as an email. Removed only by
"reset all accounts" (deletes the database).

### Session (unchanged shape)

`changePassword` sets `revokedAt` on every other session of the account; `deleteAccount` deletes all of them and
`kv.current`.

## Data database (per account)

Seeding at first open (004) depends on `AuthAccount.welcome`:

| `welcome` | `kv.account` | history |
|---|---|---|
| `true` / absent | balance 120, slotLimit 2 | welcome row (120) |
| `false` | balance 0, slotLimit 2 | empty |

Deleted whole by `deleteAccount` after the auth write commits (research R3).

## Browser storage

| Key | Value | Notes |
|---|---|---|
| `localStorage dubbed.mic.<accountId>` | `{"deviceId","label"}` JSON (004: bare id string — still read) | removed on deletion |
| `sessionStorage dubbed.notice` | `"account-deleted"` | one-shot, read and removed by sign-in |

## Invariants

- I1: After `deleteAccount` resolves `ok`, no session resolves to the account, sign-in with its email behaves as for an
  unknown email, and its data database is unreachable (SC-003).
- I2: A failed `deleteAccount` leaves the registry, sessions and data unchanged (FR-012).
- I3: An email whose activated account was deleted never seeds 120 credits again (FR-013, SC-006).
- I4: After `changePassword` `ok`, the old password fails sign-in and every other session of the account is revoked;
  the current session stays (FR-008).
- I5: A failed password change leaves the password and sessions unchanged.

## State: Settings page

```
loading ──► ready ──(change password)──► dialog: idle → submitting → { done | storage }
   │          ├──(delete)──► dialog: summary-loading → ready → deleting → { gone → /sign-in | storage }
   │          └──(microphone)──► idle → asking → { testing → heard | silent-hint } | blocked | missing
   └──► error (retry)
```

## Additions after the design review (US4, US5)

### AuthAccount

| Field | Rule |
|---|---|
| `displayName` (string or null) | trimmed 1–40 chars or null; Google accounts start with the Google name |

New auth store `photos`: key account id → `Blob` (256 × 256 WebP). Deleted with the account.

### Data database: `cards`, `cardSetups` stores (new) and `kv.defaultCard`

| Field | Rule |
|---|---|
| `id` | random |
| `ref` | demo provider reference (never a card number) |
| `brand`, `last4`, `expMonth`, `expYear` | from the demo card |
| `addedAt` | time added |
| `declines` | demo only: charges with this card are declined |

`kv.defaultCard`: id of a non-expired card or absent. `cardSetups`: `{ id, state, returnTo, cardId }`.

### Purchase / history (002)

`Purchase.card`, `Purchase.cardSaved`; history purchase row `card`.

### Invariants (cards, profile)

- I6: At most one default; it is never expired; with ≥ 1 valid card after an add or a removal there is a default.
- I7: At most 5 cards; a setup completing over the limit adds nothing (`limit`).
- I8: A saved-card purchase is completed at most once and writes balance, history, slots and the purchase in one
  transaction; a declined, missing or expired card changes nothing.
- I9: No card number or security code is stored anywhere.
- I10: Profile name and photo change together or not at all.
