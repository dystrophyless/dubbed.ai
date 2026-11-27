# Feature Specification: Settings on mock services

**Feature Branch**: `005-settings-mock`

**Created**: 2026-11-18

**Status**: Draft

**Input**: User description: "мок фронтенд для настроек" — the signed-in Settings page (`/settings`): profile (name,
avatar), account email (shown only), password, saved payment cards, microphone and account deletion, on the mock
services. Scope from `specs/004-auth-mock/spec.md` (Assumptions: "Settings (change email, change password while signed
in, microphone, delete account) is feature 005"), `PRODUCT_BRIEF.md` §2.8 ("Account: settings, microphone, password,
deletion") and the owner's design review on 2026-11-18 ("где биллинг… способ оплаты, карты"; sections Profile and
Payment; a section menu on the left).

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Check and change the microphone (Priority: P1)

A signed-in user whose recording sounds wrong, or who plugged in another microphone, opens Settings from the account
menu (or from the studio's "microphone blocked" notice), sees which microphone Dubbed uses, picks another one, and runs a
quick test that shows a live level while they speak. The studio then records from the chosen microphone.

**Why this priority**: Recording is the product. The brief makes Settings the only place to fix the microphone after
onboarding, and the studio already sends users here when input fails — today that link leads nowhere useful.

**Independent Test**: Sign in to the demo account, open Settings, choose a second demo microphone, run the test and speak
→ the level moves and "We hear you" shows; open the studio and record a take → it is recorded from the chosen device.

**Acceptance Scenarios**:

1. **Given** a signed-in user, **When** they open Settings, **Then** the Microphone panel shows the microphone currently
   used for recording (the one chosen at sign-up or later), without asking for microphone permission until the user
   starts a test or opens the device list.
2. **Given** the Microphone panel, **When** the user starts the test and speaks, **Then** a live level moves and, once
   their voice is heard, a clear "heard" confirmation shows; the test stops on its own after a short time or when the
   user stops it. No recording is made or kept.
3. **Given** several microphones, **When** the user chooses another one, **Then** the choice is saved at once (with a
   short confirmation) and used by the studio from the next take on; a running test switches to it.
4. **Given** the browser blocks the microphone, **When** the user starts the test, **Then** the panel explains how to
   allow it in the browser and offers "Try again"; nothing else on the page moves.
5. **Given** no microphone is connected, or the saved one is gone, **Then** the panel says so, asks to connect one and
   offers "Try again"; when the saved microphone is missing, the default one is used and the panel says which.
6. **Given** the test runs for 10 seconds without hearing a voice, **Then** a hint suggests speaking louder or choosing
   another microphone.
7. **Given** the studio shows "microphone blocked", **When** the user follows its link to Settings, **Then** Settings
   opens with the Microphone panel in view, and the way back to the studio is the browser's Back.

---

### User Story 2 - Change the password while signed in (Priority: P1)

A signed-in user with a password changes it from Settings by entering the new password twice.

**Why this priority**: A basic account safety action; without it the only way to change a password is to "forget" it.

**Independent Test**: On the demo account open Settings → Password → Change, enter a new valid password twice → success;
sign out and sign in with the new password → works; the old one → "Email or password is wrong".

**Acceptance Scenarios**:

1. **Given** an active session for an account with a password, **When** the user enters a matching new password twice
   (at least 8 characters), **Then** the password changes, the dialog closes and a confirmation shows; the user stays
   signed in here.
2. **Given** the password change fails, **Then** the dialog says it could not save the password and keeps the fields
   editable for a retry.
3. **Given** a new password that is too short or two entries that differ, **Then** the field explains the problem
   before anything is sent.
4. **Given** the change succeeded, **Then** every other session of the account (other browsers) is ended and the old
   password stops working; other tabs of this browser stay signed in.
5. **Given** an account created with Google only (no password), **Then** the Password row says the account signs in with
   Google and offers "Set a password", which asks for a new password twice (no current password) and, once set, lets the
   user sign in with email + password as well.

---

### User Story 3 - Delete the account (Priority: P2)

A user who no longer wants Dubbed deletes the account from Settings. They are told plainly what is lost (projects,
recordings, results, credits), confirm, and are signed out everywhere.

**Why this priority**: Required by the brief and expected by users and app stores, but used rarely.

**Independent Test**: Sign up a fresh demo account, create a project, open Settings → Delete account, confirm → the
sign-in page opens; signing in with that email fails as for an unknown account; the email can sign up again.

**Acceptance Scenarios**:

1. **Given** Settings, **When** the user chooses Delete account, **Then** a confirmation names what will be lost: the
   number of projects, all recordings and results, and the remaining credits (N credits, not refundable).
2. **Given** the confirmation, **When** the user presses the red "Delete account" button (no password or typed
   confirmation), **Then** the account, its projects, takes, results, credit history and slots are removed at once and
   for good (no grace period, no restore), every session of the account ends in every tab and browser, and the user
   lands on the sign-in page with a short "Account deleted" note.
3. **Given** a project being prepared (credits reserved), **When** the user deletes the account, **Then** the
   confirmation says that preparation will be stopped; nothing is charged or refunded after deletion.
4. **Given** the deletion fails (service error), **Then** nothing is deleted, the user stays signed in and sees the
   error with "Try again".
5. **Given** a deleted account's email, **When** someone signs up with it again (email + password or Google), **Then** a
   new empty account is created **without** the 120 welcome credits; the welcome offer is not repeated for that email,
   and the sign-up flow does not promise it.

---

### User Story 4 - Saved payment cards (Priority: P2)

A user who buys credits more than once keeps a card in Settings → Payment methods: adds it through the payment
provider's page, sees it as "Visa •••• 4242, expires 08/28", picks which card is the default, and removes cards they no
longer want. On Credits, a purchase can then be paid with a saved card without retyping it.

**Why this priority**: Makes repeat purchases one step and gives users control over the cards Dubbed can charge; the
product still works without it (002 checkout).

**Independent Test**: Demo account → Settings → Payment methods → Add card → on the demo provider page choose a demo card
→ back in Settings the card is listed as default; Credits → Buy 1 000 credits → pay with the saved card → credits added,
history row shows the card; Settings → remove the card (confirm) → the list is empty and Credits goes back to the 002
checkout.

**Acceptance Scenarios**:

1. **Given** no saved cards, **Then** Payment methods says so and offers "Add card"; **When** the user adds one, **Then**
   they go to the payment provider's page (on the mock: a clearly marked demo page in the 002 checkout style that offers
   demo cards and never asks for real card details), and on return the card is listed with brand, last four digits and
   expiry; the first card becomes the default.
