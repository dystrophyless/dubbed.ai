import { useTranslation } from "react-i18next";
import { Icon } from "@/components/icons";
import { Stack } from "@/components/layout";
import { Alert, Button, Card, Dialog, Menu, Tag } from "@/components/ui";
import { CardGlyph, CardVisual, MetaLine, Panel, Row, settingsStyles as s, type CardInfo } from "./parts";

export const CARD_MAX = 5;
const K = "tpl.settings.pay";

export type PaymentSectionProps = {
  /** default first, then newest (the service orders them) */
  cards: CardInfo[];
  defaultId: string | null;
  max?: number;
  /** "Add card" was pressed: opening the provider's page */
  adding: boolean;
  pending?: boolean;
  /** the last Make default / Remove failed: the error sits inside the open dialog or sheet, else above the summary */
  operationFailed?: boolean;
  onRetryOperation?: () => void;
  /** returned from the provider's page without a card */
  notice: "cancelled" | "failed" | null;
  /** the phone sheet of a card (Make default · Remove) */
  sheet: CardInfo | null;
  /** the remove confirmation */
  removing: CardInfo | null;
  onAdd: () => void;
  onMakeDefault: (c: CardInfo) => void;
  onSheet: (c: CardInfo | null) => void;
  onAskRemove: (c: CardInfo) => void;
  onCancelRemove: () => void;
  onConfirmRemove: (c: CardInfo) => void;
};

/*
 * Payment methods: SUMMARY = the default card drawn as a card beside its name, what it is for, the capacity bar and ONE
 * primary "Add card"; destructive actions sit in ⋯. CONTENT = "Other cards" rows. Phones: a row opens a sheet.
 */
