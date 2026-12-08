---
description: "Implementation tasks for Settings on mock services"
---

# Tasks: Settings on mock services

**Input**: `specs/005-settings-mock/`
**Prerequisites**: [plan.md](./plan.md), [spec.md](./spec.md), [research.md](./research.md),
[data-model.md](./data-model.md), [contracts/settings.md](./contracts/settings.md), and
[ui-spec.md](./ui-spec.md), approved 2026-11-26.
**Tests**: Vitest for contracts, state and invariants. Playwright + axe per story under `frontend/e2e/`.
**Format**: `[ID] [P?] [Story?] Description`. `[P]` marks work on disjoint files after the stated prerequisites.
UI tasks marked `(ui-builder)` connect the production routes to the approved Views.

## Phase 1: Setup

- [X] T001 Run the existing build, lint, lint:css and unit baseline from `frontend/package.json` and record command outcomes in `specs/005-settings-mock/quickstart.md` before wiring the feature.
- [X] T002 [P] Read the shared fixtures in `frontend/e2e/support/auth.ts` and `frontend/src/services/mock/test-auth.ts` and reuse them for Settings sign-in, fresh accounts and fault injection.

## Phase 2: Shared contracts and route

- [X] T003 Define the shared Settings types in `frontend/src/services/contracts.ts` from `specs/005-settings-mock/contracts/settings.md`, including `AccountSummary`, card setup and card summary types, `PaymentMethodsPort`, and purchase inputs. Land required changes to `AuthPort`, `Services` and the activation result with their implementations and callers in the owning story phases so each increment typechecks.
- [X] T004 Add non-destructive IndexedDB migrations in `frontend/src/services/mock/auth-db.ts` and `frontend/src/services/mock/db.ts` for `welcomed`, `photos`, `cards` and `cardSetups`. Preserve v1 data and old sessions, make absent `AuthAccount.welcome` equivalent to `true`, and treat absent card and photo records as empty.
- [X] T005 Prepare account-scoped query and event wiring in `frontend/src/services/index.tsx` and `frontend/src/services/mock/index.ts`. Reuse session change and account-change invalidation, and register the `cards` event and service alongside US4's real mock implementation. Keep the composition usable for older accounts with no settings data.
- [X] T006 (ui-builder) Wire `frontend/src/features/settings/SettingsPage.tsx` and `frontend/src/app/router.tsx` to `ui-spec.md` S1 and `frontend/src/features/settings/views/SettingsView.tsx` and `parts.tsx`. Add index, section validation, legacy `#microphone` redirect, signed-in guard, account-menu entry, and the approved loading/error/retry states. Keep Profile at the desktop index and the section list at the phone index. Wire section data in the story phases.

## Phase 3: US1 — Check and change the microphone (P1, MVP)

**Independent test**: Follow the blocked-mic link from Studio. Settings opens Microphone without a prompt. Start a
check, choose a test device, and verify the next take uses it. Stop and navigation both release input.

- [X] T007 [P] [US1] Extend `frontend/src/services/media/mic-preference.test.ts` for old bare IDs, per-account device and label persistence, and preference removal.
- [X] T008 [P] [US1] (ui-builder) Add `frontend/e2e/flow-settings-microphone.spec.ts` for `ui-spec.md` S1/S5 and `frontend/src/features/settings/views/MicrophoneSection.tsx`. Verify permission only on Test, level and voice detection, picker persistence, missing/blocked/no-input recovery, Stop/timeout, Studio link and Back. Check EN/RU, Chrome phone layout and axe.
- [X] T009 [US1] Extend `frontend/src/services/media/mic-preference.ts` to read legacy bare IDs and save `{ deviceId, label }` per account/browser. Update existing preference reads in `frontend/src/services/mock/index.ts` and writes in `frontend/src/features/auth/pages/MicrophonePage.tsx`.
- [X] T010 [US1] (ui-builder) Wire `ui-spec.md` S5 and `frontend/src/features/settings/views/MicrophoneSection.tsx` in `frontend/src/features/settings/SettingsPage.tsx`. Reuse `frontend/src/services/media/mic-check.ts`. Show saved input before permission, populate the picker on Test, show the silent hint after 10 seconds, stop within 15 seconds, and release tracks on Stop, device change, route change or unmount. A missing saved device uses the default and says so.
- [X] T011 [US1] (ui-builder) Connect `frontend/src/features/studio/StudioPage.tsx` to `/settings/microphone` for `ui-spec.md` S5 and verify the selected input affects the next take. Reuse `frontend/src/features/settings/views/MicrophoneSection.tsx` as the landing view and preserve browser Back.