2. **Given** several cards, **When** the user makes another card the default, **Then** it is marked "Default" and is the
   one Credits offers first.
3. **Given** a saved card, **When** the user removes it and confirms, **Then** it disappears; if it was the default and
   other cards remain, the most recently added remaining card becomes the default and the confirmation says so.
4. **Given** an expired card, **Then** it is marked "Expired", cannot be the default or be charged, and can be removed.
5. **Given** the user returns from the provider page without adding a card (Back / cancel / failure), **Then** nothing
   is added and the reason is shown (cancelled, or "the card was not added" + "Try again").
6. **Given** a default card, **When** the user buys a pack on Credits, **Then** the Buy action names the card
   ("Buy 1 000 credits · $9 · Visa •••• 4242"), a "Change" control lets them pick another saved card or "Pay with
   another card" (the 002 provider page); paying with a saved card does not leave Dubbed.
7. **Given** a saved-card payment is declined, **Then** nothing is charged or credited, Credits says the card was
   declined and offers another saved card or "Pay with another card"; 002's purchase rules (one completed purchase per
   click, slots after purchase) are unchanged.
8. **Given** the 002 provider page, **Then** it offers "Save this card for next time"; when ticked, a successful payment
   also saves the card.

---

### User Story 5 - Profile name and photo (Priority: P3)

A user sets the name and photo shown in the account menu instead of initials taken from the email.

**Why this priority**: Personal touch; nothing else depends on it.

