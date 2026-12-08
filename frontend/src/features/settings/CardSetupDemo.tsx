import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { StateSwitcher } from "@/components/dev/StateSwitcher";
import { Toaster } from "@/components/ui";
import { CardSetupView, type CardSetupViewState } from "@/features/checkout/views/CheckoutView";
import { PROVIDER_CARDS } from "./mocks";

/*
 * The payment provider's "save a card" page, mock (the `/checkout/setup/:setupId` stand-in of 005 research R11).
 * Save → back to Settings → Payment with the card added; Back to Dubbed → back with "no card was added".
 */
export function CardSetupDemo({ returnHref, states, initial = "default" }: { returnHref: string; states: readonly string[]; initial?: CardSetupViewState }) {
  const navigate = useNavigate();
  const [phase, setPhase] = useState<CardSetupViewState>(initial);
  const [card, setCard] = useState("4242");
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const save = () => {
    setPhase("saving");
    timer.current = window.setTimeout(() => navigate(`${returnHref}?state=payment-added`), 900);
  };
  return (
    <>
      <CardSetupView
        state={phase}
        options={PROVIDER_CARDS}
        value={card}
        onChange={setCard}
        onSave={save}
        onRetry={save}
        onBack={() => navigate(`${returnHref}?state=payment-cancelled`)}
        brandHref={returnHref}
      />
      <StateSwitcher states={states} />
      <Toaster />
    </>
  );
}
