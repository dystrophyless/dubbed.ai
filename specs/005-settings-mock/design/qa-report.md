# Design QA — Settings on mock services (005)

**Verdict**: PASS WITH NOTES for S1–S10 on the verified routes.
**Reference**: [round 3 approved 2026-11-26](../ui-spec.md). The current build was captured with `index-DvBTGjvI.js`.
**Evidence**: [capture metrics](./qa/capture-results.json), [capture procedure](./qa/capture-final.cjs) and
[supplementary results](./qa/supplement-results.json).

## Captured coverage

| Screens | Captured on real routes |
|---|---|
| S1–S3 | Settings index, Profile and edited Profile, Account, password dialog, required-field errors, deletion confirmation |
| S4–S6 | Empty and saved Payment methods, idle and blocked microphone, demo card setup |
| S7–S10 | One-shot deletion notice, Credits and card declined, awaiting checkout, sign-up and onboarding microphone step |

Fifteen states were captured in English and Russian at 1440 × 900, 390 × 844, and 430 × 844. The deletion notice
and two sign-up/onboarding screens were captured at 1440 × 900 and 390 × 844 in both languages. Across the
102 captures, there was no horizontal overflow and each screenshot had one visible h1. Axe reported no WCAG
2.x A/AA violations for the configured tags, excluding the state switcher and `.ui-tlc__label--out`. The file named
`S10-welcome` captures the microphone step before activation.

The visual review compared an approved and implemented state for each S1–S10 at 1440 × 900 and 390 × 844 in
EN/RU. The comparison included Settings index, Profile, password dialog, Payment methods, blocked microphone,
demo card provider, account-deleted notice, declined Credits, checkout receipts, and sign-up/onboarding. Fixture
differences include identity, linked Google status, selected cards, balance and history, device name, and the
microphone's input level at capture time. The reference state switcher is specific to the prototype.

The supplementary run captured both completed checkout receipts and both activation messages in EN/RU at
1440 × 900 and 390 × 844. The receipts matched the reference layouts. The cap receipt confirmed payment and
reported that the card could not be saved. Activation displayed the approved message on `/new`, with a balance of
120 after first registration and 0 after re-registering the deleted email. The prototype illustrates the toast on the
microphone screen. Tab and Shift+Tab stayed within the password dialog, and Escape returned focus to the opener
at both widths in both languages. At 1024 px, Settings used the desktop Profile layout and Credits fit the viewport
in both languages. The 20 additional captures had no horizontal overflow.

- [Real mobile password errors](./qa/S3-password-errors.en.390.png) and [approved state](./screens/round-3/account_account-password-errors.en.mobile.png)
- [Real declined Credits](./qa/S8-declined.ru.390.png) and [approved state](./screens/round-3/credits_card-declined.ru.mobile.png)
- [Checkout receipt at the card limit](./qa/S9-limit.ru.390.png) and [approved state](./screens/checkout_completed-card-limit.ru.mobile.png)
- [First activation](./qa/S10-activated.ru.390.png) and [activation without credits](./qa/S10-activated-no-grant.ru.390.png)

## Notes

- In the approved declined Credits layout, the Buy button falls below the fold at 390 × 844. The real button's
  bottom is y=887 in English and y=907 in Russian. The warning, balance and packs precede it in
  `frontend/src/features/credits/views/CreditsView.tsx`. This is a gap against the general above-the-fold rule.
  The approved capture shows a fallback saved card and a longer purchase label. The runtime capture has only
  the declined card, so it offers provider checkout and uses a shorter label. The two-card fallback was verified
  separately in Playwright.
- These representative captures do not establish full visual coverage of every transitional, loading, or error state.
  Synthetic microphone and phone viewports provide browser evidence. Physical devices and Safari on iOS were not tested.
