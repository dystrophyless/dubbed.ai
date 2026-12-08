import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Navigate, useLocation, useParams } from "react-router";
import { useCards, useProfilePhoto, useSession, type Session } from "@/services";
import { loadMicrophone, subscribeMicrophone } from "@/services/media/mic-preference";
import { SettingsMicrophone } from "./SettingsMicrophone";
import { SettingsAccount } from "./SettingsAccount";
import { SettingsPayment } from "./SettingsPayment";
import { SettingsProfile } from "./SettingsProfile";
import { SettingsLayout } from "./views/SettingsView";
import { SECTION_IDS, type SectionId } from "./views/parts";

const BASE = "/settings";

export function SettingsPage() {
  const { t } = useTranslation();
  const { section: slug } = useParams();
  const { hash } = useLocation();
  const session = useSession();
  const account = session.data;
  const section = SECTION_IDS.find((id) => id === slug) ?? null;
  if (slug && !section) return <Navigate to={BASE} replace />;
  if (!slug && hash === "#microphone") return <Navigate to={`${BASE}/microphone`} replace />;

  if (account) return <AccountSettings key={account.accountId} account={account} section={section} />;
  return (
    <SettingsLayout
      base={BASE}
      section={section}
      state={session.isFetching || session.isPending ? "loading" : "error"}
      identity={{ name: t("tpl.settings.account") }}
      hints={{ profile: "", account: "", payment: "", microphone: "" }}
      onRetry={() => void session.refetch()}
    >
      {null}
    </SettingsLayout>
  );
}

function AccountSettings({ account, section }: { account: Session; section: SectionId | null }) {
  const { t } = useTranslation();
  const { search } = useLocation();
  const cards = useCards(account.accountId);
  const photo = useProfilePhoto(account);
  const defaultCard = cards.data?.find((c) => c.isDefault);
  const [microphone, setMicrophone] = useState(() => loadMicrophone(account.accountId));
  useEffect(() => subscribeMicrophone(account.accountId, setMicrophone), [account.accountId]);
  const name = account.displayName ?? account.email;
  // "No valid card" is not "no cards": a list of only expired cards has no default
  const paymentHint = !cards.data ? "" : defaultCard
    ? t("tpl.settings.pay.card", { brand: defaultCard.brand === "visa" ? "Visa" : "Mastercard", last4: defaultCard.last4 })
    : t(cards.data.length > 0 ? "tpl.settings.pay.noValid" : "tpl.settings.pay.emptyTitle");
  return (
    <SettingsLayout
      base={BASE} section={section} state="ready" identity={{ name, photo: photo.url ?? undefined }}
      hints={{
        profile: name,
        account: account.email,
        payment: paymentHint,
        microphone: microphone?.label || t("features.settings.mic.defaultName"),
      }}
      onRetry={() => undefined}
    >
      {section === "microphone" ? <SettingsMicrophone accountId={account.accountId} choice={microphone} onChoice={setMicrophone} />
        : section === "account" ? <SettingsAccount account={account} />
        : section === "payment" ? <SettingsPayment key={search} accountId={account.accountId} />
        : <SettingsProfile key={section ?? "index"} account={account} />}
    </SettingsLayout>
  );
}
