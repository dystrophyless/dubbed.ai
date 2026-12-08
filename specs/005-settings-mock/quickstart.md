# Quickstart: Settings on mock services

Validates spec US1–US5 on the mock services. Interface: [contracts/settings.md](./contracts/settings.md); rules and
invariants: [data-model.md](./data-model.md).

## Prerequisites

```sh
cd frontend
npm run dev          # http://localhost:5174
```

Each scenario starts at `/?demo=reset,signin` (only the demo account exists, signed in). Demo account:
`demo@dubbed.test` / `dubbed-demo`. In a real browser a microphone is needed; e2e uses the fake-media Chromium flags.

## Scenarios

1. **Entry points (FR-001).** Account menu → Settings opens `/settings` with Profile, Account, Payment methods, and
   Microphone. The Email row is read-only and the language control is in the top bar. On a phone (390 × 844), the
   menu sheet has Settings too.
2. **No prompt on open (FR-006).** Open `/settings` in a fresh profile → no permission prompt; the panel names the saved
   microphone or "Default microphone".
3. **Microphone test (US1-2, US1-6).** Press "Test microphone" → permission prompt → allow → the level moves while you
   speak, "heard" shows; stay silent 10 s → the hint; the test ends by itself by 15 s or on Stop.
4. **Choose another microphone (US1-3, US1-5).** Pick a second device → saved confirmation; reload → still chosen.
   Record a take in the studio → it uses that device. Unplug it → the panel says the default is used.
5. **Blocked (US1-4).** Block the microphone in site settings → "Test microphone" → how to allow + "Try again".
6. **From the studio (US1-7).** In the studio, trigger the "microphone blocked" notice → its link → `/settings/microphone`
   with the panel in view; Back returns to the studio.
7. **Change password (US2-1…4).** Password → Change → enter a new password and repeat it. A 7-character password or
   mismatching repeat shows the field error. A valid matching password succeeds and keeps this browser signed in.
   Sign out, then try `dubbed-demo` → "Email or password is wrong". Sign in with the new password → works.
8. **Other sessions end (US2-4).** Sign in as the demo account; in the console of a second profile or via a unit test
   create a second session; change the password → the other session is signed out; this browser's other tabs stay.
9. **Google-only: set a password (US2-5).** `/?demo=reset` → Continue with Google → a new demo identity → finish the
   microphone step → Settings: Password row says "signs in with Google" + "Set a password" → set it → sign out → sign in
   with email + the new password → works.
10. **Delete account (US3-1, -2).** Sign up a fresh account, start a project → Settings → Delete account → the dialog
    names the project count and the credits that will be lost → Delete account → `/sign-in` with "Account deleted".
    Sign in with that email → "Email or password is wrong". A second tab open on `/projects` → shows sign-in.
11. **Deletion with preparation running (US3-3).** Start a project, while it prepares delete the account → the dialog
    says preparation will stop; after deletion nothing reappears.
12. **Failure (US3-4, FR-015).** `?demo=fail:auth` then Delete → error with "Try again", still signed in, all data there;
    the same for Change password.
13. **No second welcome (US3-5, SC-006).** Sign up `again@example.com`, finish → 120 credits; delete the account; sign up
    `again@example.com` again → finished account has 0 credits and no welcome row in Credits history. Same with Google.
14. **Demo account deletion.** Delete the demo account → sign-in; `/?demo=reset` brings it back with its data.
15. **Languages and layout (FR-016).** Switch to RU — every string translated; repeat 1, 7 and 10 at 390 × 844.

## Automated checks

```sh
cd frontend
npm run build && npm run lint && npm run lint:css && npm run test:unit
npm run test:e2e:quick    # then the full npm run test:e2e before a commit
```

### Pre-implementation baseline (2026-11-26)

- `npm.cmd run build` passed, with the existing Vite chunk-size warning.
- `npm.cmd run lint` and `npm.cmd run lint:css` passed.
- `npm.cmd run test:unit` passed all 252 tests across 19 files.

## Added after the design review (US4, US5)