## Phase 4: US2 — Change or set a password (P1)

**Independent test**: Enter a matching new password twice from Account. The browser stays signed in, other sessions
end, and the old password fails at the next sign-in. A Google-only account can set its first password.

- [X] T012 [P] [US2] Add password contract tests in `frontend/src/services/mock/settings-password.test.ts` for an active session, missing/revoked session, a weak password, service failure, other-session revocation, old-password rejection, and Google-only set versus an existing password.
- [X] T013 [P] [US2] (ui-builder) Add `frontend/e2e/flow-settings-password.spec.ts` for `ui-spec.md` S3 and `frontend/src/features/settings/views/PasswordDialog.tsx`. Cover two new-password fields, validation, pending/duplicate click, retry, normal change, first set, and sign-in with the old/new password. Verify EN/RU, phone sheet and axe.
- [X] T014 [US2] Implement `changePassword({ next })` and `setPassword({ next })` in `frontend/src/services/mock/auth.ts` with the existing rule in `frontend/src/services/rules/auth.ts`. Validate the active session, require at least 8 characters, distinguish password presence, hash outside the transaction, and revoke other sessions in the same write as a successful change. Reuse `failAuth`.
- [X] T015 [US2] (ui-builder) Wire `ui-spec.md` S3 and the approved `frontend/src/features/settings/views/AccountSection.tsx` and `PasswordDialog.tsx` through `frontend/src/features/settings/SettingsPage.tsx` and `frontend/src/services/index.tsx`. Validate matching fields before sending, disable while pending, keep input on recoverable error, and close/show a toast on confirmed success. Preserve the current session and guard against late results.

## Phase 5: US3 — Delete the account and prevent a second welcome grant (P2)

**Independent test**: Delete a fresh account with an active project and an open second tab. Check the one-shot notice,
revoked sessions and zero welcome credits when the same address registers again by email or Google.

- [X] T016 [P] [US3] Add `frontend/src/services/mock/settings-delete.test.ts` for project/credit/reservation counts, summary failure, deletion failure/retry, duplicate calls, preparation in progress, cleanup, and address reuse. Check that a previously welcomed email gets zero by email and Google, an account deleted before activation is eligible for 120, and existing v1 accounts retain the first-grant behavior.
- [X] T017 [P] [US3] (ui-builder) Add `frontend/e2e/flow-settings-delete.spec.ts` for `ui-spec.md` S3/S7/S10 and `frontend/src/features/settings/views/DeleteDialog.tsx`, `frontend/src/features/auth/views/SignInView.tsx` and `MicrophoneView.tsx`. Cover real-route summary and retry, successful deletion, concurrent clicks, another tab, one-shot notice, re-registration, EN/RU and axe.
- [X] T018 [US3] Implement `accountSummary()` and `deleteAccount()` in `frontend/src/services/mock/auth.ts`. Count saved projects, balance plus reserved credits, and queued/preparing projects. Remove the registry, sessions, codes, sign-in entries and profile photo in the auth transaction, write the welcome fingerprint when applicable, invalidate the sessions after commit and clean up each account's data DB and mic choice. Invalidate access before waiting for cross-tab IndexedDB handles and prevent post-deletion preparation writes.
- [X] T019 [US3] Implement welcome eligibility in `frontend/src/services/mock/auth-db.ts`, `frontend/src/services/mock/auth.ts` and `frontend/src/services/mock/db.ts`. Use the case-insensitive email fingerprint for email and Google account creation, issue 120 once on eligible activation, omit both balance increment and history for an ineligible account, and return the amount actually granted.
- [X] T020 [US3] (ui-builder) Wire `ui-spec.md` S3/S7 via `frontend/src/features/settings/SettingsPage.tsx`, `frontend/src/services/index.tsx` and `frontend/src/features/auth/pages/SignInPage.tsx`. Use `frontend/src/features/settings/views/DeleteDialog.tsx` and `frontend/src/features/auth/views/SignInView.tsx` for loading, retry, confirmation and the one-shot notice. The initiating tab lands on plain sign-in; other tabs use the existing auth redirect. Keep actions on the current account and preserve recoverable errors.
- [X] T021 [US3] (ui-builder) Wire `ui-spec.md` S10 with `frontend/src/features/auth/views/SignUpView.tsx` and `MicrophoneView.tsx`. In `frontend/src/features/auth/pages/MicrophonePage.tsx` select the welcome toast from the activation result and keep the approved conditional sign-up copy in `frontend/src/i18n/locales/en.ts` and `ru.ts`.