export function PaymentSection(p: PaymentSectionProps) {
  const { t } = useTranslation();
  const max = p.max ?? CARD_MAX;
  const main = p.cards.find((c) => c.id === p.defaultId) ?? null;
  const others = p.cards.filter((c) => c.id !== main?.id);
  const full = p.cards.length >= max;
  const noValid = !main && p.cards.length > 0; // only expired cards: not the same as an empty list
  const name = (c: CardInfo) => t(`${K}.card`, { brand: c.brand, last4: c.last4 });
  const expiry = (c: CardInfo) => (c.expired ? t(`${K}.expiredOn`, { date: c.exp }) : t(`${K}.expires`, { date: c.exp }));
  const nextDefault = (w: CardInfo) => p.cards.filter((c) => c.id !== w.id && !c.expired).sort((a, b) => b.added - a.added)[0] ?? null;
  const failure = p.operationFailed ? (
    <div data-testid="card-operation-failed">
      <Alert tone="danger" title={t(`${K}.updateFailed`)}
        action={<Button variant="secondary" size="sm" icon={<Icon name="retry" size={14} />} disabled={p.pending} onClick={p.onRetryOperation}>{t("kit.retry")}</Button>} />
    </div>
  ) : null;
  const dialogOpen = p.sheet !== null || p.removing !== null;
  const next = p.removing && p.removing.id === p.defaultId ? nextDefault(p.removing) : null;
  const menu = (c: CardInfo) => (
    <Menu
      label={t(`${K}.actions`, { card: name(c) })}
      trigger={(m) => <Button variant="ghost" size="lg" icon={<Icon name="more" />} aria-label={t(`${K}.actions`, { card: name(c) })} data-testid={`card-menu-${c.last4}`} {...m} disabled={p.pending} />}
      items={[
        ...(c.id !== p.defaultId && !c.expired
          ? [
              { id: "default", label: t(`${K}.makeDefault`), icon: <Icon name="check" />, onSelect: () => p.onMakeDefault(c) },
              { id: "sep", separator: true as const },
            ]
          : []),
        { id: "remove", label: t(`${K}.remove`), icon: <Icon name="delete" />, tone: "danger" as const, onSelect: () => p.onAskRemove(c) },
      ]}
    />
  );

  return (
    <div className={s.stack} data-testid="settings-payment">
      {!dialogOpen && failure}
      {p.notice === "cancelled" && <div data-testid="card-cancelled"><Alert tone="info" title={t(`${K}.cancelled`)} /></div>}
      {p.notice === "failed" && (
        <div data-testid="card-failed">
          <Alert tone="danger" title={t(`${K}.failedTitle`)}
            action={<Button variant="secondary" size="sm" icon={<Icon name="retry" size={14} />} onClick={p.onAdd}>{t("kit.retry")}</Button>}>
            {t(`${K}.failedText`)}
          </Alert>
        </div>
      )}
      <Card padding="none" data-testid="payment-summary">
        <div className={s.paySummary}>
          {main ? (
            <CardVisual c={main} label={`${name(main)} · ${t(`${K}.expires`, { date: main.exp })} · ${t("tpl.settings.page.defaultCard")}`} />
          ) : (
            <div className={s.cardEmpty} aria-hidden="true"><span className={s.cardEmptyIcon}><Icon name="purchase" size={20} /></span></div>
          )}
          <div className={s.payText}>
            {main ? (
              <>
                <div className={s.payTitleRow}>
                  <div className={s.summaryText}>
                    <span className={s.summaryLabel}>{t("tpl.settings.page.defaultCard")}</span>
                    <p className={s.summaryValue} data-testid="card-default">{name(main)}</p>
                  </div>
                  {menu(main)}
                </div>
                <p className={s.lede}>{t("tpl.settings.page.defaultText")}</p>
                <MetaLine items={[{ icon: <Icon name="password" size={14} />, text: t("tpl.settings.page.secure") }]} />
              </>
            ) : (
              <div className={s.summaryText}>
                <p className={s.summaryValue} data-testid={noValid ? "card-none-valid" : undefined}>{t(`${K}.${noValid ? "noValid" : "emptyTitle"}`)}</p>
                {!noValid && <p className={s.lede}>{t(`${K}.emptyText`)}</p>}
              </div>
            )}
            <div className={s.payActions}>
              <Button icon={<Icon name="add" />} disabled={full || p.pending} loading={p.adding} onClick={p.adding ? undefined : p.onAdd} data-testid="card-add">
                {p.adding ? t(`${K}.adding`) : t(`${K}.add`)}
              </Button>
              <div className={s.capacity}>
                <span className={s.capacityBar} aria-hidden="true">
                  {Array.from({ length: max }, (_, i) => <span key={i} data-on={i < p.cards.length ? "" : undefined} />)}
                </span>
                <span className={s.footNote} data-testid={full ? "card-limit" : "card-count"}>
                  {full ? t("tpl.settings.page.capacityFull", { max }) : t("tpl.settings.page.capacity", { count: p.cards.length, max })}
                </span>
              </div>
            </div>
          </div>
        </div>
      </Card>

      {others.length > 0 && (
        <Panel title={t("tpl.settings.page.otherCards")} testId="settings-cards">
          <ul className={s.rows} aria-label={t("tpl.settings.page.otherCards")}>
            {others.map((c) => (
              <Row
                key={c.id}
                testId={`card-${c.last4}`}
                visual={<CardGlyph c={c} />}
                title={name(c)}
                meta={expiry(c)}
                trailing={<>{c.expired && <Tag tone="danger" size="sm">{t(`${K}.expired`)}</Tag>}{menu(c)}</>}
                tap={{ onClick: () => p.onSheet(c), tag: c.expired ? <Tag tone="danger" size="sm">{t(`${K}.expired`)}</Tag> : undefined, testId: `card-row-${c.last4}` }}
              />
            ))}
          </ul>
        </Panel>
      )}

      <Dialog sheet open={p.sheet !== null} onClose={() => p.onSheet(null)} title={p.sheet ? name(p.sheet) : ""} data-testid="card-sheet">
        {p.sheet && (
          <>
            <p className={s.lede}>{expiry(p.sheet)}</p>
            {failure}
            <div className={s.sheetActions}>
              {!p.sheet.expired && (
                <Button size="lg" disabled={p.pending} icon={<Icon name="check" />} onClick={() => p.onMakeDefault(p.sheet!)} data-testid="card-sheet-default">{t(`${K}.makeDefault`)}</Button>
              )}
              <Button size="lg" disabled={p.pending} variant="destructive" icon={<Icon name="delete" />} onClick={() => p.onAskRemove(p.sheet!)}>{t(`${K}.removeConfirm`)}</Button>
            </div>
          </>
        )}
      </Dialog>

      <Dialog
        sheet
        open={p.removing !== null}
        role="alertdialog"
        onClose={p.onCancelRemove}
        title={p.removing ? t(`${K}.removeTitle`, { card: name(p.removing) }) : ""}
        data-testid="card-remove-dialog"
        footer={
          <>
            <Button disabled={p.pending} variant="secondary" onClick={p.onCancelRemove}>{t("sg.buttons.cancel")}</Button>
            <Button loading={p.pending} variant="destructive" onClick={() => p.removing && p.onConfirmRemove(p.removing)} data-testid="card-remove-confirm">{t(`${K}.removeConfirm`)}</Button>
          </>
        }
      >
        <Stack gap={8}>
          {p.removing && failure}
          <p className={s.lede}>{t(`${K}.removeText`)}</p>
          {next && <p className={s.lede}>{t(`${K}.removeDefault`, { card: name(next) })}</p>}
        </Stack>
      </Dialog>
    </div>
  );
}