**Independent Test**: Settings → Profile → type a name, upload a photo → Save → the account menu shows the photo and name;
remove the photo → initials of the name show.

**Acceptance Scenarios**:

1. **Given** Profile, **Then** it shows the current name (empty for email accounts, the Google name for Google
   accounts), the photo or the initials, and Save is enabled only after a change.
2. **Given** a name of 1–40 characters (spaces trimmed), **When** the user saves, **Then** the account menu shows it at
   once in every open tab; an empty name means the menu falls back to the email.
3. **Given** the user picks a JPG, PNG or WebP image up to 5 MB, **Then** a square preview shows it (centred crop) before
   saving; another type or a bigger file is refused with the reason.
4. **Given** a photo, **When** the user removes it and saves, **Then** the initials show again.
5. **Given** saving fails, **Then** nothing changes and the error is shown with "Try again"; the typed name and chosen
   photo are kept.

---

### Edge Cases

- Settings opened while the session was ended in another tab (sign-out, deletion) → the sign-in page, as for every
  signed-in page (004 FR-015).
- Password changed or account deleted in another browser → this browser's session ends on its next action.
- Microphone unplugged during a test → the test stops and the "no microphone" state shows.
- Two quick clicks on Delete or Change → one action, one result.
- Reload while a dialog is open → the page reloads without the dialog; no half-done change (the password changes only
  after the service confirms).
- The page fails to load → an error state with "Try again"; actions are disabled while loading.
- Phone (390 × 844): dialogs fit the screen, the device list is usable, nothing scrolls sideways.
- A card removed in another tab while Credits is open → Buy uses the next default or the provider page; never charges a
  removed card.
- Two quick clicks on "Buy · Visa •••• 4242" → one purchase (002 rule).
- Leaving Profile with unsaved changes → the changes are dropped without a prompt (a small form; nothing paid or recorded).
- The demo account (features 001–003 data) must survive everything except an explicit deletion of it; "reset all
  accounts" in the demo controls brings it back.

## Requirements *(mandatory)*

### Functional Requirements

**Page**

- **FR-001**: `/settings` MUST be a signed-in page in the ordinary shell, reachable from the account menu (desktop and
  phone sheet) and from the studio's "microphone blocked" notice. It MUST have a section menu on the left (owner,
  2026-11-18): **Profile · Account · Payment methods · Microphone**; each section has its own address, so links and Back
  work (the studio's notice opens Microphone). On a phone the menu is a list of sections and each opens on its own
  screen with a way back to the list. The Account section holds Email · Password · Delete account. The Email row only
  shows the email (and "Google" when the account is linked to Google); it has no change action in this feature.
- **FR-002**: The interface language MUST stay in the top bar and is not repeated in Settings.

**Microphone**

- **FR-003**: The Microphone panel MUST show the microphone used for recording, let the user choose another one when
  several exist, and save the choice at once for this account in this browser; the studio MUST record from it.
- **FR-004**: The test MUST show a live level while the user speaks and confirm when a voice is heard; no recording is
  made or stored. It MUST stop by itself (after at most 15 seconds) or on the user's request, and release the microphone.
- **FR-005**: The panel MUST handle: blocked by the browser (how to allow + "Try again"), no microphone (connect one +
  "Try again"), saved microphone missing (default used, said so), no voice heard for 10 seconds (hint), and it MUST
  recommend headphones without requiring them.
- **FR-006**: Opening Settings MUST NOT ask for microphone permission by itself; permission is asked only when the user
  starts the test or opens the device list.

**Password**

- **FR-007**: Changing the password MUST require an active signed-in session and ask for the new password twice
  (at least 8 characters, matching, "show password" available). The current password is not requested.
- **FR-008**: A successful change MUST end every other session of the account in other browsers and make the old
  password stop working; this browser stays signed in.
- **FR-009**: A Google-only account MUST be offered "Set a password" (new password twice, no current password); after it
  the account signs in with Google or with email + password.

**Delete account**

- **FR-010**: Deletion MUST be confirmed in a dialog that names what is lost: projects (count), recordings and results,
  and the remaining credits (count, not refundable). The confirmation is the red button that names the action
  ("Delete account"), next to Cancel; no password or typed confirmation (owner, 2026-11-18).
- **FR-011**: Deletion MUST be immediate and permanent (no grace period, no restore) and MUST remove the account and everything it owns (projects, takes, drafts, results, credit balance,
  reservations, history, slots, saved cards, name and photo, the saved microphone choice), stop any running preparation
  without further charge,
  end every session of the account in all tabs and browsers, and land the user on sign-in with an "Account deleted" note.
- **FR-012**: A failed deletion MUST leave everything as it was and say so with "Try again".

- **FR-013**: The service MUST remember, after deletion, only that an email (case-insensitive, kept as a one-way
  fingerprint, not the address) has already received the welcome credits. A new account created later with that email
  (email + password or Google) MUST NOT receive the 120 welcome credits again (owner, 2026-11-18); everything else about
  sign-up works as in 004.
- **FR-014**: After deletion the email MUST be free: signing in with it behaves as for an unknown email, and signing up
  with it creates a new empty account.

**Payment methods**

- **FR-018**: Dubbed MUST NOT receive or store full card numbers or security codes; a saved card is a provider reference
  with brand, last four digits, expiry and the date added. Cards are added only on the provider's page (on the mock: a
  demo page offering demo cards — valid Visa, valid Mastercard, expired, and one that is declined when charged).