## Phase 6: US4 — Manage and pay with saved cards (P2)

**Independent test**: Add a demo card in Payment methods, buy without leaving Credits, and verify the history card.
Decline, expiry and removal yield no charge. Removing the last valid card returns Buy to provider checkout.

- [X] T022 [P] [US4] Add `frontend/src/services/mock/cards.test.ts` for per-account isolation; provider setup, success, cancel and failure; 5-card limit; first/default replacement; expiry; and removing cards. The next default is the newest remaining valid card.
- [X] T023 [P] [US4] Extend `frontend/src/services/mock/credits.test.ts` and `frontend/src/services/mock/credits-history.test.ts` for saved-card paying once, missing/expired/declined cards, balance/history/slots atomicity, save-on-checkout and the 5-card limit. Assert a failure never adds credits or a purchase history row.
- [X] T024 [P] [US4] (ui-builder) Add `frontend/e2e/flow-settings-cards.spec.ts` for `ui-spec.md` S4/S6/S8/S9 and `frontend/src/features/settings/views/PaymentSection.tsx`, `frontend/src/features/credits/views/CreditsView.tsx` and `frontend/src/features/checkout/views/CheckoutView.tsx`. Exercise add/cancel/error, default and removal, declined/no money change, saved-card history, another-card checkout, save success and limit. Verify the phone warning and Change menu in EN/RU and run axe.
- [X] T025 [US4] Implement `PaymentMethodsPort` in `frontend/src/services/mock/cards.ts` with the per-account stores in `frontend/src/services/mock/db.ts`. Store demo provider references, brand, last four, expiry and added date. Enforce a maximum of 5 cards, derive expiration, keep one eligible default, and emit confirmed card changes. Add the `fail:cards` preset through `frontend/src/services/mock/index.ts` and the existing demo parser.
- [X] T026 [US4] Extend `frontend/src/services/mock/credits.ts` and `frontend/src/services/mock/db.ts` with transactional saved-card purchase and checkout-save paths. Use existing purchase IDs/idempotency semantics, verify the card still belongs to the account and is chargeable, preserve 002/003 credit and slot rules, and return the card summary and save outcome.
- [X] T027 [US4] (ui-builder) Wire `ui-spec.md` S4 and `frontend/src/features/settings/views/PaymentSection.tsx` in `frontend/src/features/settings/SettingsPage.tsx` and `frontend/src/services/index.tsx`. Implement pending, retryable errors, default/remove, phone card sheets, the card limit and setup return notices using confirmed outcomes.
- [X] T028 [US4] (ui-builder) Create `frontend/src/features/checkout/CardSetupPage.tsx` and the authenticated provider-stand-in route in `frontend/src/app/router.tsx` for `ui-spec.md` S6 and `CardSetupView` in `frontend/src/features/checkout/views/CheckoutView.tsx`. Bind demo selection, complete/cancel/back, missing setup and retry. Return to validated `/settings/payment?setup=<id>`.
- [X] T029 [US4] (ui-builder) Wire `ui-spec.md` S8 in `frontend/src/features/credits/CreditsPage.tsx` with `frontend/src/features/credits/views/CreditsView.tsx` and `frontend/src/services/index.tsx`. Offer default, explicit override or provider checkout, handle declined/removed/expired cards and live card changes, render confirmed history card, and maintain the approved phone warning and footer. Guard Buy against duplicate triggers and late results.
- [X] T030 [US4] (ui-builder) Wire `ui-spec.md` S9 in `frontend/src/features/checkout/CheckoutPage.tsx` and `frontend/src/features/checkout/views/CheckoutView.tsx` using authoritative card counts and `MAX_CARDS`. Send the checkbox choice, use the purchase result for added or limit notices, and keep retry and cancellation recoverable.

