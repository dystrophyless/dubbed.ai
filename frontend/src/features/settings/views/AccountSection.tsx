import { useTranslation } from "react-i18next";
import { Icon } from "@/components/icons";
import { Button, Card, IconTile, Tag } from "@/components/ui";
import { DeleteDialog, type DeleteDialogProps } from "./DeleteDialog";
import { PasswordDialog, type PasswordDialogProps } from "./PasswordDialog";
import { K, MetaLine, Panel, Row, settingsStyles as s } from "./parts";

export type AccountSectionProps = {
  email: string;
  /** the account is linked to Google */
  google: boolean;
  hasPassword: boolean;
  password: PasswordDialogProps;
  del: DeleteDialogProps;
  onOpenPassword: () => void;
  onOpenDelete: () => void;
};

/* Account: sign-in summary · sign-in methods · danger zone. The Email row is read-only. Dialogs are sheets on phones. */
export function AccountSection(p: AccountSectionProps) {
  const { t } = useTranslation();
  const noPassword = !p.hasPassword;
  return (
    <div className={s.stack}>
      <Card padding="none" data-testid="account-summary">
        <div className={s.summary}>
          <IconTile icon="email" tone="accent" size={40} />
          <div className={s.summaryText}>
            <span className={s.summaryLabel}>{t("tpl.settings.page.accountEmail")}</span>
            <p className={s.summaryValue} data-testid="account-email">{p.email}</p>
            <MetaLine items={[{ icon: <Icon name="success" size={14} />, text: t("tpl.settings.page.verified"), tone: "success" }]} />
          </div>
        </div>
      </Card>

      <Panel title={t("tpl.settings.page.signIn")} testId="settings-account">
        <ul className={s.rows}>
          <Row
            testId="row-password"
            visual={<IconTile icon="password" />}
            tap={{ onClick: p.onOpenPassword, value: noPassword ? t("tpl.settings.page.valueNotSet") : t("tpl.settings.page.valueSet"), hideMeta: true, testId: "password-row" }}
            title={t("tpl.settings.page.emailPassword")}
            meta={noPassword ? t(`${K}.account.passwordGoogle`) : t("tpl.settings.page.passwordSet")}
            trailing={<Button variant="secondary" onClick={p.onOpenPassword} data-testid="password-open">{noPassword ? t(`${K}.account.setPassword`) : t("tpl.settings.changePassword")}</Button>}
          />
          {p.google && (
            <Row
              testId="row-google"
              visual={<span className={s.brandTile}><img className={s.googleMark} src="/brand/google.svg" alt="" /></span>}
              title="Google"
              meta={t("tpl.settings.page.googleText")}
              trailing={<Tag tone="success" size="sm" dot data-testid="account-google">{t("tpl.settings.page.linked")}</Tag>}
            />
          )}
        </ul>
      </Panel>

      <Panel title={t("tpl.settings.page.danger")} tone="danger">
        <ul className={s.rows}>
          <Row
            testId="row-delete"
            visual={<IconTile icon="delete" tone="danger" />}
            tap={{ onClick: p.onOpenDelete, tone: "danger", testId: "delete-row" }}
            title={t("tpl.settings.delete")}
            meta={t("tpl.settings.deleteWarning")}
            trailing={<Button variant="destructive" onClick={p.onOpenDelete} data-testid="delete-open">{t("tpl.settings.deleteShort")}</Button>}
          />
        </ul>
      </Panel>

      <PasswordDialog {...p.password} />
      <DeleteDialog {...p.del} />
    </div>
  );
}
