import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Icon } from "@/components/icons";
import { Button, Card, EmptyState, usePhone } from "@/components/ui";
import { AccountSection, type AccountSectionProps } from "./AccountSection";
import { MicrophoneSection, type MicrophoneSectionProps } from "./MicrophoneSection";
import { PaymentSection, type PaymentSectionProps } from "./PaymentSection";
import { LoadingSection, SettingsFrame, useSectionHeader, useSections, type SectionId } from "./parts";
import { ProfileSection, type ProfileSectionProps } from "./ProfileSection";

export type SettingsViewState = "loading" | "error" | "ready";

type SettingsLayoutProps = {
  state: SettingsViewState;
  /** the Settings address ("/settings"); sections are `${base}/<section>` */
  base: string;
  /** null = the phone section list (on a desktop width the view shows Profile) */
  section: SectionId | null;
  /** one line per section for the tray and the phone list ("Visa •••• 4242", the email…) */
  hints: Record<SectionId, string>;
  identity: { name: string; photo?: string };
  onRetry: () => void;
};

export type SettingsViewProps = SettingsLayoutProps & {
  profile: ProfileSectionProps;
  account: AccountSectionProps;
  payment: PaymentSectionProps;
  microphone: MicrophoneSectionProps;
};

/* Settings archetype (refined direction B): section tray + section; phones = a list, each section its own screen. Content of the ordinary shell. */
export function SettingsView(p: SettingsViewProps) {
  const shown = p.section ?? "profile";
  return (
    <SettingsLayout {...p}>
      {shown === "profile" ? <ProfileSection {...p.profile} />
        : shown === "account" ? <AccountSection {...p.account} />
        : shown === "payment" ? <PaymentSection {...p.payment} />
        : <MicrophoneSection {...p.microphone} />}
    </SettingsLayout>
  );
}

export function SettingsLayout(p: SettingsLayoutProps & { children: ReactNode }) {
  const { t } = useTranslation();
  const phone = usePhone();
  const shown: SectionId = p.section ?? "profile";
  const sections = useSections(p.base, p.hints);
  const header = useSectionHeader(shown);
  const status = p.state === "loading" ? <LoadingSection />
    : p.state === "error" ? (
      <Card>
        <EmptyState icon="error" tone="danger" level={phone ? 2 : 3} title={t("tpl.settings.errorTitle")} description={t("tpl.projects.errorText")}
          actions={<Button variant="secondary" icon={<Icon name="retry" />} onClick={p.onRetry}>{t("kit.retry")}</Button>} data-testid="settings-error" />
      </Card>
    ) : null;
  const indexStatus = phone && !p.section ? status : null;
  return (
    <SettingsFrame base={p.base} current={p.section} sections={sections} header={header} identity={p.identity} indexStatus={indexStatus}>
      {indexStatus ? null : status ?? p.children}
    </SettingsFrame>
  );
}
