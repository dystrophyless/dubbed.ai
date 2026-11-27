import { useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Alert, Button, Card, toast } from "@/components/ui";
import { useAlive } from "@/features/auth/use-alive";
import { MAX_CARDS, qk, useCards, useCardSetup, useServices, type Outcome, type SavedCard, type Session } from "@/services";
import { PaymentSection } from "./views/PaymentSection";
import { LoadingSection, type CardInfo } from "./views/parts";

const cardInfo = (c: SavedCard): CardInfo => ({ id: c.id, brand: c.brand === "visa" ? "Visa" : "Mastercard",
  last4: c.last4, exp: `${String(c.expMonth).padStart(2, "0")}/${String(c.expYear).slice(-2)}`, expired: c.expired, added: c.addedAt });

export function SettingsPayment({ accountId }: { accountId: string }) {
  const { t } = useTranslation();
  const { cards: port } = useServices();
  const navigate = useNavigate();
  const client = useQueryClient();
  const [params] = useSearchParams();
  const setupId = params.get("setup");
  const cards = useCards(accountId);
  const setup = useCardSetup(accountId, setupId);
  const alive = useAlive();
  const busy = useRef(false);
  const shown = useRef<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [pending, setPending] = useState(false);
  const [addFailed, setAddFailed] = useState(false);
  const [operationFailed, setOperationFailed] = useState(false);
  const [sheet, setSheet] = useState<CardInfo | null>(null);
  const [removing, setRemoving] = useState<CardInfo | null>(null);
  const scope = { accountId };
  const live = () => alive.current && client.getQueryData<Session | null>(qk.session)?.accountId === accountId;
  const result = setup.data?.ok ? setup.data.value : null;
  useEffect(() => {
    if (result?.state !== "added" || !result.card || shown.current === result.id) return;
    shown.current = result.id;
    const card = cardInfo(result.card);
    toast({ tone: "success", title: t("tpl.settings.pay.added", { card: t("tpl.settings.pay.card", card) }) });
  }, [result, t]);

  async function add() {
    if (busy.current) return;
    busy.current = true; setAdding(true); setAddFailed(false); setOperationFailed(false);
    try {
      const outcome = await port.startCardSetup("/settings/payment", scope);
      if (!live()) return;
      if (outcome.ok) navigate(outcome.value.setupUrl);
      else if (outcome.error === "limit") { await cards.refetch(); }
      else setAddFailed(true);
    } catch { if (live()) setAddFailed(true); }
    finally { busy.current = false; if (live()) setAdding(false); }
  }
  async function mutate(operation: () => Promise<Outcome<unknown, string>>, title: string) {
    if (busy.current) return;
    busy.current = true; setPending(true); setOperationFailed(false);
    try {
      const outcome = await operation();
      if (!live()) return;
      if (outcome.ok) {
        setRemoving(null); setSheet(null);
        await cards.refetch();
        if (live()) toast({ tone: "success", title });
      } else { setOperationFailed(true); void cards.refetch(); }
    } catch { if (live()) setOperationFailed(true); }
    finally { busy.current = false; if (live()) setPending(false); }
  }
  if (cards.isPending || (setupId && setup.isPending)) return <LoadingSection />;
  if (cards.isError || setup.isError) return <Card data-testid="settings-error"><Alert tone="danger" title={t("tpl.settings.errorTitle")}
    action={<Button onClick={() => { void cards.refetch(); if (setupId) void setup.refetch(); }}>{t("kit.retry")}</Button>}>{t("features.settings.errorText")}</Alert></Card>;
  const list = (cards.data ?? []).map(cardInfo);
  return <>
    {operationFailed && <Alert tone="danger" title={t("tpl.settings.pay.updateFailed")} />}
    <PaymentSection cards={list} defaultId={cards.data?.find((c) => c.isDefault)?.id ?? null} max={MAX_CARDS}
      adding={adding} pending={pending} sheet={sheet} removing={removing}
      notice={addFailed || (setupId && (!setup.data?.ok || result?.state === "failed")) ? "failed" : result?.state === "cancelled" ? "cancelled" : null}
      onAdd={() => void add()}
      onSheet={(c) => { if (!busy.current) setSheet(c); }}
      onAskRemove={(c) => { if (!busy.current) { setSheet(null); setRemoving(c); } }}
      onCancelRemove={() => { if (!busy.current) setRemoving(null); }}
      onMakeDefault={(c) => void mutate(() => port.setDefault(c.id, scope), t("tpl.settings.pay.defaultSet", { card: t("tpl.settings.pay.card", c) }))}
      onConfirmRemove={(c) => void mutate(() => port.remove(c.id, scope), t("tpl.settings.pay.removed"))} />
  </>;
}