- **FR-019**: Payment methods MUST list the cards (default first, then newest), let the user set the default, and remove
  a card after a confirmation; the first card added becomes the default; removing the default makes the newest remaining
  valid card the default. At most 5 cards; at 5, "Add card" explains the limit.
- **FR-020**: An expired card MUST be marked, MUST NOT be the default or be charged, and can be removed.
- **FR-021**: Credits MUST offer the default saved card on the Buy action and let the user switch to another saved card
  or to the provider page; a saved-card payment completes without leaving Dubbed, at most once per click, with the same
  crediting, history and slot rules as 002. A declined saved-card payment charges and credits nothing and offers the
  alternatives.
- **FR-022**: The 002 provider page MUST offer "Save this card for next time"; a successful payment with it ticked saves
  the card (subject to FR-019's limit — over the limit it pays without saving and says so).
- **FR-023**: Credits history rows for purchases MUST show the card used ("Visa •••• 4242") when one is known.

**Profile**

- **FR-024**: Profile MUST let the user set a display name (1–40 characters after trimming, or empty) and a photo (JPG,
  PNG or WebP up to 5 MB, shown as a centred square crop), remove the photo, and save both with one Save; the account
  menu MUST show the photo or the initials and the name (or the email when the name is empty), updated in every open tab.
- **FR-025**: A Google account's name MUST start as its Google name; changing it in Dubbed does not change Google.

**Mock and quality**

- **FR-015**: All account changes MUST go through the existing typed services interface with the mock implementation;
  swapping in the real backend MUST NOT change the screens. Demo controls MUST be able to make the next call fail.
- **FR-016**: Every state MUST work at 1440 × 900 and 390 × 844, pass WCAG 2.2 AA (axe clean), and have every string in
  English and Russian. Passwords and codes MUST never appear in the address, logs or error messages.
- **FR-017**: Sign-up copy MUST NOT promise welcome credits unconditionally ("new accounts get 120 credits"); the
  message after activation MUST name the credits actually granted and MUST NOT mention credits when none were granted
  (owner, 2026-11-18).

### Key Entities

- **Account** (from 004): email, password set (yes/no), Google linked, active. This feature changes or sets the password
  and deletes the account with everything it owns (projects, takes, results, credits, history, slots).
- **Microphone choice**: the device used for recording, per account and per browser (a device id means nothing on
  another device).
- **Welcome-credits record**: a one-way fingerprint of an email that has already received the welcome credits; outlives
  the account and holds nothing else.
- **Session** (from 004): ended for other browsers by a password change, everywhere by deletion.
- **Saved card**: provider reference, brand, last four digits, expiry month/year, added date, default (one per account),
  expired (derived from the expiry). Belongs to one account.
- **Profile**: display name (optional) and photo (optional image) of an account.
- **Purchase** (from 002): gains the card used, when paid with a saved or newly saved card.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: A user sent from the studio's "microphone blocked" notice can choose another microphone and confirm it
  works in under 30 seconds.
- **SC-002**: A password change takes under 1 minute; after it, 100 % of sign-ins with the old password fail.
- **SC-003**: After deleting an account, 0 of its projects, takes, results or credits are reachable by any session, and
  its other open tabs show the sign-in page.
- **SC-004**: In 100 % of scripted demo cases (double-click Delete, failed deletion, reload during a change, deletion
  with a project in preparation) the account is either fully deleted or fully unchanged.
- **SC-006**: In 100 % of scripted demo cases, an email whose account was deleted gets 0 welcome credits on its next
  sign-up (email + password and Google).
- **SC-007**: A repeat purchase with a saved card takes one click on Credits (plus "Change" when choosing another card),
  and in 100 % of scripted cases (double click, declined card, card removed in another tab, expired card) the account is
  credited at most once and a removed or expired card is never charged.
- **SC-008**: A name or photo change shows in the account menu of every open tab within 1 second of saving.
- **SC-005**: Every Settings state passes the automated accessibility check and the end-to-end tests on desktop and
  phone sizes, in English and Russian.

## Assumptions

- Mock services only. Real email delivery, server-side deletion and session revocation arrive with the backend and are
  recorded in `specs/backend-backlog.md`.
- The section-menu layout is a new variant of the Settings archetype (Gate 3 approved a single column); it goes through
  design-architect and owner approval, then `design-system/templates.md` is updated. Layout and copy are designed in
  `/speckit-design` and approved by the owner. Quoted texts state meaning, not final copy.
- Unspent credits are lost on deletion and are not refunded (one-time packs, mock payments); the dialog says so.
- No data export before deletion, no notification preferences, no theme setting (light only), no sessions list.
- Receipts / invoices and billing details stay out of scope (002); real card storage, off-session charges and 3-D Secure
  come with the backend and the payment provider (`specs/backend-backlog.md`). On the mock a saved-card payment either
  succeeds or is declined; no extra confirmation step.
- The photo is stored with the account on the mock (in the browser) and is never sent anywhere.
- The microphone choice stays per browser (device ids differ between devices), as in 004.
- Signing out stays in the account menu (004 FR-015), not on the Settings page.
- Changing the account email is not part of this feature (owner, 2026-11-18); it is a later feature. The Email row is
  read-only.
- `_carryover/` is non-visual input only.

## Clarifications

### Session 2026-11-18

- Q: How is deletion confirmed, and is it immediate? → A: Immediate and permanent; the confirmation dialog's red
  "Delete account" button is enough — no password, no typed email, no grace period (FR-010, FR-011).
- Q: Does an email whose account was deleted get the 120 welcome credits again on a new sign-up? → A: No; the service
  keeps only a one-way fingerprint of emails that already received them (FR-013).
- Q: Can a Google-only account change its email? → A: Changing the email is removed from this feature for all accounts;
  the Email row is read-only (FR-001, Assumptions).
- Q (design review): Sign-up copy promises 120 credits to everyone, which FR-013 makes untrue for a re-created email.
  → A: Soften the sign-up copy to "new accounts get 120 credits"; the welcome toast after activation shows the credits
  actually granted and is not shown as a credits message when none were granted (FR-017).
- Q (design review): "Super raw page — where is billing? Credits won't have payment methods, cards…" → A: Add a Payment
  methods section with saved cards (add via the provider page, default, remove, pay with a saved card on Credits) and a
  Profile section (name, photo); no sessions list or preferences section (FR-018…FR-025, US4, US5).
- Q (design review): Layout with more sections? → A: A section menu on the left; on a phone a list of sections, then the
  section (FR-001).

### Session 2026-11-26

- Q (design review): Does Settings ask for the current password? → A: No. A signed-in user enters the new password twice
  (FR-007). Other sessions still end on a successful change (FR-008).
