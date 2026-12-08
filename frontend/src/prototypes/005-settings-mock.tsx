import { useTranslation } from "react-i18next";
import { AppShell } from "@/app/shells/Shells";
import { StateSwitcher } from "@/components/dev/StateSwitcher";
import { useViewState } from "@/components/dev/view-state";
import { Toaster } from "@/components/ui";
import { DEMO_ACCOUNT as AUTH_DEMO, SHELL_USERS } from "@/features/auth/mocks";
import { SignInView } from "@/features/auth/views/SignInView";
import { CardSetupDemo } from "@/features/settings/CardSetupDemo";
import { SettingsDemo } from "@/features/settings/SettingsDemo";
import { PAGE_STATES, STATES_OF } from "@/features/settings/mocks";
import type { SectionId } from "@/features/settings/views/parts";

/*
 * Feature 005 — Settings on mock services. The refined Settings archetype (section tray; phones: list + sections with sheets);
 * the page is the feature's view fed by SettingsDemo (the same one /styleguide/templates/settings uses), interactive:
 *   Change / Set a password → validation → submit → toast;  Delete → summary → "Delete account" → sign-in with the note;
 *   Add card → the provider's demo page → back with the card;  Test microphone → asking → testing → heard → stops itself.
 *   /prototypes/005-settings-mock/settings                         the phone section list (desktop: Profile)
 *   /prototypes/005-settings-mock/settings/<profile|account|payment|microphone>?state=…   one screen per section
 *   /prototypes/005-settings-mock/card-setup?state=default|saving|error                  the add-card provider page
 *   /prototypes/005-settings-mock/sign-in?state=account-deleted                          feature 004's page with the one-shot note
 * Credits with saved cards: /prototypes/002-credits-flow-mock/credits?state=saved-card|saved-card-change|card-declined|success-card…
 */
const BASE = "/prototypes/005-settings-mock";
const PROJECTS = "/prototypes/001-recording-flow-mock/projects";
const AUTH = "/prototypes/004-auth-mock";

export const SETTINGS_INDEX_STATES = PAGE_STATES;
export const SECTION_STATES: Record<SectionId, readonly string[]> = STATES_OF;
export const CARD_SETUP_STATES = ["default", "saving", "error"] as const;
export const SIGN_IN_STATES = ["account-deleted"] as const;

function Prototype({ section, states }: { section: SectionId | null; states: readonly string[] }) {
  const { t } = useTranslation();
  const state = useViewState(states);
  return (
    <>
      <AppShell
        credits={1046}
        user={SHELL_USERS.email}
        links={{ home: PROJECTS, credits: "/prototypes/002-credits-flow-mock/credits", settings: `${BASE}/settings` }}
        nav={[
          { to: PROJECTS, label: t("tpl.nav.projects"), icon: "projects" },
          { to: "/prototypes/new-dub/page", label: t("tpl.nav.newDub"), icon: "add" },
        ]}
      >
        <SettingsDemo
          key={`${section}:${state}`}
          base={`${BASE}/settings`}
          state={state}
          sub={section ?? undefined}
          cardSetupHref={`${BASE}/card-setup`}
          signInHref={`${BASE}/sign-in`}
        />
      </AppShell>
      <StateSwitcher states={states} />
      <Toaster />
    </>
  );
}

export const IndexPrototype = () => <Prototype section={null} states={SETTINGS_INDEX_STATES} />;
export const ProfilePrototype = () => <Prototype section="profile" states={SECTION_STATES.profile} />;
export const AccountPrototype = () => <Prototype section="account" states={SECTION_STATES.account} />;
export const PaymentPrototype = () => <Prototype section="payment" states={SECTION_STATES.payment} />;
export const MicrophonePrototype = () => <Prototype section="microphone" states={SECTION_STATES.microphone} />;

export function CardSetupPrototype() {
  const state = useViewState(CARD_SETUP_STATES);
  return <CardSetupDemo key={state} returnHref={`${BASE}/settings/payment`} states={CARD_SETUP_STATES} initial={state} />;
}

/* Feature 004's sign-in page with the one-shot "Account deleted" note (the only change to the Auth archetype). */
export function SignInDeletedPrototype() {
  return (
    <>
      <SignInView
        state="default"
        notice="account-deleted"
        demo={AUTH_DEMO}
        hrefs={{ home: `${AUTH}/sign-in`, signUp: `${AUTH}/sign-up`, reset: `${AUTH}/reset` }}
        onSubmit={() => undefined}
        onGoogle={() => undefined}
      />
      <StateSwitcher states={SIGN_IN_STATES} />
    </>
  );
}