16. **Section menu (FR-001).** `/settings` on desktop opens Profile with the menu Profile · Account · Payment methods ·
    Microphone; each item changes the address; Back returns to the previous section. At 390 × 844 `/settings` shows the
    list; a section opens full-screen with a way back to the list.
17. **Add a card (US4-1, -5).** Payment methods (empty) → Add card → demo provider page → Visa 4242 → back: listed as
    Default with its expiry. Add again → Cancel on the provider page → "No card added". `?demo=fail:cards` → Add card →
    error + Try again.
18. **Default, expired, remove (US4-2…4).** Add Mastercard 4444 → make it Default. Add the expired demo card → marked
    Expired, no "Make default". Remove the default → the confirmation says which card becomes default. Add cards up to 5
    → Add card explains the limit.
19. **Pay with a saved card (US4-6, -7).** Credits → Buy names the default card → click → credits added without leaving
    Dubbed; the history row shows the card. Change → the declining demo card → "declined", nothing credited. Change → Pay
    with another card → the 002 page with "Save this card" → ticked → the card appears in Settings.
20. **Profile (US5).** Type a name, choose a PNG under 5 MB → preview → Save → the menu shows photo and name, also in a
    second tab. Choose a 6 MB file or a GIF → refused with the reason. Remove photo → initials. `?demo=fail:auth` → Save
    → error, typed values kept.

## Implementation verification (2026-11-27)

The production preview on `localhost:4175` served build `index-DvBTGjvI.js` for the browser checks.

| Command | Result |
|---|---|
| `npm.cmd run build` | Passed with the existing Vite chunk-size warning |
| `npm.cmd run lint` | Passed |
| `npm.cmd run lint:css` | Passed |
| `npm.cmd run test:unit` | 318 passed across 25 files |
| `npm.cmd run test:e2e:quick` | 162 passed, 1 skipped, 0 failed (14.8 min) |
| `npm.cmd run test:e2e` | 239 passed, 1 skipped, 0 failed (17.2 min) |

Both Playwright runs used one worker and no retries. The full run passed all 11 cases that failed in the first
integration run. The existing `fixme` for native fullscreen Escape remains skipped in headless Chrome.

| Scenarios | Executed evidence |
|---|---|
| 1, 15–16 | Desktop route and account menu smoke, EN/RU phone navigation and layout, and desktop layout at 1024 px. [Desktop smoke](../../frontend/e2e/smoke.spec.ts) · [Mobile layout](../../frontend/e2e/mobile-layout.spec.ts) |
| 2–6 | Explicit microphone request, tone and meter, silence and timer, permission denial and retry, saved device and removal simulation, and Studio navigation and recording. [Microphone flow](../../frontend/e2e/flow-settings-microphone.spec.ts) |
| 7–9, 12 | Password validation and replacement, retry, first password for a Google-only account, and session revocation. [Password flow](../../frontend/e2e/flow-settings-password.spec.ts) · [Session tests](../../frontend/src/services/mock/settings-password.test.ts) |
| 10–14 | Deletion summary and retry, cross-tab sign-out, settlement ordering and purge, reuse without a second grant for email and Google, and deletion plus reset of the disposable demo account with its balance restored. [Deletion flow](../../frontend/e2e/flow-settings-delete.spec.ts) · [Service tests](../../frontend/src/services/mock/settings-delete.test.ts) · [Supplementary browser results](./design/qa/supplement-results.json) |
| 17–19 | Demo provider, card management and cap, declined card with unchanged balance/history, successful saved-card purchase, and both checkout-save receipts. [Cards flow](../../frontend/e2e/flow-settings-cards.spec.ts) |
| 20 | Name and photo preview, validation and failure recovery, removal, and same-account cross-tab updates. [Profile flow](../../frontend/e2e/flow-settings-profile.spec.ts) |

Microphone evidence uses a synthetic tone and simulated devices and failures. Phone sizes use Chromium viewports.
Physical microphone permission prompts, unplugging hardware, and Safari on iOS remain outside these checks.
[Design QA](./design/qa-report.md)
