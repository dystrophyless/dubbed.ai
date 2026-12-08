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
  // The open sheet / dialog is looked up by id in the live list, so a card removed elsewhere closes its stale dialog.
  const [sheetId, setSheetId] = useState<string | null>(null);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const retry = useRef<(() => void) | null>(null);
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
      if (outcome.ok) {
        // The history entry we leave carries the setup id, so browser Back from the provider's page lands on its result.
        window.history.replaceState(window.history.state, "", `/settings/payment?setup=${encodeURIComponent(outcome.value.id)}`);
        navigate(outcome.value.setupUrl, { state: { fromSettings: true } });
      }
      else if (outcome.error === "limit") { await cards.refetch(); }
      else setAddFailed(true);
    } catch { if (live()) setAddFailed(true); }
    finally { busy.current = false; if (live()) setAdding(false); }
  }
  async function mutate(operation: () => Promise<Outcome<unknown, string>>, title: string) {
    if (busy.current) return;
    busy.current = true; setPending(true); setOperationFailed(false);
    const fail = () => { retry.current = () => void mutate(operation, title); setOperationFailed(true); };
    try {
      const outcome = await operation();
      if (!live()) return;
      if (outcome.ok) {
        setRemovingId(null); setSheetId(null);
        await cards.refetch();
        if (live()) toast({ tone: "success", title });
      } else if (outcome.error === "not-found") { // the card is gone (removed in another tab): close the stale dialog
        setRemovingId(null); setSheetId(null);
        void cards.refetch();
      } else if (outcome.error === "expired") { // the refreshed list marks it expired, so Make default disappears
        void cards.refetch();
      } else { fail(); void cards.refetch(); }
    } catch { if (live()) { retry.current = () => void mutate(operation, title); setOperationFailed(true); } }
    finally { busy.current = false; if (live()) setPending(false); }
  }
  if (cards.isPending || (setupId && setup.isPending)) return <LoadingSection />;
  if (cards.isError || setup.isError) return <Card data-testid="settings-error"><Alert tone="danger" title={t("tpl.settings.errorTitle")}
    action={<Button onClick={() => { void cards.refetch(); if (setupId) void setup.refetch(); }}>{t("kit.retry")}</Button>}>{t("features.settings.errorText")}</Alert></Card>;
  const list = (cards.data ?? []).map(cardInfo);
  const sheet = list.find((c) => c.id === sheetId) ?? null;
  const removing = list.find((c) => c.id === removingId) ?? null;
  return <>
    <PaymentSection cards={list} defaultId={cards.data?.find((c) => c.isDefault)?.id ?? null} max={MAX_CARDS}
      adding={adding} pending={pending} sheet={sheet} removing={removing}
      operationFailed={operationFailed} onRetryOperation={() => retry.current?.()}
      notice={addFailed || (setupId && (!setup.data?.ok || result?.state === "failed")) ? "failed" : result?.state === "cancelled" ? "cancelled" : null}
      onAdd={() => void add()}
      onSheet={(c) => { if (!busy.current) { setOperationFailed(false); setSheetId(c?.id ?? null); } }}
      onAskRemove={(c) => { if (!busy.current) { setOperationFailed(false); setSheetId(null); setRemovingId(c.id); } }}
      onCancelRemove={() => { if (!busy.current) { setOperationFailed(false); setRemovingId(null); } }}
      onMakeDefault={(c) => void mutate(() => port.setDefault(c.id, scope), t("tpl.settings.pay.defaultSet", { card: t("tpl.settings.pay.card", c) }))}
      onConfirmRemove={(c) => void mutate(() => port.remove(c.id, scope), t("tpl.settings.pay.removed"))} />
  </>;
}
