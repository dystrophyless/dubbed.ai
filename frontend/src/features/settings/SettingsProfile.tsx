import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Alert, Button, Card, toast } from "@/components/ui";
import { useAlive } from "@/features/auth/use-alive";
import { qk, useAccount, useObjectUrl, useProfilePhoto, useSaveProfile, useServices, type Session } from "@/services";
import { normalizeProfileName, validateProfilePhoto } from "@/services/rules/profile";
import { cropProfilePhoto } from "./profile-image";
import { ProfileSection } from "./views/ProfileSection";
import { LoadingSection } from "./views/parts";

export function SettingsProfile({ account }: { account: Session }) {
  const { t } = useTranslation();
  const client = useQueryClient();
  const services = useServices();
  const credits = useAccount();
  const photo = useProfilePhoto(account);
  const save = useSaveProfile(account.accountId);
  const alive = useAlive();
  const input = useRef<HTMLInputElement>(null);
  const busy = useRef(false);
  const revision = useRef(0);
  const [draftName, setDraftName] = useState<string | null>(null);
  const [draftPhoto, setDraftPhoto] = useState<Blob | null | undefined>(undefined);
  const [processing, setProcessing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState(false);
  const savedName = account.displayName ?? "";
  const name = draftName ?? savedName;
  const selectedPhoto = draftPhoto === undefined ? photo.blob : draftPhoto;
  const preview = useObjectUrl(selectedPhoto);
  const dirty = name !== savedName || (draftPhoto !== undefined && (draftPhoto !== null || account.hasPhoto));
  const live = () => alive.current && client.getQueryData<Session | null>(qk.session)?.accountId === account.accountId;

  function discard() {
    if (busy.current) return;
    revision.current += 1;
    setDraftName(null); setDraftPhoto(undefined); setFileError(null); setSaveError(false);
  }
  async function choose(file: File | undefined) {
    if (!file || busy.current) return;
    const token = ++revision.current;
    const valid = validateProfilePhoto(file);
    if (!valid.ok) {
      setFileError(valid.error === "type" ? t("tpl.settings.profile.photoType")
        : t("tpl.settings.profile.photoTooBig", { size: (file.size / 1024 / 1024).toFixed(1) }));
      return;
    }
    busy.current = true; setProcessing(true); setFileError(null);
    try {
      const cropped = await cropProfilePhoto(file);
      const current = await services.auth.session();
      if (!live() || revision.current !== token || current?.accountId !== account.accountId || current.stage !== "active") return;
      setDraftPhoto(cropped); setSaveError(false);
    } catch {
      if (live() && revision.current === token) setFileError(t("tpl.settings.profile.photoDecode"));
    } finally { busy.current = false; if (live()) setProcessing(false); }
  }
  async function submit() {
    if (busy.current || !dirty) return;
    if (!normalizeProfileName(name).ok) { setSaveError(true); return; }
    busy.current = true; setSaving(true); setSaveError(false);
    try {
      const result = await save.mutateAsync({ name, ...(draftPhoto !== undefined ? { photo: draftPhoto } : {}) });
      if (!live()) return;
      if (!result.ok) { setSaveError(true); return; }
      if (result.value.accountId !== account.accountId) { setSaveError(true); return; }
      client.setQueryData(qk.session, result.value);
      if (draftPhoto !== undefined) client.setQueryData(qk.profilePhoto(account.accountId), draftPhoto);
      else if (result.value.hasPhoto) void client.invalidateQueries({ queryKey: qk.profilePhoto(account.accountId) });
      setDraftName(null); setDraftPhoto(undefined); setFileError(null);
      toast({ tone: "success", title: t("tpl.settings.profile.saved") });
    } catch { if (live()) setSaveError(true); }
    finally { busy.current = false; if (live()) { setSaving(false); save.reset(); } }
  }
  const readingPhoto = account.hasPhoto && photo.isPending;
  const failedPhoto = account.hasPhoto && photo.isError;
  if (credits.isPending || readingPhoto) return <LoadingSection />;
  if (credits.isError || failedPhoto) return <Card data-testid="settings-error"><Alert tone="danger" title={t("tpl.settings.errorTitle")}
    action={<Button onClick={() => { void credits.refetch(); if (account.hasPhoto) void photo.refetch(); }}>{t("kit.retry")}</Button>}>{t("features.settings.errorText")}</Alert></Card>;
  return <ProfileSection email={account.email} name={name} photo={preview} createdAt={account.createdAt}
    credits={credits.data?.balance ?? 0} google={account.googleName !== null}
    nameFromGoogle={account.googleName !== null && savedName === account.googleName}
    dirty={dirty} saving={saving || processing} fileError={fileError} saveError={saveError}
    onName={(v) => { if (!busy.current) { setDraftName(v); setSaveError(false); } }}
    onChoose={() => { if (!busy.current) input.current?.click(); }}
    onRemovePhoto={() => { if (!busy.current) { revision.current += 1; setDraftPhoto(null); setFileError(null); setSaveError(false); } }}
    onDiscard={discard} onSave={() => void submit()}
    fileInput={<input ref={input} hidden type="file" accept="image/jpeg,image/png,image/webp" data-testid="photo-input"
      disabled={saving || processing} onChange={(event) => {
        const file = event.target.files?.[0]; event.target.value = ""; void choose(file);
      }} />} />;
}
