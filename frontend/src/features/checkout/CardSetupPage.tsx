import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Navigate, useLocation, useNavigate, useParams } from "react-router";
import { CardSetupView, CheckoutView } from "./views/CheckoutView";
import { qk, useCardSetup, useServices, useSession, type DemoCardId, type Session } from "@/services";
import { DEMO_PAYMENT_CARDS, isCardExpired } from "@/services/mock/cards";

export function CardSetupPage() {
  const { setupId = "" } = useParams();
  const session = useSession();
  return session.data ? <CardSetupScreen key={`${session.data.accountId}:${setupId}`} accountId={session.data.accountId} id={setupId} /> : null;
}
function CardSetupScreen({ accountId, id }: { accountId: string; id: string }) {
  const { cards } = useServices();
  const setup = useCardSetup(accountId, id);
  const navigate = useNavigate();
  // Entered from Settings: its previous entry already is the result URL, so finishing steps back onto it instead of stacking a twin.
  const fromSettings = (useLocation().state as { fromSettings?: boolean } | null)?.fromSettings === true;
  const client = useQueryClient();
  const [choice, setChoice] = useState<DemoCardId>("visa-4242");
  const [phase, setPhase] = useState<"default" | "saving" | "error">("default");
  const busy = useRef(false);
  const alive = useRef(false);
  const scope = { accountId };
  const live = () => alive.current && client.getQueryData<Session | null>(qk.session)?.accountId === accountId;
  const backTo = `/settings/payment?setup=${encodeURIComponent(id)}`;
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      setTimeout(() => {
        if (!alive.current && !busy.current) void cards.cancelCardSetup(id, { accountId }).then(() =>
          client.invalidateQueries({ queryKey: qk.cardSetup(accountId, id) })).catch(() => undefined);
      }, 0);
    };
  }, [cards, id, accountId, client]);
  const finish = () => { if (fromSettings) navigate(-1); else navigate(backTo, { replace: true }); };
  async function save() {
    if (busy.current || !setup.data?.ok) return;
    busy.current = true; setPhase("saving");
    try {
      const result = await cards.completeCardSetup(id, choice, scope);
      if (result.ok || result.error === "limit" || result.error === "not-found") {
        await client.invalidateQueries({ queryKey: qk.cardSetup(accountId, id) });
        if (!live()) return;
        if (live()) finish();
      } else if (live()) { busy.current = false; setPhase("error"); }
    } catch { if (live()) { busy.current = false; setPhase("error"); } }
  }
  async function back() {
    if (busy.current) return;
    busy.current = true; setPhase("saving");
    try {
      await cards.cancelCardSetup(id, scope);
      await client.invalidateQueries({ queryKey: qk.cardSetup(accountId, id) });
      if (live()) finish();
    } catch { if (live()) { busy.current = false; setPhase("error"); } }
  }
  const result = setup.data?.ok ? setup.data.value : null;
  if (setup.isPending || setup.isError || !result) return <CheckoutView state={setup.isPending ? "loading" : setup.isError ? "error" : "not-found"}
    onPay={() => undefined} onRetry={() => void setup.refetch()} onBack={() => navigate("/settings/payment", { replace: true })} brandHref="/settings/payment" />;
  // Only an awaiting setup shows the form. A finished one (cancelled by Back, saved, failed) goes to Settings, which shows its result.
  if (result.state !== "awaiting" && phase !== "saving") return <Navigate to={backTo} replace />;
  return <CardSetupView state={phase} value={choice} brandHref={backTo}
    options={Object.entries(DEMO_PAYMENT_CARDS).map(([value, c]) => ({ value, brand: c.brand === "visa" ? "Visa" : "Mastercard", last4: c.last4,
      exp: `${String(c.expMonth).padStart(2, "0")}/${String(c.expYear).slice(-2)}`, expired: isCardExpired(c), declines: c.declines }))}
    onChange={(v) => { if (!busy.current && Object.hasOwn(DEMO_PAYMENT_CARDS, v)) setChoice(v as DemoCardId); }}
    onSave={() => void save()} onRetry={() => void save()} onBack={() => void back()} />;
}
