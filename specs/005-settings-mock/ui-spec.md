# UI spec: Settings on mock services

**Feature**: `005-settings-mock` · **Spec**: [spec.md](./spec.md) · **Plan**: [plan.md](./plan.md)
**Status**: Approved (2026-11-26)
**Designer**: ui-designer · **Prototype**: `/prototypes/005-settings-mock`

Archetype: **Settings** (refined direction B, rebuilt by design-architect on 2026-11-18, owner-picked; reference
`frontend/src/pages/styleguide/templates/Settings.tsx`, route `/styleguide/templates/settings/<profile|account|payment|microphone>?state=`).
Ordinary shell. Desktop: h1 "Settings" · white section tray on the left (Profile · Account · Payment methods · Microphone, each with a
one-line hint) · the section on the right. Every section = title + one line, a **summary panel** (what you have at a glance, with the
section's one primary action) and **content panels** (rows). Phones: `/settings` is the identity card + one card of sections; each
section is its own screen with a Back link; rows are tappable (iOS-Settings style) and open bottom sheets. The interface language stays in
the top bar and Sign out in the account menu. One source: the template and the prototype render the same views
(`features/settings/views/*`) fed by `SettingsDemo` — they cannot drift.

The sign-in "Account deleted" note changes 004's Auth page; Credits (002) and its payment page get the saved-card additions (S8–S9).
Nothing else is redesigned. Kit changes accepted with the architect's template: Avatar 64/80 + accent tone, TextField `hideLabel`, Dialog `sheet`.

## 1. Screens

| # | Screen | Route | Shell | Archetype | Reference template | Stories |
|---|---|---|---|---|---|---|
| S1 | Settings frame: phone section list, loading, error | `/settings` | ordinary | Settings | `/styleguide/templates/settings` | all |
| S2 | Profile | `/settings/profile` | ordinary | Settings | `…/settings/profile` | US5 |
| S3 | Account: email, password, delete (+ dialogs/sheets) | `/settings/account` | ordinary | Settings | `…/settings/account` | US2, US3 |
| S4 | Payment methods (+ remove / card sheets) | `/settings/payment` (`?setup=<id>` result) | ordinary | Settings | `…/settings/payment` | US4 |
| S5 | Microphone | `/settings/microphone` (studio's blocked notice) | ordinary | Settings | `…/settings/microphone` | US1 |
| S6 | Add card — provider demo page | `/checkout/setup/:setupId` | none (brand + language) | Checkout stand-in (002) | `/prototypes/002-credits-flow-mock/checkout` | US4 |
| S7 | Sign in with "Account deleted" note | `/sign-in` (one-shot) | none | Auth | `/styleguide/templates/auth` | US3 |
| S8 | Credits with a saved card | `/credits` | ordinary | Credits (002) | `/styleguide/templates/credits` | US4 |
| S9 | 002 payment page: "Save this card for next time" | `/checkout/:purchaseId` | none | Checkout stand-in (002) | `/prototypes/002-credits-flow-mock/checkout` | US4 |
| S10 | 004 welcome copy (sign-up subtitle, activation toast) | `/sign-up`, `/sign-up/microphone` | none | Auth | `/prototypes/004-auth-mock/*` | FR-017 |

Views: `features/settings/views/` — `SettingsView` (frame + section switch), `ProfileSection`, `AccountSection` (+ `PasswordDialog`,
`DeleteDialog`), `PaymentSection`, `MicrophoneSection`, shared `parts.tsx` (frame, tray, phone index, `Panel`, `Row`, `MetaLine`, card
drawings, loading shape) and `settings.module.css`. `features/checkout/views/CheckoutView.tsx` gains `saveCard`, `cardSaved` and
`CardSetupView`; `features/credits/views/CreditsView.tsx` gains `payment`, the `card-declined` notice and `card` on purchase rows.
Mocks: `features/settings/mocks.ts`; stateful stand-ins: `SettingsDemo.tsx`, `CardSetupDemo.tsx`.

Prototype URLs (`http://localhost:5174`):
- `/prototypes/005-settings-mock/settings` (phone list; desktop shows Profile) · `?state=loading|error`
- `/prototypes/005-settings-mock/settings/profile?state=default|loading|error|profile-changed|profile-saving|profile-file-error|profile-save-error|profile-empty|profile-google`
- `/prototypes/005-settings-mock/settings/account?state=default|loading|error|account-google|account-password[-errors|-submitting|-service-error|-done]|account-set[-errors|-submitting|-done]|account-delete[-preparing|-loading|-summary-error|-deleting|-service-error]`
- `/prototypes/005-settings-mock/settings/payment?state=default|loading|error|payment-empty|payment-remove|payment-remove-default|payment-sheet|payment-limit|payment-added|payment-cancelled|payment-failed`
- `/prototypes/005-settings-mock/settings/microphone?state=default|loading|error|microphone-idle-default|microphone-devices|microphone-sheet|microphone-asking|microphone-testing|microphone-heard|microphone-silent|microphone-blocked|microphone-none|microphone-saved-missing`
- `/prototypes/005-settings-mock/card-setup?state=default|saving|error`
- `/prototypes/005-settings-mock/sign-in?state=account-deleted`
- `/prototypes/002-credits-flow-mock/credits?state=saved-card|saved-card-change|saved-card-paying|card-declined|success-card|no-saved-cards` (plus the 002 states)
- `/prototypes/002-credits-flow-mock/checkout?state=default|save-card|save-card-limit|completed-card-saved|completed-card-limit` (plus the 002 states)
- `/prototypes/004-auth-mock/microphone?state=welcome|welcome-none` · `/prototypes/004-auth-mock/sign-up`

The pages are interactive. Walk-through: Profile → type a name → "Unsaved changes · Discard · Save changes" → Save → toast; Account →
Change password → enter the new password twice (empty/short/mismatching fields show errors) → toast; Delete → summary → red
"Delete account" → sign-in with the note; Payment → Add card → provider page → Save card → back with the card (or Back to Dubbed →
"no card was added"); Microphone → Test microphone → asking → testing → heard → stops by itself.

## 2. Screen details

### S1 — Frame (section list, loading, error)

**Goal**: reach a section; on a phone choose it from a list.

```
PageHeader "Settings"
[phone, /settings]  nav "Settings sections": identity row (initials/photo · name · "Name, photo and plan details" · ›)
                    + one card of rows (Account · Payment methods · Microphone: IconTile · title · hint · ›)
[desktop]           aside: tray (4 links, IconTile accent on the current one, hint line) · main: h2 title · one line · section
[phone, section]    BackLink "Settings" · h1 title · one line · section
```
On a phone `/settings` shows the list; on a desktop width it shows Profile. Opening a section on a phone scrolls to the top and moves
focus to its h1. Sub-headings are h3 under the desktop h2 and h2 under the phone h1.

**States**: `loading` (section-shaped skeleton: hero + rows, `aria-busy`, actions absent); `error` (Card + EmptyState tone=danger
"Couldn't load your settings" + Try again). Test hooks: `settings-page` (`data-view` index|section), `section-nav`, `section-nav-<id>`,
`section-list`, `section-row-<id>`, `section-<id>`, `settings-error`.

### S2 — Profile

```
Card profile-identity: accent cover · Avatar 80 (photo or initials) · name (or email) · email · [Upload photo | Change photo] [Remove]
   footer meta: credits · "Member since <createdAt>" · "Google linked" (Google accounts) | "JPG, PNG or WebP, up to 5 MB." / the file error
Panel Details: Name row — label + "Shown in the account menu instead of your email." · TextField (max 40, placeholder = email)
   footer: "No changes"  →  "Unsaved changes · Discard · Save changes" (the only primary)
```
"Member since" is the account's `createdAt` (auth account record) formatted in the UI language. The name is the Google name for Google
accounts (hint "Taken from Google. Changing it here doesn't change your Google account.", state `profile-google`). A chosen photo is previewed
square before saving; wrong type or > 5 MB is refused with the reason (`photo-error`, role alert).

| State | What the user sees |
|---|---|
| default | name, initials avatar, "No changes" |
| profile-changed | new name + photo preview, "Unsaved changes · Discard · Save changes" |
| profile-saving | fields and photo actions disabled, Save loading "Saving…" |
| profile-file-error | red refusal line in the identity footer, nothing changed |
| profile-save-error | danger Alert "Couldn't save your profile — Nothing was changed. Try again." above the identity, typed values kept |
| profile-empty | no name: the email is the title, placeholder = email |
| profile-google | Google name with the Google hint |

On touch screens, the name field uses the body text size at rest and the 16 px input size while focused.
Interactions: Enter submits the form; Save only when changed; Discard restores the saved values; saving shows toast "Profile saved".
Test hooks: `settings-profile`, `profile-identity`, `photo-upload`, `photo-remove`, `photo-input`, `photo-error`, `profile-save`, `profile-discard`, `profile-save-error`.

### S3 — Account

```
Card account-summary: IconTile email accent · "Account email" · <email> · "Verified"        (read-only; no Change)
Panel "Sign-in methods": Row "Email and password" — "A password is set" | "You sign in with Google"; button Change password | Set a password
                         Row "Google" — Tag "Linked" (when linked)
Panel "Danger zone": Row IconTile danger "Delete account" — "Your projects, takes and credits are deleted for good." · Button destructive "Delete"
```
Phones: the password and delete rows become single tappable rows (value "Set" / "Not set", chevron) opening sheets. Dialogs are sheets on phones.

**Password dialog / sheet** — accent lock tile and 18 px title. Both modes show **New password** (hint "At least 8 characters.") and
**Repeat new password** (FR-007). Change mode ends with a muted note
"You stay signed in here. Other browsers will be signed out." Ghost Cancel and primary "Change password" or "Set password" share a row,
including on phones. Google-only: title "Set a password" + "Then you can sign in with your email and password as well as with Google."

| State | What the user sees |
|---|---|
| account-password | empty change dialog |
| account-password-errors | per-field errors (required / short / mismatch), nothing sent |
| account-password-submitting | fields disabled, button loading "Saving…" |
| account-password-service-error | danger Alert "Couldn't save your password — Nothing was changed. Try again.", values kept |
| account-password-done | dialog closed, toast "Password changed" |
| account-google | page for a Google-only account: row says "You sign in with Google", button "Set a password" |
| account-set / -errors / -submitting / -done | the Set-a-password dialog (new password twice), same states; toast "Password set" |

**Delete dialog / sheet** (role alertdialog): "Delete your account?" · "Your account is removed for good. There is no way back." · "You will lose": projects
(count), credits (balance + reserved, "not refundable"), running preparation ("preparation will stop"). Footer: Cancel · red "Delete account"
(the only confirmation; no password).

| State | What the user sees |
|---|---|
| account-delete | summary ready |
| account-delete-preparing | + "1 project is being prepared — preparation will stop" |
| account-delete-loading | summary skeleton, confirm disabled |
| account-delete-summary-error | danger Alert "Couldn't check what will be deleted" + Try again, confirm disabled, Cancel works |
| account-delete-deleting | buttons disabled, confirm loading "Deleting…" (a second click is ignored) |
| account-delete-service-error | danger Alert "Couldn't delete your account — Nothing was deleted. Try again." |

Success: the sign-in page with the "Account deleted" note (S7). Test hooks: `settings-account`, `account-summary`, `account-email`, `row-password`,
`password-row` (phone), `password-open`, `row-google`, `account-google`, `row-delete`, `delete-row` (phone), `delete-open`, `password-dialog`,
`password-submit`, `password-service-error`, `delete-dialog`, `delete-summary`, `delete-summary-loading`,
`delete-summary-error`, `delete-confirm`, `delete-service-error`.

### S4 — Payment methods

```
[notice] cancelled (info) | failed (danger + Try again)
Card payment-summary: the default card drawn as a card (accent gradient, chip, VISA wordmark / two discs, •••• 4242, "Expires 08/28") ·
   "Default card" · "Visa •••• 4242" · ⋯ menu (Remove) · "Credits offers this card first when you buy a pack." · "Number kept by the payment provider" ·
   [Add card — the one primary] · capacity bar "3 of 5 cards saved"
Panel "Other cards": rows (glyph · "Mastercard •••• 4444" · "Expires 11/27" · Expired tag · ⋯ Make default / Remove)
```
Brand marks are drawn (wordmark + discs), no official logos. Add card → "Opening the secure page…" → the provider page (S6) → back with a toast
"Visa •••• 4242 added". The first card becomes the default; removing the default makes the newest remaining valid card the default (the dialog says
so); expired cards cannot be the default. Phones: a card row opens a sheet (expiry · Make default · Remove card); the remove confirmation is a sheet.

| State | What the user sees |
|---|---|
| default | default card + 2 others (one expired) |
| payment-empty | empty card placeholder, "No saved cards — Save a card to buy credits in one click…", Add card |
| payment-remove | remove confirmation for a non-default card |
| payment-remove-default | confirmation for the default: "Mastercard •••• 4444 becomes your default card." |
| payment-sheet | phone sheet of a card (on desktop the page) |
| payment-limit | 5 of 5: Add card disabled, "5 of 5 saved — remove a card to add another" |
| payment-added | one card, default, toast "Visa •••• 4242 added" |
| payment-cancelled | info Alert "You left the payment page — no card was added." |
| payment-failed | danger Alert "The card wasn't added — The payment provider couldn't save it. Nothing was charged." + Try again |

Test hooks: `settings-payment`, `payment-summary`, `card-default`, `card-visual`, `card-add`, `card-count`, `card-limit`, `settings-cards`,
`card-<last4>`, `card-row-<last4>`, `card-menu-<last4>`, `card-sheet`, `card-sheet-default`, `card-remove-dialog`, `card-remove-confirm`, `card-cancelled`, `card-failed`.

### S5 — Microphone

```
[info Alert when the saved device is missing: "“USB Audio (Blue Yeti)” isn't connected, so Dubbed uses the default microphone."]
Card mic-summary: stage with a live halo (decorative) · "Recording with" · <device> · thin LevelMeter (role meter) · [Test microphone → Stop test] + one status
Panel "Input": device Select + hint (desktop) / tappable row opening a radio sheet (phone) · Headphones row "Recommended"
```
Opening the page never asks for permission: the saved name (or "Default microphone") shows and the Input panel says "Press “Test microphone” to choose
another one and check the sound." The device list (Select / sheet) appears after the first test. Choosing a device saves at once → toast "Microphone saved".
The test stops after at most 15 s. Blocked / none turn the summary into the how-to with "Try again".

| State | What the user sees |
|---|---|
| default | saved device, empty level, "Not tested yet" |
| microphone-idle-default | "Default microphone" (no saved device) |
| microphone-devices / microphone-sheet | the Select / the phone sheet with 3 devices |
| microphone-asking | Test button loading, "Waiting for permission — choose Allow in your browser's prompt." |
| microphone-testing | live level, "Say something…", Stop test |
| microphone-heard | level, success Tag "We hear you" |
| microphone-silent | flat level, info Alert "We can't hear you yet — Speak a little louder or choose another microphone." (after 10 s) |
| microphone-blocked | danger status, Alert with 3 numbered steps + Try again; device select disabled |
| microphone-none | warning status "No microphone found" + "Connect a microphone or a headset, then try again." + Try again |
| microphone-saved-missing | info Alert above the summary, Select on the default |

Test hooks: `settings-microphone` (`data-phase`), `mic-summary`, `mic-device`, `mic-test`, `mic-stop`, `mic-heard`, `mic-silent`, `mic-how-to`,
`mic-blocked`, `mic-none`, `mic-missing`, `mic-retry`, `mic-device-row` (phone), `mic-device-sheet`.

### S6 — Add card (provider demo page)

The 002 checkout stand-in: no shell, brand + language, one 400 px panel: IconTile · "Save a card" · "For payments in your Dubbed account" · warning Alert
"Demo page — no real card / Choose a demo card. No card details are needed." · RadioGroup of demo cards (Visa •••• 4242 valid, Mastercard •••• 4444 valid,
Visa •••• 0069 was valid until 03/24, Visa •••• 0002 declined when charged) · primary "Save card" · footer ghost "Back to Dubbed".
States: `default`, `saving` (radios disabled, Save loading), `error` (danger Alert "The card wasn't added…" + Save card retries). Save → Payment with the card
(`payment-added`); Back → `payment-cancelled`. Test hooks: `card-setup-page`, `card-setup-save`, `card-setup-back`, `card-setup-error`.

### S7 — Sign in, "Account deleted" note

004's sign-in page with a one-shot success Alert above "Continue with Google": "Account deleted — Your account and everything in it were removed."
(`features.auth.deletedNotice.*`). Not kept on reload. Test hook: `auth-notice` `data-kind="account-deleted"`.

### S8 — Credits with a saved card (002 addition; the rest of Credits is unchanged)

- **Buy** names the default card: "Buy 1 000 credits · $9 · Visa •••• 4242" (`features.credits.buyPackCard`; at ≤ 520 px the label drops the pack: "Buy · $9 · Visa •••• 4242", `buyCardShort`, because the pack is selected right above), paying without leaving Dubbed (the button loads,
  no checkout alert). Next to it a ghost **Change** opens a menu: the saved cards (✓ on the selected, expired ones disabled "· expired") · separator ·
  "Pay with another card" (→ the 002 provider page; Buy then reads as before).
- At ≤ 520 px with saved cards, Change is aligned above the right edge of the full-width Buy button. The Buy label can wrap within the
  card footer's side padding.
- **Declined**: warning Alert "Visa •••• 0002 was declined — Nothing was charged. Choose another saved card, or pay with another card."
  The next saved card is selected. On phones, the **Change** menu below the packs offers the card choices. Desktop also offers the secondary
  "Pay with another card" in the warning.
- **History** purchase rows show the card instead of "Demo payment": "$9 · Visa •••• 4242 · 18:20".
- No saved cards: the 002 page exactly as approved (Buy without a card, no Change).

| State (`/credits?state=`) | What the user sees |
|---|---|
| saved-card | Buy with Visa •••• 4242 + Change; history purchase row with the card |
| saved-card-change | the Change menu open |
| saved-card-paying | Buy loading, no checkout alert |
| card-declined | the declined notice, Mastercard •••• 4444 selected |
| success-card | success notice, new purchase row "Visa •••• 4242" |
| no-saved-cards | as 002 |

Test hooks: `credits-buy`, `credits-change-card`, `credits-pay-other`, `credits-notice` (`data-kind="card-declined"`), `history-row`.

### S9 — 002 payment page: save this card

Above Pay a quiet checkbox row "Save this card for next time" — "Pay in one click on Credits. The card number stays with the payment provider."
Ticked while the account already has 5 cards: the description becomes "You already have 5 saved cards, so this one won't be saved." The completed page shows a
success Alert "Card saved for next time" or an info Alert "Paid. The card wasn't saved — you already have 5 saved cards."
States (`/checkout?state=`): `default` (unticked), `save-card`, `save-card-limit`, `completed-card-saved`, `completed-card-limit`. Test hooks: `checkout-save-card`, `checkout-card-saved`.

### S10 — 004 welcome copy (owner decision A, 2026-11-18; FR-017)

| Key | EN before → after | RU before → after |
|---|---|---|
| `features.auth.signUp.subtitle` (and `tpl.auth.signUpSubtitle`) | 120 credits to start — about two minutes of dubbing. → New accounts get 120 credits — about two minutes of dubbing. | 120 кредитов на старт — около двух минут озвучки. → Новым аккаунтам — 120 кредитов, около двух минут озвучки. |
| `tpl.faq.q1a` | …120 credits are free when you sign up… → …New accounts get 120 credits free… | …При регистрации 120 кредитов бесплатно… → …Новым аккаунтам — 120 кредитов бесплатно… |
| `features.auth.mic.welcome` (toast, only when credits were granted) | Welcome! 120 credits added (unchanged) | Добро пожаловать! Начислено 120 кредитов (unchanged) |
| `features.auth.mic.welcomeNoCredits` (new; toast when none were granted) | Welcome to Dubbed! | Добро пожаловать в Dubbed! |

The activation result must say whether welcome credits were granted (for example `welcomeCredits: number`): the toast shows `welcome` when it is above 0 and
`welcomeNoCredits` otherwise. Prototype: `/prototypes/004-auth-mock/microphone?state=welcome|welcome-none` (the toast shows on load).

## Responsive (390 / 430 / 1024 / 1440)

- ≥ 1024: tray + section (tray is a sticky white card); summary panels are two-column (card drawing / stage / identity beside the text).
- < 1024: the tray disappears; `/settings` is the section list; a section is a full-width screen with Back; summary panels stack; every `Row` with `tap`
  becomes one button (visual, title, value, chevron) and its trailing control hides; dialogs are bottom sheets (`Dialog sheet`).
- Key actions (Save changes, Add card, Test microphone, Change password, Delete) are visible without scrolling at 390 × 844 and 1440 × 900 on the default
  state of each section; nothing scrolls sideways (checked at 390, 430 and 1440).

## 3. Components

- Existing (kit / layout / media): Card, List rows via `Row`, IconTile, Tag, Button, Dialog (`sheet`), TextField (`hideLabel`), PasswordField, Select, RadioGroup,
  Checkbox, Menu, Alert, EmptyState, SkeletonText, Avatar (64/80, accent), BackLink, LevelMeter, Toaster.
- New (accepted with the architect's template, `design-system/templates.md` / `components.md`): section tray + phone index, summary panel, tappable `Row`,
  drawn card visual — all in `features/settings/views/parts.tsx`, one source for the template and the feature.

## 4. Data contract for views

```ts
type SettingsViewProps = {
  state: "loading" | "error" | "ready";
  base: string;                                  // "/settings"
  section: "profile" | "account" | "payment" | "microphone" | null;   // null = phone list
  hints: Record<SectionId, string>;              // tray / list second lines
  identity: { name: string; photo?: string };
  onRetry(): void;
  profile: { email; name; photo: string | null; createdAt: number /* account.createdAt */; credits: number; google: boolean; nameFromGoogle?: boolean;
             dirty; saving; fileError: string | null; saveError?: boolean;
             onName(v); onChoose(); onRemovePhoto(); onDiscard(); onSave(); fileInput: ReactNode };
  account: { email: string; google: boolean; hasPassword: boolean; onOpenPassword(); onOpenDelete();
             password: { open; mode: "change" | "set"; state: "idle" | "submitting" | "service-error"; initial?;
                         fieldErrors?: { next?: "required" | "short"; repeat?: "required" | "mismatch" };
                         onSubmit(v: { next; repeat }); onClose() };
             del: { open; state: "summary-loading" | "summary-error" | "ready" | "deleting" | "service-error";
                    summary?: { projects; credits; preparing }; onRetrySummary(); onConfirm(); onClose() } };
  payment: { cards: { id; brand: "Visa" | "Mastercard"; last4; exp: string; expired?: boolean; added: number }[]; defaultId: string | null; max?: number;
             adding: boolean; notice: "cancelled" | "failed" | null; sheet; removing;
             onAdd(); onMakeDefault(c); onSheet(c | null); onAskRemove(c); onCancelRemove(); onConfirmRemove(c) };
  microphone: { phase: "idle" | "asking" | "testing" | "heard" | "silent" | "blocked" | "none"; level: number;
                devices: { value; label }[] | null; deviceId: string; savedLabel: string | null; missingLabel?: string;
                picking: boolean; onPicking(open); onDevice(id); onTest(); onStop(); onRetry() };
};
type CardSetupViewProps = { state: "default" | "saving" | "error"; options: DemoCard[]; value; onChange; onSave; onBack; onRetry; brandHref };
type CreditsViewProps = { /* 002 */ payment?: { cards: { id; brand; last4; expired? }[]; cardId: string | null; onCard(id | null): void };
                          notice: … | { kind: "card-declined"; card: string } };      // history purchase rows: card?: string
type CheckoutViewProps = { /* 002 */ saveCard?: { checked; limit; onChange(v) }; cardSaved?: "saved" | "limit" };
type SignInViewProps = { /* 004 */ notice?: "google-cancelled" | "google-failed" | "account-deleted" };
```
Pages fill these from `AuthPort` (`changePassword`, `setPassword`, `accountSummary`, `deleteAccount`, `saveProfile`, `photo`), `PaymentMethodsPort` and
`CreditsPort.startPurchase(…, { cardId })` per `contracts/settings.md`.

## 5. Open questions

- Credits shows "Change" as a ghost button beside Buy; on a phone the footer wraps (note, then Change + Buy). If the owner prefers the card inside the pack list, say so.
- The "Save this card" limit note uses the literal maximum (5) from `MAX_CARDS`; the real page passes the constant.
- Old round-1 keys under `features.settings.{account,mic,title…}` that the architect's copy replaced are left in the locale files (still used: password, delete, mic steps); a
  tidy-up of the unused ones can happen in implementation.
- 004's landing/pricing template tag `tpl.landing.offer` ("120 credits free") and the notification example are unchanged (see S10).

## 6. Revision log

| Round | Date | Feedback (owner) | Changes made |
|---|---|---|---|
| 1 | 2026-11-18 | — (first review) | Single-column Settings page (Account + Microphone), dialogs, sign-in note |
| 1a | 2026-11-18 | Option A for the 004 welcome copy | S10: sign-up promise softened, welcome toast depends on credits granted; prototype states `welcome`, `welcome-none` |
| 2 | 2026-11-18 | "Single-column page rejected" — section menu, Payment methods and Profile added (US4, US5); design-architect rebuilt the archetype (direction B, refined) | Views rebuilt on the template's pieces (one source: template and feature share `parts.tsx` and the views); one prototype route per section + phone list; all round-1 states kept (password incl. locked and Set a password, delete, every microphone state, sign-in note, welcome copy); "Repeat new password" restored (FR-007); "Member since" from `createdAt`; add-card provider page with added / cancelled / failed notices, limit, remove confirmation, phone sheet; Credits saved-card states (Buy names the card, Change, declined, history cards); 002 payment page "Save this card for next time" |
| 3 | 2026-11-26 | Name field text too large on phones, password dialog needs redesign and can omit the current password, right gutter missing on declined Credits, warning button looks wrong on phones | Compact name field at rest, redesigned two-field password dialog and sheet, wrapping purchase label within equal side padding, card choices in the Change menu on phones |

## 7. Approval

- The product owner approved round 3 in chat on 2026-11-26.
- Round 3 reference screenshots are in [`design/screens/round-3/`](design/screens/round-3/) for the revised Profile, password, and declined Credits views. The root `design/screens/` contains the earlier captures for the other screens and states. The approved prototype represents the current states listed in §1.

## Appendix — exact copy (EN / RU)

Keys under `features.` unless they start with `tpl.` (the section copy approved with the template). Counts and plurals follow `content.md`.

### Settings, shared with the template (`tpl.settings.*`)

| Key | EN | RU |
|---|---|---|
| `tpl.settings.page.indexProfile` | Name, photo and plan details | Имя, фото и данные аккаунта |
| `tpl.settings.page.noCards` | No saved cards | Нет сохранённых карт |
| `tpl.settings.page.memberSince` | Member since {{date}} | В Dubbed с {{date}} |
| `tpl.settings.page.googleLinked` | Google linked | Google подключён |
| `tpl.settings.page.details` | Details | Данные |
| `tpl.settings.page.nameText` | Shown in the account menu instead of your email. | Видно в меню аккаунта вместо почты. |
| `tpl.settings.page.unsaved` | Unsaved changes | Есть несохранённые изменения |
| `tpl.settings.page.noChanges` | No changes | Изменений нет |
| `tpl.settings.page.discard` | Discard | Отменить |
| `tpl.settings.page.saveChanges` | Save changes | Сохранить изменения |
| `tpl.settings.page.accountEmail` | Account email | Почта аккаунта |
| `tpl.settings.page.verified` | Verified | Подтверждена |
| `tpl.settings.page.twoWays` | Signs in with a password or with Google | Вход по паролю или через Google |
| `tpl.settings.page.googleOnly` | Signs in with Google only | Вход только через Google |
| `tpl.settings.page.signIn` | Sign-in methods | Способы входа |
| `tpl.settings.page.emailPassword` | Email and password | Почта и пароль |
| `tpl.settings.page.passwordSet` | A password is set | Пароль задан |
| `tpl.settings.page.googleText` | Sign in with the Google account of this email. | Вход через аккаунт Google с этой почтой. |
| `tpl.settings.page.linked` | Linked | Подключён |
| `tpl.settings.page.danger` | Danger zone | Опасная зона |
| `tpl.settings.page.defaultCard` | Default card | Основная карта |
| `tpl.settings.page.validThru` | Expires | Действует до |
| `tpl.settings.page.defaultText` | Credits offers this card first when you buy a pack. | На странице «Кредиты» эта карта предлагается первой. |
| `tpl.settings.page.secure` | Number kept by the payment provider | Номер хранит платёжный сервис |
| `tpl.settings.page.capacity` | {{count}} of {{max}} cards saved | Сохранено {{count}} из {{max}} карт |
| `tpl.settings.page.capacityFull` | {{max}} of {{max}} saved — remove a card to add another | Сохранено {{max}} из {{max}} — удалите карту, чтобы добавить другую |
| `tpl.settings.page.otherCards` | Other cards | Другие карты |
| `tpl.settings.page.micIdle` | Not tested yet | Ещё не проверяли |
| `tpl.settings.page.recordingWith` | Recording with | Запись идёт с |
| `tpl.settings.page.input` | Input | Устройство |
| `tpl.settings.page.micText` | Saved for this browser; the studio records from it. | Сохранён для этого браузера, с него записывает студия. |
| `tpl.settings.page.headphones` | Headphones | Наушники |
| `tpl.settings.page.headphonesText` | The original voice won’t get into your take. | Оригинальный голос не попадёт в ваш дубль. |
| `tpl.settings.page.recommended` | Recommended | Рекомендуем |
| `tpl.settings.page.valueSet` | Set | Задан |
| `tpl.settings.page.valueNotSet` | Not set | Не задан |
| `tpl.settings.page.micChoose` | Record from | Записывать с |
| `tpl.settings.sections` | Settings sections | Разделы настроек |
| `tpl.settings.accountRow` | Email, password, deleting the account | Почта, пароль, удаление аккаунта |
| `tpl.settings.accountSectionText` | The email and password you sign in with. | Почта и пароль, с которыми вы входите. |
| `tpl.settings.micRow` | Device and sound check | Устройство и проверка звука |
| `tpl.settings.micSectionText` | Dubbed records your voice from this microphone in this browser. | Dubbed записывает ваш голос с этого микрофона в этом браузере. |
| `tpl.settings.micStop` | Stop test | Остановить проверку |
| `tpl.settings.micSaved` | Microphone saved | Микрофон сохранён |
| `tpl.settings.micHeadphones` | Headphones recommended | Лучше в наушниках |
| `tpl.settings.profile.title` | Profile | Профиль |
| `tpl.settings.profile.row` | Name and photo | Имя и фото |
| `tpl.settings.profile.text` | Your name and photo appear in the account menu. | Имя и фото видны в меню аккаунта. |
| `tpl.settings.profile.upload` | Upload photo | Загрузить фото |
| `tpl.settings.profile.replace` | Change photo | Заменить фото |
| `tpl.settings.profile.remove` | Remove | Удалить |
| `tpl.settings.profile.photoHint` | JPG, PNG or WebP, up to 5 MB. | JPG, PNG или WebP, до 5 МБ. |
| `tpl.settings.profile.photoTooBig` | This image is {{size}} MB. Choose one up to 5 MB. | Это изображение весит {{size}} МБ. Выберите файл до 5 МБ. |
| `tpl.settings.profile.photoType` | Choose a JPG, PNG or WebP image. | Выберите изображение JPG, PNG или WebP. |
| `tpl.settings.profile.name` | Name | Имя |
| `tpl.settings.profile.nameHint` | Leave it empty to show your email instead. | Если оставить пустым, вместо имени будет почта. |
| `tpl.settings.profile.nameHintGoogle` | Taken from Google. Changing it here doesn’t change your Google account. | Взято из Google. Если изменить его здесь, в Google оно не изменится. |
| `tpl.settings.profile.save` | Save | Сохранить |
| `tpl.settings.profile.saving` | Saving… | Сохраняем… |
| `tpl.settings.profile.saved` | Profile saved | Профиль сохранён |
| `tpl.settings.profile.saveErrorTitle` | Couldn’t save your profile | Не удалось сохранить профиль |
| `tpl.settings.profile.saveErrorText` | Nothing was changed. Try again. | Ничего не изменилось. Повторите. |
| `tpl.settings.pay.title` | Payment methods | Способы оплаты |
| `tpl.settings.pay.row` | Saved cards | Сохранённые карты |
| `tpl.settings.pay.text` | Cards you can pay with on Credits. Dubbed never sees the full card number. | Карты для оплаты на странице «Кредиты». Полный номер карты Dubbed не видит. |
| `tpl.settings.pay.listLabel` | Saved cards | Сохранённые карты |
| `tpl.settings.pay.card` | {{brand}} •••• {{last4}} | {{brand}} •••• {{last4}} |
| `tpl.settings.pay.expires` | Expires {{date}} | Действует до {{date}} |
| `tpl.settings.pay.expiredOn` | Was valid until {{date}} | Действовала до {{date}} |
| `tpl.settings.pay.default` | Default | Основная |
| `tpl.settings.pay.expired` | Expired | Срок истёк |
| `tpl.settings.pay.actions` | Actions for {{card}} | Действия с картой {{card}} |
| `tpl.settings.pay.makeDefault` | Make default | Сделать основной |
| `tpl.settings.pay.remove` | Remove | Удалить |
| `tpl.settings.pay.add` | Add card | Добавить карту |
| `tpl.settings.pay.addText` | On the payment provider’s secure page | На защищённой странице платёжного сервиса |
| `tpl.settings.pay.adding` | Opening the secure page… | Открываем защищённую страницу… |
| `tpl.settings.pay.limitTitle` | {{count}} of {{count}} cards saved | Сохранено {{count}} карт из {{count}} |
| `tpl.settings.pay.limitText` | Remove a card to add another. | Удалите карту, чтобы добавить другую. |
| `tpl.settings.pay.emptyTitle` | No saved cards | Нет сохранённых карт |
| `tpl.settings.pay.emptyText` | Save a card to buy credits in one click. You add it on the payment provider’s secure page. | Сохраните карту, чтобы покупать кредиты в один клик. Карта добавляется на защищённой странице платёжного сервиса. |
| `tpl.settings.pay.removeTitle` | Remove {{card}}? | Удалить {{card}}? |
| `tpl.settings.pay.removeText` | You can add it again at any time. | Её можно добавить снова в любой момент. |
| `tpl.settings.pay.removeDefault` | {{card}} becomes your default card. | Основной станет {{card}}. |
| `tpl.settings.pay.removeConfirm` | Remove card | Удалить карту |
| `tpl.settings.pay.removed` | Card removed | Карта удалена |
| `tpl.settings.pay.added` | {{card}} added | Карта {{card}} добавлена |
| `tpl.settings.pay.defaultSet` | {{card}} is now your default card | {{card}} теперь основная карта |
| `tpl.settings.pay.cancelled` | You left the payment page — no card was added. | Вы ушли со страницы оплаты — карта не добавлена. |
| `tpl.settings.pay.failedTitle` | The card wasn’t added | Карта не добавлена |
| `tpl.settings.pay.failedText` | The payment provider couldn’t save it. Nothing was charged. | Платёжный сервис не смог её сохранить. Ничего не списано. |
| `tpl.settings.pay.provTitle` | Save a card | Сохраните карту |
| `tpl.settings.pay.provSubtitle` | For payments in your Dubbed account | Для оплаты в вашем аккаунте Dubbed |
| `tpl.settings.pay.provDemoTitle` | Demo page — no real card | Демо-страница — настоящая карта не нужна |
| `tpl.settings.pay.provDemoText` | Choose a demo card. No card details are needed. | Выберите демо-карту. Данные карты не нужны. |
| `tpl.settings.pay.provLegend` | Demo card | Демо-карта |
| `tpl.settings.pay.provDeclines` | Declined when charged | Отклоняется при оплате |
| `tpl.settings.pay.provSave` | Save card | Сохранить карту |
| `tpl.settings.pay.provBack` | Back to Dubbed | Назад в Dubbed |
| `tpl.settings.title` | Settings | Настройки |
| `tpl.settings.errorTitle` | Couldn’t load your settings | Не удалось загрузить настройки |
| `tpl.settings.account` | Account | Аккаунт |
| `tpl.settings.accountText` | The email you sign in with. | Почта, с которой вы входите. |
| `tpl.settings.emailHint` | Contact support to change it. | Чтобы изменить её, напишите в поддержку. |
| `tpl.settings.microphone` | Microphone | Микрофон |
| `tpl.settings.microphoneText` | The microphone the studio records with. | Микрофон, через который записывает студия. |
| `tpl.settings.micIdle` | Press Test and say a few words. | Нажмите «Проверить» и скажите пару слов. |
| `tpl.settings.micTest` | Test microphone | Проверить микрофон |
| `tpl.settings.password` | Password | Пароль |
| `tpl.settings.passwordText` | Change the password you sign in with. | Смена пароля для входа. |
| `tpl.settings.passwordSet` | Set | Задан |
| `tpl.settings.change` | Change | Сменить |
| `tpl.settings.deleteShort` | Delete | Удалить |
| `tpl.settings.newPassword` | New password | Новый пароль |
| `tpl.settings.passwordShort` | Use at least 8 characters. | Не меньше 8 символов. |
| `tpl.settings.changePassword` | Change password | Сменить пароль |
| `tpl.settings.passwordSaved` | Password changed | Пароль изменён |
| `tpl.settings.delete` | Delete account | Удаление аккаунта |
| `tpl.settings.deleteText` | Remove your account and everything in it. | Удалить аккаунт и всё, что в нём есть. |
| `tpl.settings.deleteWarning` | Your projects, takes and credits are deleted for good. | Проекты, дубли и кредиты будут удалены навсегда. |
| `tpl.settings.deleteButton` | Delete account | Удалить аккаунт |
| `tpl.settings.deleteConfirmTitle` | Delete your account? | Удалить аккаунт? |
| `tpl.settings.deleteConfirmText` | All projects, takes and remaining credits are removed. This can’t be undone. | Все проекты, дубли и оставшиеся кредиты будут удалены. Это нельзя отменить. |
| `tpl.settings.deleted` | Account deleted (demo) | Аккаунт удалён (демо) |

### Settings, feature copy (`features.settings.*`; password, delete, microphone how-to)

| Key | EN | RU |
|---|---|---|
| `settings.title` | Settings | Настройки |
| `settings.errorTitle` | Couldn’t load your settings | Не удалось загрузить настройки |
| `settings.errorText` | Check your connection and try again. | Проверьте соединение и повторите. |
| `settings.cancel` | Cancel | Отмена |
| `settings.account.title` | Account | Аккаунт |
| `settings.account.email` | Email | Почта |
| `settings.account.google` | Google | Google |
| `settings.account.password` | Password | Пароль |
| `settings.account.passwordSet` | Set | Задан |
| `settings.account.passwordGoogle` | You sign in with Google | Вы входите через Google |
| `settings.account.change` | Change | Изменить |
| `settings.account.setPassword` | Set a password | Задать пароль |
| `settings.account.delete` | Delete account | Удалить аккаунт |
| `settings.account.deleteText` | Your projects, takes and credits are deleted for good. | Проекты, дубли и кредиты будут удалены навсегда. |
| `settings.account.deleteShort` | Delete | Удалить |
| `settings.mic.title` | Microphone | Микрофон |
| `settings.mic.test` | Test microphone | Проверить микрофон |
| `settings.mic.stop` | Stop test | Остановить проверку |
| `settings.mic.device` | Microphone | Микрофон |
| `settings.mic.defaultName` | Default microphone | Микрофон по умолчанию |
| `settings.mic.level` | Microphone level | Уровень микрофона |
| `settings.mic.idle` | Press “Test microphone” to choose another one and check the sound. | Нажмите «Проверить микрофон», чтобы выбрать другой и проверить звук. |
| `settings.mic.asking` | Waiting for permission — choose Allow in your browser’s prompt. | Ждём разрешения — выберите «Разрешить» в запросе браузера. |
| `settings.mic.say` | Say something… | Скажите что-нибудь… |
| `settings.mic.heard` | We hear you | Мы вас слышим |
| `settings.mic.silentTitle` | We can’t hear you yet | Пока вас не слышно |
| `settings.mic.silentText` | Speak a little louder or choose another microphone. | Говорите чуть громче или выберите другой микрофон. |
| `settings.mic.silentTextOne` | Speak a little louder and check that the microphone isn’t muted. | Говорите чуть громче и проверьте, что микрофон не выключен. |
| `settings.mic.blockedTitle` | Your microphone is blocked | Микрофон заблокирован |
| `settings.mic.blockedText` | Dubbed needs your microphone to record your voice. | Dubbed нужен микрофон, чтобы записать ваш голос. |
| `settings.mic.step1` | Click the lock icon next to the address bar. | Нажмите на значок замка рядом с адресной строкой. |
| `settings.mic.step2` | Set Microphone to Allow. | Для «Микрофон» выберите «Разрешить». |
| `settings.mic.step3` | Come back and press Try again. | Вернитесь и нажмите «Повторить». |
| `settings.mic.noneTitle` | No microphone found | Микрофон не найден |
| `settings.mic.noneText` | Connect a microphone or a headset, then try again. | Подключите микрофон или гарнитуру и повторите. |
| `settings.mic.missing` | “{{name}}” isn’t connected, so Dubbed uses the default microphone. | «{{name}}» не подключён, поэтому Dubbed использует микрофон по умолчанию. |
| `settings.mic.saved` | Microphone saved | Микрофон сохранён |
| `settings.mic.headphones` | Headphones recommended | Лучше в наушниках |
| `settings.password.changeTitle` | Change password | Изменить пароль |
| `settings.password.setTitle` | Set a password | Задать пароль |
| `settings.password.setText` | Then you can sign in with your email and password as well as with Google. | Тогда вы сможете входить и по почте с паролем, и через Google. |
| `settings.password.next` | New password | Новый пароль |
| `settings.password.repeat` | Repeat new password | Повторите новый пароль |
| `settings.password.hint` | At least 8 characters. | Не меньше 8 символов. |
| `settings.password.otherSessions` | You stay signed in here. Other browsers will be signed out. | Здесь вы останетесь в аккаунте. В других браузерах придётся войти заново. |
| `settings.password.nextRequired` | Enter a new password. | Введите новый пароль. |
| `settings.password.short` | Use at least 8 characters. | Нужно не меньше 8 символов. |
| `settings.password.repeatRequired` | Repeat the new password. | Повторите новый пароль. |
| `settings.password.mismatch` | The passwords don’t match. | Пароли не совпадают. |
| `settings.password.errorTitle` | Couldn’t save your password | Не удалось сохранить пароль |
| `settings.password.errorText` | Nothing was changed. Try again. | Ничего не изменилось. Попробуйте ещё раз. |
| `settings.password.submitChange` | Change password | Изменить пароль |
| `settings.password.submitSet` | Set password | Задать пароль |
| `settings.password.saving` | Saving… | Сохраняем… |
| `settings.password.changed` | Password changed | Пароль изменён |
| `settings.password.set` | Password set | Пароль задан |
| `settings.delete.title` | Delete your account? | Удалить аккаунт? |
| `settings.delete.text` | Your account is removed for good. There is no way back. | Аккаунт будет удалён навсегда. Вернуть его не получится. |
| `settings.delete.lose` | You will lose | Вы потеряете |
| `settings.delete.projects_one` | {{count}} project with its takes and results | {{count}} проект с дублями и результатами |
| `settings.delete.projects_other` | {{count}} projects with their takes and results | {{count}} проекта с их дублями и результатами |
| `settings.delete.credits_one` | {{count}} credit — not refundable | {{count}} кредит — без возврата |
| `settings.delete.credits_other` | {{count}} credits — not refundable | {{count}} кредита — без возврата |
| `settings.delete.preparing_one` | {{count}} project is being prepared — preparation will stop | {{count}} проект сейчас готовится — подготовка остановится |
| `settings.delete.preparing_other` | {{count}} projects are being prepared — preparation will stop | {{count}} проекта сейчас готовятся — подготовка остановится |
| `settings.delete.summaryErrorTitle` | Couldn’t check what will be deleted | Не удалось проверить, что будет удалено |
| `settings.delete.summaryErrorText` | Check your connection and try again. | Проверьте соединение и повторите. |
| `settings.delete.errorTitle` | Couldn’t delete your account | Не удалось удалить аккаунт |
| `settings.delete.errorText` | Nothing was deleted. Try again. | Ничего не удалено. Попробуйте ещё раз. |
| `settings.delete.confirm` | Delete account | Удалить аккаунт |
| `settings.delete.deleting` | Deleting… | Удаляем… |

### Credits (`features.credits.pay.*`, `features.credits.notice.*`)

| Key | EN | RU |
|---|---|---|
| `credits.pay.change` | Change | Изменить |
| `credits.pay.changeLabel` | Change the card you pay with | Выбрать другую карту для оплаты |
| `credits.pay.other` | Pay with another card | Оплатить другой картой |
| `credits.pay.card` | {{brand}} •••• {{last4}} | {{brand}} •••• {{last4}} |
| `credits.pay.expired` | {{card}} · expired | {{card}} · срок истёк |
| `credits.pay.paying` | Paying with {{card}}… | Оплата картой {{card}}… |
| `credits.notice.cardDeclinedTitle` | {{card}} was declined | {{card}}: платёж отклонён |
| `credits.notice.cardDeclinedText` | Nothing was charged. Choose another saved card, or pay with another card. | Ничего не списано. Выберите другую сохранённую карту или оплатите другой картой. |
| `credits.notice.payOther` | Pay with another card | Оплатить другой картой |

### Payment page (`features.checkout.*`)

| Key | EN | RU |
|---|---|---|
| `checkout.saveCard` | Save this card for next time | Сохранить карту для следующих покупок |
| `checkout.saveCardText` | Pay in one click on Credits. The card number stays with the payment provider. | Платите в один клик на странице «Кредиты». Номер карты хранит платёжный провайдер. |
| `checkout.saveCardLimit` | You already have {{max}} saved cards, so this one won’t be saved. | У вас уже {{max}} сохранённых карт, поэтому эта не сохранится. |
| `checkout.cardSaved` | Card saved for next time | Карта сохранена для следующих покупок |
| `checkout.cardNotSaved` | Paid. The card wasn’t saved — you already have {{max}} saved cards. | Оплачено. Карта не сохранена — у вас уже {{max}} сохранённых карт. |

### 004 (`features.auth.mic.*`, `features.auth.deletedNotice.*`)

| Key | EN | RU |
|---|---|---|
| `auth.mic.welcome` | Welcome! 120 credits added | Добро пожаловать! Начислено 120 кредитов |
| `auth.mic.welcomeNoCredits` | Welcome to Dubbed! | Добро пожаловать в Dubbed! |
| `auth.deletedNotice.title` | Account deleted | Аккаунт удалён |
| `auth.deletedNotice.text` | Your account and everything in it were removed. | Аккаунт и всё, что в нём было, удалены. |
