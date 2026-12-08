import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Icon } from "@/components/icons";
import { Stack } from "@/components/layout";
import { Alert, Button, Dialog, IconTile, PasswordField } from "@/components/ui";
import { K, settingsStyles as s } from "./parts";

export type PasswordDialogState = "idle" | "submitting" | "service-error";

type PasswordValues = { next: string; repeat: string };

export type PasswordDialogProps = {
  open: boolean;
  /** set is for an account that signs in with Google and has no password */
  mode: "change" | "set";
  state: PasswordDialogState;
  /** values kept in the fields (typed before an error) */
  initial?: PasswordValues;
  /** set by the page after a submit with empty / short / mismatching fields (nothing is sent) */
  fieldErrors?: { next?: "required" | "short"; repeat?: "required" | "mismatch" };
  onSubmit: (values: PasswordValues) => void;
  onClose: () => void;
};

export function PasswordDialog(p: PasswordDialogProps) {
  const { t } = useTranslation();
  const set = p.mode === "set";
  const submitting = p.state === "submitting";
  return (
    <Dialog
      sheet
      open={p.open}
      onClose={() => { if (!submitting) p.onClose(); }}
      title={
        <span className={s.passwordTitle}>
          <IconTile icon="password" tone="accent" size={40} />
          <span>{t(`${K}.password.${set ? "setTitle" : "changeTitle"}`)}</span>
        </span>
      }
      data-testid="password-dialog"
      footer={
        <div className={s.passwordActions}>
          <Button variant="ghost" size="lg" onClick={p.onClose} disabled={submitting}>{t(`${K}.cancel`)}</Button>
          <Button type="submit" size="lg" form="password-form" loading={submitting} data-testid="password-submit">
            {submitting ? t(`${K}.password.saving`) : t(`${K}.password.${set ? "submitSet" : "submitChange"}`)}
          </Button>
        </div>
      }
    >
      <PasswordForm {...p} />
    </Dialog>
  );
}

function PasswordForm(p: PasswordDialogProps) {
  const { t } = useTranslation();
  const set = p.mode === "set";
  const [next, setNext] = useState(p.initial?.next ?? "");
  const [repeat, setRepeat] = useState(p.initial?.repeat ?? "");
  const submitting = p.state === "submitting";
  const e = p.fieldErrors;
  const nextError = e?.next ? t(`${K}.password.${e.next === "short" ? "short" : "nextRequired"}`) : undefined;
  const repeatError = e?.repeat ? t(`${K}.password.${e.repeat === "mismatch" ? "mismatch" : "repeatRequired"}`) : undefined;
  return (
    <form id="password-form" noValidate aria-busy={submitting || undefined} onSubmit={(ev) => { ev.preventDefault(); if (!submitting) p.onSubmit({ next, repeat }); }}>
      <Stack gap={16}>
        {set && <p className={s.lead}>{t(`${K}.password.setText`)}</p>}
        {p.state === "service-error" && (
          <div data-testid="password-service-error"><Alert tone="danger" title={t(`${K}.password.errorTitle`)}>{t(`${K}.password.errorText`)}</Alert></div>
        )}
        <Stack gap={12}>
          <PasswordField label={t(`${K}.password.next`)} autoComplete="new-password" value={next} onChange={(ev) => setNext(ev.target.value)} hint={t(`${K}.password.hint`)} error={nextError} disabled={submitting} />
          <PasswordField label={t(`${K}.password.repeat`)} autoComplete="new-password" value={repeat} onChange={(ev) => setRepeat(ev.target.value)} error={repeatError} disabled={submitting} />
        </Stack>
        {!set && (
          <p className={s.passwordNote}>
            <Icon name="info" size={14} />
            <span>{t(`${K}.password.otherSessions`)}</span>
          </p>
        )}
      </Stack>
    </form>
  );
}
