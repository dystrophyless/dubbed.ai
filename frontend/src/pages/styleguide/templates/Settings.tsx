import { useParams } from "react-router";
import { useViewState } from "@/components/dev/view-state";
import { SettingsDemo } from "@/features/settings/SettingsDemo";
import { SETTINGS_STATES } from "@/features/settings/mocks";
import { CardSetupDemo } from "@/features/settings/CardSetupDemo";
import { InAppShell } from "./TemplateFrame";

export { SETTINGS_STATES };

const BASE = "/styleguide/templates/settings";

/*
 * Settings — /styleguide/templates/settings[/profile|account|payment|microphone]?state=   (refined direction B, owner-picked)
 * Desktop: h1 · [white section tray | section]. Every section = title + one line, then a SUMMARY panel (what you have, at a
 * glance, with the section's one primary action) and CONTENT panels (rows). Phones: /settings is the identity card + a card
 * of sections; each section is its own screen with Back, rows are tappable and open bottom sheets. The language switch stays
 * in the top bar; Sign out in the account menu. The page itself is the feature's view (features/settings/views), fed with
 * mock data by SettingsDemo — the template and the 005 prototype share one source.
 */
export function SettingsTemplate() {
  const state = useViewState(SETTINGS_STATES);
  const { sub } = useParams();
  if (state === "payment-provider") return <CardSetupDemo returnHref={`${BASE}/payment`} states={SETTINGS_STATES} />;
  return (
    <InAppShell states={SETTINGS_STATES} credits={1046}>
      <SettingsDemo key={`${sub}:${state}`} base={BASE} state={state} sub={sub} cardSetupHref={`${BASE}/payment?state=payment-provider`} signInHref="/styleguide/templates/auth?state=sign-in" />
    </InAppShell>
  );
}
