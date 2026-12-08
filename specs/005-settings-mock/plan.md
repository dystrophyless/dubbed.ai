# Implementation Plan: Settings on mock services

**Branch**: `005-settings-mock` | **Date**: 2026-11-18 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `specs/005-settings-mock/spec.md`

## Summary

A signed-in `/settings` page in the ordinary shell based on the Settings variant approved on 2026-11-26. `AuthPort`
gains `changePassword`, `setPassword`, `accountSummary` and `deleteAccount` (R1, `contracts/settings.md`), implemented
in `services/mock/auth.ts`. A signed-in user enters the new password twice. A successful change revokes the account's
other sessions (R2). Deletion removes the registry entry first, then the data database (R3), and lands this tab on sign-in
with an "Account deleted" notice (R5). A one-way email fingerprint prevents a second grant of the 120 welcome credits
after deletion (R4). The Microphone section reuses the 004 mic check and asks for permission on test (R6).

After the owner's design review (2026-11-18) the page gets a section menu — Profile · Account · Payment methods ·
Microphone — with one route per section (R13), a new Settings archetype variant designed by design-architect. Profile
(name, photo) lives on the account record (R12). Saved cards get a new `PaymentMethodsPort` in the account's data
database (R10); cards are added through a demo provider page, and Credits can charge a saved card in one transaction
without leaving Dubbed (R11).

## Technical Context

**Language/Version**: TypeScript (strict) 7, React 19

**Primary Dependencies**: as 001–004 — Vite 8, React Router 8, TanStack Query 5, react-i18next, Lucide, the kit
(`Card`, `CardHeader`, `List`, `ListItem`, `IconTile`, `Button`, `Dialog`, `PasswordField`, `Select`, `Alert`,
`EmptyState`, `SkeletonText`, `toast`) and media (`LevelMeter`). Web Crypto, Web Audio, `MediaDevices`. No new
dependencies.

**Storage**: IndexedDB `dubbed-mock-auth` v2 (new store `welcomed`; `AuthAccount.welcome`);
per-account data databases (seed depends on `welcome`); localStorage `dubbed.mic.<accountId>` now
`{ deviceId, label }`; sessionStorage `dubbed.notice`.

**Testing**: Vitest — `mock/settings.test.ts` (change password: valid active session, weak password rejected, success revokes other sessions
and keeps the current session, old password rejected on sign-in; set password: Google-only only; delete: registry + data gone, sign-in as unknown,
failure changes nothing, second call; welcome: deleted activated email → 0 credits on re-sign-up by email and Google,
never-activated email → 120; summary counts), `media/mic-preference.test.ts` (old bare-id form). Playwright + axe —
`e2e/flow-settings-*.spec.ts` for all five stories (EN + RU), smoke for `/settings`, and mobile layout.

**Target Platform**: evergreen desktop and mobile browsers (as 001–004).

**Project Type**: Web application — SPA only (`frontend/`); backend later.

**Performance Goals**: Settings interactive at once (session only on load); the level meter at screen rate; the other
tabs reach sign-in within 1 s of a deletion.

**Constraints**: Settings archetype, tokens and kit only; EN + RU; WCAG 2.2 AA; 1440 × 900 and 390 × 844; passwords never
in URLs, logs or the change feed; no permission prompt on page open. Integration changes to earlier flows follow the
approved designs for the shell, studio microphone link, saved-card Credits and checkout, and sign-in and welcome notices.

**Scale/Scope**: `/settings/:section` (4 sections) + the demo add-card page; `AuthPort` +6 methods, new
`PaymentMethodsPort` (7 methods), `CreditsPort` +2 options; 3 dialogs; Credits' Buy gains a card choice.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | Status | How |
|---|---|---|
| I. Spec-driven delivery | ✅ | Spec clarified 2026-11-18 (3 owner answers, no open markers); this plan → `/speckit-design` → gate → tasks. Email change is out of scope (owner). |
| II. One design system | ✅ | Settings uses the approved section-menu variant in `design-system/templates.md`. Dialogs use the kit `Dialog`. The add-card page reuses the 002 checkout stand-in. |
| III. Owner approves design first | ✅ | The owner approved round 3 of `ui-spec.md` and the prototype on 2026-11-26. |
| IV. Every state, e2e-ready, two languages | ✅ | Page: loading, error + retry, ready. Password dialog: idle, field errors, submitting, service error, done; Google-only "set". Delete dialog: summary loading / error, ready, deleting, service error. Microphone: idle, asking, testing, heard, silent hint, blocked, missing, saved device gone. Playwright + axe per story, EN + RU. |
| V. Verify, then claim | ✅ | build, lint, lint:css, Vitest, e2e quick + full, design QA, screenshots at both sizes. |

Post-design re-check: contract changes add Settings calls to `AuthPort`, a `PaymentMethodsPort`, and purchase options.
Database upgrades add welcome fingerprints and profile photos to the auth store, and saved cards and card setups to each
account's data store. Complexity Tracking stays empty.

## Project Structure

### Documentation (this feature)

```text
specs/005-settings-mock/
├── spec.md              # clarified spec
├── plan.md              # this file
├── research.md          # Phase 0 decisions R1–R13
├── data-model.md        # changes to auth and data databases, invariants, page states
├── quickstart.md        # manual validation scenarios
├── contracts/
│   └── settings.md      # AuthPort additions, route, mic preference
├── ui-spec.md           # /speckit-design (after_plan hook)
└── tasks.md             # /speckit-tasks (after the design gate)
```

### Source Code

```text
frontend/src/
├── services/
│   ├── contracts.ts                  # AuthPort: changePassword, setPassword, accountSummary, deleteAccount; AccountSummary
│   ├── index.tsx                     # hooks; own-deletion flag → /sign-in + notice (R5)
│   ├── media/mic-preference.ts (+ test)  # { deviceId, label }, forget (R6)
│   └── mock/
│       ├── auth-db.ts                # v2: `welcomed` store, AuthAccount.welcome, emailFingerprint
│       ├── auth.ts                   # the four methods (R2–R4, R7); signUp / google set `welcome`
│       ├── settings.test.ts          # unit tests above
│       ├── db.ts                     # seed by `welcome` (R4); stores cards, cardSetups (R10)
│       ├── cards.ts (+ test)         # PaymentMethodsPort mock (R10–R11)
│       └── index.ts                  # studio reads the new preference form
├── app/router.tsx                    # /settings/:section, /checkout/setup/:id (R13, R11)
├── app/ProductShell.tsx              # avatar photo + display name (R12)
├── features/credits/                 # Buy with a saved card, Change, declined (US4-6, -7)
├── features/checkout/                # "Save this card"; the add-card stand-in page (R11)
├── services/rules/profile.ts (+ test)  # name rule, photo type/size, crop size (R12)
├── features/settings/
│   ├── SettingsPage.tsx              # wiring (ui-builder)
│   └── views/…                       # presentational views from the approved ui-spec (ui-designer)
├── features/auth/                    # sign-in shows the one-shot "Account deleted" notice; MicrophonePage saves the label
├── i18n/locales/en.ts, ru.ts         # settings strings
└── prototypes/005-settings-mock.tsx  # prototype states (ui-designer)
frontend/e2e/
├── flow-settings-*.spec.ts           # US1–US5 business flows
└── smoke.spec.ts, mobile-layout.spec.ts
specs/backend-backlog.md              # Settings (005) server guarantees
```

**Structure Decision**: SPA only, inside the existing layout: port additions and the mock under `services/`, the page
under `features/settings/` and routes in `app/router.tsx`. The integration points in 001–004 are listed above.

## Complexity Tracking

No violations.
