import { useTranslation } from "react-i18next";
import { Icon, type IconName } from "@/components/icons";
import { Stack } from "@/components/layout";
import { Alert, Button, Dialog, SkeletonText } from "@/components/ui";
import type { AccountSummary } from "@/services/contracts";
import { K, settingsStyles as s } from "./parts";

export type DeleteDialogState = "summary-loading" | "summary-error" | "ready" | "deleting" | "service-error";

export type DeleteDialogProps = {
  open: boolean;
  state: DeleteDialogState;
  summary?: AccountSummary;
  onRetrySummary: () => void;
  /** the red "Delete account" button — the only confirmation (owner, 2026-11-18) */
  onConfirm: () => void;
  onClose: () => void;
};

export function DeleteDialog(p: DeleteDialogProps) {
  const { t } = useTranslation();
  const deleting = p.state === "deleting";
  const sm = p.summary;
  const lines: { icon: IconName; text: string }[] = [];
  if (sm && sm.projects > 0) lines.push({ icon: "projects", text: t(`${K}.delete.projects`, { count: sm.projects }) });
  if (sm && sm.credits > 0) lines.push({ icon: "credits", text: t(`${K}.delete.credits`, { count: sm.credits }) });
  if (sm && sm.preparing > 0) lines.push({ icon: "duration", text: t(`${K}.delete.preparing`, { count: sm.preparing }) });
  const waiting = p.state === "summary-loading" || p.state === "summary-error";
  return (
    <Dialog
      sheet
      open={p.open}
      role="alertdialog"
      onClose={() => { if (!deleting) p.onClose(); }}
      title={t(`${K}.delete.title`)}
      data-testid="delete-dialog"
      footer={
        <>
          <Button variant="secondary" onClick={p.onClose} disabled={deleting}>{t(`${K}.cancel`)}</Button>
          <Button variant="destructive" loading={deleting} disabled={waiting} onClick={p.onConfirm} data-testid="delete-confirm">
            {deleting ? t(`${K}.delete.deleting`) : t(`${K}.delete.confirm`)}
          </Button>
        </>
      }
    >
      <Stack gap={16}>
        {p.state === "service-error" && (
          <div data-testid="delete-service-error"><Alert tone="danger" title={t(`${K}.delete.errorTitle`)}>{t(`${K}.delete.errorText`)}</Alert></div>
        )}
        <p className={s.lead}>{t(`${K}.delete.text`)}</p>
        {p.state === "summary-loading" && (
          <Stack gap={8}>
            <div aria-busy="true" data-testid="delete-summary-loading"><SkeletonText width="35%" /></div>
            <SkeletonText width="80%" />
            <SkeletonText width="60%" />
          </Stack>
        )}
        {p.state === "summary-error" && (
          <div data-testid="delete-summary-error">
            <Alert
              tone="danger"
              title={t(`${K}.delete.summaryErrorTitle`)}
              action={<Button variant="secondary" size="sm" icon={<Icon name="retry" size={14} />} onClick={p.onRetrySummary}>{t("kit.retry")}</Button>}
            >
              {t(`${K}.delete.summaryErrorText`)}
            </Alert>
          </div>
        )}
        {!waiting && lines.length > 0 && (
          <Stack gap={8}>
            <p className={s.loseLabel}>{t(`${K}.delete.lose`)}</p>
            <ul className={s.lose} data-testid="delete-summary">
              {lines.map((l) => (
                <li key={l.icon}><span className={s.loseIcon}><Icon name={l.icon} size={14} /></span>{l.text}</li>
              ))}
            </ul>
          </Stack>
        )}
      </Stack>
    </Dialog>
  );
}