## Phase 7: US5 — Set profile name and photo (P3)

**Independent test**: Save a name and photo, verify the menu updates in another tab, and remove the photo to restore
initials. A failed save retains the draft and leaves the saved profile intact.

- [X] T031 [P] [US5] Add `frontend/src/services/rules/profile.test.ts` and `frontend/src/services/mock/settings-profile.test.ts` for trimmed 1–40-character names or null, Google and v1 defaults, atomic photo/name updates, photo deletion and failure behavior.
- [X] T032 [P] [US5] (ui-builder) Add `frontend/e2e/flow-settings-profile.spec.ts` for `ui-spec.md` S2 and `frontend/src/features/settings/views/ProfileSection.tsx`. Check valid photo preview, type/size refusal, save/discard/remove, retry, other-tab menu changes, phone name field, EN/RU and axe.
- [X] T033 [US5] Implement `frontend/src/services/rules/profile.ts`, `frontend/src/services/mock/auth.ts` and `frontend/src/services/mock/auth-db.ts` profile operations. Persist the name and 256 × 256 WebP blob together. Apply the name's 1–40-character trimmed rule or empty fallback, preserve existing photos when omitted, and start new Google accounts with their Google name. Emit a same-account session update.
- [X] T034 [US5] (ui-builder) Wire `ui-spec.md` S2 in `frontend/src/features/settings/SettingsPage.tsx` with `frontend/src/features/settings/views/ProfileSection.tsx`. Validate JPG/PNG/WebP ≤ 5 MB before creating a centred 256 × 256 WebP crop, handle decode failure, clean up object URLs, and maintain draft, persisted and pending states.
- [X] T035 [US5] (ui-builder) Update `frontend/src/app/ProductShell.tsx` and `frontend/src/app/shells/Shells.tsx` using `ui-spec.md` S1/S2 and `frontend/src/features/settings/views/ProfileSection.tsx` as the identity reference. Use the saved name/photo or email/initials consistently in desktop and phone menus, and propagate changes within 1 second to other open tabs without a same-account reload.

## Phase 8: Integration and design QA

- [X] T036 (ui-builder) Add route smoke and phone layout coverage in `frontend/e2e/smoke.spec.ts` and `frontend/e2e/mobile-layout.spec.ts` for `ui-spec.md` S1–S10 and the approved views under `frontend/src/features/settings/views/`, `frontend/src/features/credits/views/CreditsView.tsx` and `frontend/src/features/checkout/views/CheckoutView.tsx`. Include EN/RU, route guards and overflow at 390 px, plus the 430 px password and declined-Credits regressions.
- [X] T037 Execute the scenarios in `specs/005-settings-mock/quickstart.md` and run build, lint, lint:css, unit, quick E2E and full E2E through `frontend/package.json`. Record executable results and distinguish browser simulation from physical-device checks.
- [X] T038 Run the mandatory `/speckit-design-qa` hook in `.specify/extensions.yml`. Compare S1–S10 at 1440 × 900 and 390 × 844 in EN/RU against `specs/005-settings-mock/design/screens/` and the round-3 captures, and write `specs/005-settings-mock/design/qa-report.md` with findings.

## Dependencies and execution order

- Phase 1 precedes Phase 2. T003 defines the types for migrations and composition. T004–T006 establish storage, query/router wiring and the shared shell. Story port bodies complete this wiring as each increment is built.
- US1 establishes microphone preferences used by deletion cleanup. US2 and US3 share auth/session code, so sequence their writes to `auth.ts`. US4 requires the account data migration and existing Credits and checkout contracts. US5 shares the auth migration and session shape but needs no payment functionality.
- The `[P]` tests inside each story can be authored together after its contracts are established. For example, T022–T024 touch separate service and browser test files. Serialize edits to `SettingsPage.tsx`, `services/index.tsx`, `mock/auth.ts` and `mock/db.ts` across stories.
- Run verification for each story before the next integration that shares its files. Phase 8 covers all five stories and the post-implementation hook.

## Implementation strategy

Validate the shared route and microphone story first as the MVP. Add password change next, then account deletion and
welcome eligibility. Add saved-card management and payment, then profile identity. Keep each increment independently
testable through the normal entry points and use the approved prototype for visual comparison.
