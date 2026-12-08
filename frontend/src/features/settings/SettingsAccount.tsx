import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { toast } from "@/components/ui";
import { useAlive } from "@/features/auth/use-alive";
import { qk, useAccountSummary, useDeleteAccount, useSavePassword, type Session } from "@/services";
import { isPassword } from "@/services/rules/auth";
import { AccountSection } from "./views/AccountSection";
import type { DeleteDialogState } from "./views/DeleteDialog";
import type { PasswordDialogProps, PasswordDialogState } from "./views/PasswordDialog";

export function SettingsAccount({ account }: { account: Session }) {
  const { t } = useTranslation();
  const client = useQueryClient();
  const save = useSavePassword(account.accountId);
  const alive = useAlive();
  const busy = useRef(false);
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<PasswordDialogState>("idle");
  const [errors, setErrors] = useState<PasswordDialogProps["fieldErrors"]>();
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteError, setDeleteError] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const deletionPending = useRef(false);
  const summary = useAccountSummary(account.accountId, deleteOpen);
  const remove = useDeleteAccount(account.accountId);

  async function submit({ next, repeat }: Parameters<PasswordDialogProps["onSubmit"]>[0]) {
    if (!open || busy.current) return;
    const fieldErrors: NonNullable<PasswordDialogProps["fieldErrors"]> = {};
    if (!next) fieldErrors.next = "required";
    else if (!isPassword(next)) fieldErrors.next = "short";
    if (!repeat) fieldErrors.repeat = "required";
    else if (next !== repeat) fieldErrors.repeat = "mismatch";
    setErrors(fieldErrors);
    if (fieldErrors.next || fieldErrors.repeat) { setState("idle"); return; }

    busy.current = true;
    setState("submitting");
    const changing = account.hasPassword;
    try {
      const result = await save.mutateAsync({ next, mode: changing ? "change" : "set" });
      if (!alive.current) return;
      const current = client.getQueryData<Session | null>(qk.session);
      if (current?.accountId !== account.accountId) return;
      if (!result.ok) {
        setState("service-error");
        if (result.error === "already-set" || result.error === "no-password") {
          void client.invalidateQueries({ queryKey: qk.session });
        }
        return;
      }
      if (result.value.accountId !== account.accountId) { setState("service-error"); return; }
      client.setQueryData(qk.session, result.value);
      setOpen(false);
      toast({ tone: "success", title: t(`features.settings.password.${changing ? "changed" : "set"}`) });
    } catch {
      if (alive.current) setState("service-error");
    } finally {
      busy.current = false;
      save.reset();
    }
  }

  function openPassword() {
    setErrors(undefined);
    setState("idle");
    setOpen(true);
  }

  async function confirmDeletion() {
    if (!deleteOpen || deletionPending.current || summary.isError || !summary.data?.ok ||
      client.isFetching({ queryKey: qk.accountSummary(account.accountId), exact: true })) return;
    deletionPending.current = true;
    setDeleteError(false);
    setDeleting(true);
    let confirmed = false;
    try {
      const result = await remove.mutateAsync();
      confirmed = result.ok;
    } catch {
      // The dialog stays open for a retry if the service could not confirm the deletion.
    } finally {
      if (!confirmed) {
        deletionPending.current = false;
        if (alive.current) { setDeleting(false); setDeleteError(true); }
      }
    }
  }

  const deletionState: DeleteDialogState = deleting ? "deleting"
    : summary.isFetching || summary.isPending ? "summary-loading"
    : summary.isError || !summary.data?.ok ? "summary-error"
    : deleteError ? "service-error" : "ready";

  return (
    <AccountSection
      email={account.email}
      google={account.googleName !== null}
      hasPassword={account.hasPassword}
      onOpenPassword={openPassword}
      password={{
        open, mode: account.hasPassword ? "change" : "set", state, fieldErrors: errors, onSubmit: submit,
        onClose: () => { if (!busy.current) setOpen(false); },
      }}
      onOpenDelete={() => { setDeleteError(false); setDeleteOpen(true); }}
      del={{
        open: deleteOpen, state: deletionState, summary: summary.data?.ok ? summary.data.value : undefined,
        onConfirm: confirmDeletion, onRetrySummary: () => void summary.refetch(),
        onClose: () => { if (!deletionPending.current) setDeleteOpen(false); },
      }}
    />
  );
}
