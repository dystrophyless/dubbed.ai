import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Icon } from "@/components/icons";
import { Alert, Avatar, Button, Card, TextField } from "@/components/ui";
import { MetaLine, Panel, settingsStyles as s } from "./parts";

export type ProfileSectionProps = {
  email: string;
  /** the name in the field (draft); empty = the account menu shows the email */
  name: string;
  /** the photo shown (draft): an object URL / data URL, or null for initials */
  photo: string | null;
  /** the account's createdAt (epoch ms): "Member since" */
  createdAt: number;
  credits: number;
  google: boolean;
  /** the name was taken from Google: says changing it here does not change Google */
  nameFromGoogle?: boolean;
  dirty: boolean;
  saving: boolean;
  /** the reason a chosen file was refused (type / size) */
  fileError: string | null;
  /** the last save failed: nothing changed, typed values kept */
  saveError?: boolean;
  onName: (v: string) => void;
  onChoose: () => void;
  onRemovePhoto: () => void;
  onDiscard: () => void;
  onSave: () => void;
  /** the hidden file input (the page owns it: type / size / crop checks) */
  fileInput: ReactNode;
};

/* Profile: identity summary (photo actions live on the photo) + details form with the Unsaved changes footer. */
export function ProfileSection(p: ProfileSectionProps) {
  const { t, i18n } = useTranslation();
  const fmt = new Intl.NumberFormat(i18n.resolvedLanguage);
  const since = new Intl.DateTimeFormat(i18n.resolvedLanguage, { day: "numeric", month: "long", year: "numeric" }).format(new Date(p.createdAt));
  const shownName = p.name.trim() || p.email;
  return (
    <form className={s.stack} onSubmit={(e) => { e.preventDefault(); if (p.dirty && !p.saving) p.onSave(); }} data-testid="settings-profile">
      {p.saveError && (
        <div data-testid="profile-save-error"><Alert tone="danger" title={t("tpl.settings.profile.saveErrorTitle")}>{t("tpl.settings.profile.saveErrorText")}</Alert></div>
      )}
      <Card padding="none" data-testid="profile-identity">
        <div className={s.cover} aria-hidden="true" />
        <div className={s.identity}>
          <span className={s.avatarRing}><Avatar name={shownName} src={p.photo ?? undefined} size={80} tone="accent" /></span>
          <div className={s.identityText}>
            <p className={s.identityName}>{shownName}</p>
            <p className={s.identityEmail}>{p.email}</p>
          </div>
          <div className={s.identityActions}>
            <Button variant="secondary" icon={<Icon name="upload" />} disabled={p.saving} onClick={p.onChoose} data-testid="photo-upload">
              {p.photo ? t("tpl.settings.profile.replace") : t("tpl.settings.profile.upload")}
            </Button>
            {p.photo && <Button variant="ghost" disabled={p.saving} onClick={p.onRemovePhoto} data-testid="photo-remove">{t("tpl.settings.profile.remove")}</Button>}
          </div>
          {p.fileInput}
        </div>
        <div className={s.identityFoot}>
          <MetaLine
            items={[
              { icon: <Icon name="credits" size={14} />, text: `${fmt.format(p.credits)} ${t("shell.creditsUnit", { count: p.credits })}`, strong: true },
              { icon: <Icon name="duration" size={14} />, text: t("tpl.settings.page.memberSince", { date: since }) },
              ...(p.google ? [{ icon: <img className={s.googleMark} src="/brand/google.svg" alt="" />, text: t("tpl.settings.page.googleLinked") }] : []),
            ]}
          />
          {p.fileError
            ? <span className={s.error} role="alert" data-testid="photo-error"><Icon name="error" size={14} />{p.fileError}</span>
            : <span className={s.footNote}>{t("tpl.settings.profile.photoHint")}</span>}
        </div>
      </Card>

      <Panel
        title={t("tpl.settings.page.details")}
        footer={
          <>
            {p.dirty
              ? <span className={s.unsaved}><span className={s.dot} aria-hidden="true" />{t("tpl.settings.page.unsaved")}</span>
              : <span className={s.footNote}><Icon name="check" size={14} />{t("tpl.settings.page.noChanges")}</span>}
            {p.dirty && (
              <span className={s.footActions}>
                <Button variant="ghost" disabled={p.saving} onClick={p.onDiscard} data-testid="profile-discard">{t("tpl.settings.page.discard")}</Button>
                <Button type="submit" loading={p.saving} data-testid="profile-save">{p.saving ? t("tpl.settings.profile.saving") : t("tpl.settings.page.saveChanges")}</Button>
              </span>
            )}
          </>
        }
      >
        <div className={s.formRow}>
          <div className={s.formLabel}>
            <label id="profile-name-label" htmlFor="profile-name" className={s.rowTitle}>{t("tpl.settings.profile.name")}</label>
            <span className={s.rowMeta}>{t("tpl.settings.page.nameText")}</span>
          </div>
          <TextField id="profile-name" aria-labelledby="profile-name-label" className={s.profileName} label={t("tpl.settings.profile.name")} hideLabel value={p.name} maxLength={40} autoComplete="name"
            placeholder={p.email} disabled={p.saving} onChange={(e) => p.onName(e.target.value)}
            hint={p.nameFromGoogle ? t("tpl.settings.profile.nameHintGoogle") : undefined} />
        </div>
      </Panel>
    </form>
  );
}
