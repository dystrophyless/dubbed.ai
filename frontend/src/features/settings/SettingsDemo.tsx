import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";
import { toast } from "@/components/ui";
import {
  DEMO_ACCOUNT, DEMO_CARDS, DEMO_DEVICES, DEMO_SUMMARIES, MORE_CARDS, SAVED_DEVICE, SAVED_MIC_LABEL, sectionOf,
} from "./mocks";
import type { DeleteDialogState } from "./views/DeleteDialog";
import type { MicPhase } from "./views/MicrophoneSection";
import { CARD_MAX } from "./views/PaymentSection";
import type { PasswordDialogProps, PasswordDialogState } from "./views/PasswordDialog";
import type { CardInfo } from "./views/parts";
import { SettingsView, type SettingsViewState } from "./views/SettingsView";

/*
 * The stateful stand-in for the Settings page (mock data, timers): used by /styleguide/templates/settings and by the 005
 * prototype, so the two cannot drift. Every state of the ui-spec is reachable with ?state=; the page is interactive:
 *   Change / Set a password → validation → submit → toast
 *   Delete account → summary → red button → `signInHref` · Add card → `cardSetupHref` · Test microphone → asking → testing → heard
 */
type FieldErrors = NonNullable<PasswordDialogProps["fieldErrors"]>;
const TYPED = { next: "correct horse", repeat: "correct horse" };

export type SettingsDemoProps = {
  /** the Settings address, e.g. "/settings" */
  base: string;
  /** ?state= */
  state: string;
  /** the section from the address (null = the phone list) */
  sub?: string;
  /** where "Add card" goes (the provider's page) */
  cardSetupHref: string;
  /** where the deleted account lands */
  signInHref: string;
};

export function SettingsDemo({ base, state, sub, cardSetupHref, signInHref }: SettingsDemoProps) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const section = sectionOf(state, sub);
  const timers = useRef<number[]>([]);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);
  const later = (fn: () => void, ms: number) => { timers.current.push(window.setTimeout(fn, ms)); };

  const viewState: SettingsViewState = state === "loading" ? "loading" : state === "error" ? "error" : "ready";

  /* ---------------- profile ---------------- */
  const fileRef = useRef<HTMLInputElement>(null);
  const startName = state === "profile-empty" ? "" : DEMO_ACCOUNT.name;
  const [saved, setSaved] = useState({ name: startName, photo: null as string | null });
  const [draft, setDraft] = useState(() => (state === "profile-changed" || state === "profile-saving" || state === "profile-save-error" ? { name: "Alex M.", photo: DEMO_PHOTO } : saved));
  const [fileError, setFileError] = useState<string | null>(state === "profile-file-error" ? t("tpl.settings.profile.photoTooBig", { size: "7.4" }) : null);
  const [saving, setSaving] = useState(state === "profile-saving");
  const dirty = draft.name.trim() !== saved.name || draft.photo !== saved.photo;
  const pickFile = (f: File | undefined) => {
    if (!f) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(f.type)) { setFileError(t("tpl.settings.profile.photoType")); return; }
    if (f.size > 5 * 1024 * 1024) { setFileError(t("tpl.settings.profile.photoTooBig", { size: (f.size / 1024 / 1024).toFixed(1) })); return; }
    setFileError(null);
    setDraft((x) => ({ ...x, photo: URL.createObjectURL(f) }));
  };
  const saveProfile = () => {
    setSaving(true);
    later(() => {
      setSaving(false);
      setSaved({ name: draft.name.trim(), photo: draft.photo });
      setDraft((x) => ({ ...x, name: x.name.trim() }));
      toast({ tone: "success", title: t("tpl.settings.profile.saved") });
    }, 900);
  };

  /* ---------------- account: password ---------------- */
  const googleOnly = state === "account-google" || state.startsWith("account-set");
  const [hasPassword, setHasPassword] = useState(!googleOnly);
  const setMode = state.startsWith("account-set");
  const pwSeed = (): { open: boolean; mode: "change" | "set"; state: PasswordDialogState; errors?: FieldErrors; typed?: typeof TYPED } => {
    const mode: "change" | "set" = setMode ? "set" : "change";
    const closed = { open: false, mode, state: "idle" as PasswordDialogState };
    if (!state.startsWith("account-password") && !setMode) return closed;
    const kind = state.replace("account-password", "").replace("account-set", "").replace(/^-/, "");
    switch (kind) {
      case "done": return closed;
      case "errors": return { open: true, mode, state: "idle", errors: { next: "short", repeat: "mismatch" }, typed: { next: "secret", repeat: "secret1" } };
      case "submitting": return { open: true, mode, state: "submitting", typed: TYPED };
      case "service-error": return { open: true, mode, state: "service-error", typed: TYPED };
      default: return { open: true, mode, state: "idle" };
    }
  };
  const [pw, setPw] = useState(pwSeed);
  useEffect(() => {
    if (state === "account-password-done") toast({ tone: "success", title: t("features.settings.password.changed") });
    if (state === "account-set-done") toast({ tone: "success", title: t("features.settings.password.set") });
  }, [state, t]);
  const submitPassword = (v: typeof TYPED) => {
    const errors: FieldErrors = {};
    if (!v.next) errors.next = "required"; else if (v.next.length < 8) errors.next = "short";
    if (!v.repeat) errors.repeat = "required"; else if (v.repeat !== v.next) errors.repeat = "mismatch";
    if (Object.keys(errors).length) { setPw((p) => ({ ...p, state: "idle", errors, typed: v })); return; }
    setPw((p) => ({ ...p, state: "submitting", errors: undefined, typed: v }));
    later(() => {
      setPw((p) => ({ ...p, open: false, state: "idle", typed: undefined }));
      setHasPassword(true);
      toast({ tone: "success", title: t(`features.settings.password.${pw.mode === "change" ? "changed" : "set"}`) });
    }, 900);
  };

  /* ---------------- account: delete ---------------- */
  const delSeed = (): { open: boolean; state: DeleteDialogState; preparing: boolean } => {
    if (!state.startsWith("account-delete")) return { open: false, state: "ready", preparing: false };
    const map: Record<string, DeleteDialogState> = {
      "account-delete": "ready", "account-delete-preparing": "ready", "account-delete-loading": "summary-loading", "account-delete-summary-error": "summary-error",
      "account-delete-deleting": "deleting", "account-delete-service-error": "service-error",
    };
    return { open: true, state: map[state] ?? "ready", preparing: state === "account-delete-preparing" };
  };
  const [del, setDel] = useState(delSeed);
  const openDelete = () => {
    setDel((d) => ({ ...d, open: true, state: "summary-loading" }));
    later(() => setDel((d) => ({ ...d, state: "ready" })), 800);
  };
  const confirmDelete = () => {
    setDel((d) => ({ ...d, state: "deleting" }));
    later(() => navigate(signInHref), 1000);
  };

  /* ---------------- payment ---------------- */
  const cardSeed = (): { cards: CardInfo[]; def: string | null } => {
    if (state === "payment-empty" || state === "payment-cancelled" || state === "payment-failed") return { cards: [], def: null };
    if (state === "payment-added") return { cards: [DEMO_CARDS[0]!], def: "c1" };
    if (state === "payment-limit") return { cards: [...DEMO_CARDS, ...MORE_CARDS], def: "c1" };
    return { cards: DEMO_CARDS, def: "c1" };
  };
  const [{ cards, def }, setCards] = useState(cardSeed);
  const [adding, setAdding] = useState(false);
  const [notice, setNotice] = useState<"cancelled" | "failed" | null>(state === "payment-cancelled" ? "cancelled" : state === "payment-failed" ? "failed" : null);
  const [sheet, setSheet] = useState<CardInfo | null>(state === "payment-sheet" ? DEMO_CARDS[1]! : null);
  const [removing, setRemoving] = useState<CardInfo | null>(state === "payment-remove" ? DEMO_CARDS[1]! : state === "payment-remove-default" ? DEMO_CARDS[0]! : null);
  const cardName = (c: CardInfo) => t("tpl.settings.pay.card", { brand: c.brand, last4: c.last4 });
  useEffect(() => {
    if (state === "payment-added") toast({ tone: "success", title: t("tpl.settings.pay.added", { card: "Visa •••• 4242" }) });
  }, [state, t]);
  const ordered = [...cards].sort((a, b) => (a.id === def ? -1 : b.id === def ? 1 : b.added - a.added));
  const nextDefault = (w: CardInfo) => cards.filter((c) => c.id !== w.id && !c.expired).sort((a, b) => b.added - a.added)[0] ?? null;

  /* ---------------- microphone ---------------- */
  const micSeed = (): { phase: MicPhase; known: boolean; deviceId: string; live: boolean } => {
    const known = (p: MicPhase, id = SAVED_DEVICE) => ({ phase: p, known: true, deviceId: id, live: false });
    switch (state) {
      case "microphone-idle-default": return { phase: "idle", known: false, deviceId: "default", live: false };
      case "microphone-devices": case "microphone-sheet": return known("idle");
      case "microphone-saved-missing": return known("idle", "default");
      case "microphone-asking": return { phase: "asking", known: false, deviceId: SAVED_DEVICE, live: false };
      case "microphone-testing": return known("testing");
      case "microphone-heard": return known("heard");
      case "microphone-silent": return known("silent");
      case "microphone-blocked": return { phase: "blocked", known: false, deviceId: SAVED_DEVICE, live: false };
      case "microphone-none": return { phase: "none", known: false, deviceId: SAVED_DEVICE, live: false };
      default: return { phase: "idle", known: false, deviceId: SAVED_DEVICE, live: false };
    }
  };
  const [mic, setMic] = useState(micSeed);
  const [picking, setPicking] = useState(state === "microphone-sheet");
  const [level, setLevel] = useState(0);
  const running = mic.phase === "testing" || mic.phase === "heard" || mic.phase === "silent";
  useEffect(() => {
    if (!running) return;
    let n = 0;
    const id = window.setInterval(() => {
      n += 1;
      setLevel(mic.phase === "silent" ? 0.03 : n % 14 < 9 ? 0.4 + 0.3 * Math.abs(Math.sin(n / 2.3)) : 0.06);
      if (!mic.live) return;
      if (n === 18) setMic((m) => (m.phase === "testing" ? { ...m, phase: "heard" } : m));
      if (n >= 160) { setMic((m) => ({ ...m, phase: "idle", live: false })); setLevel(0); }
    }, 90);
    return () => window.clearInterval(id);
  }, [running, mic.phase, mic.live]);
  const startTest = () => {
    setMic((m) => ({ ...m, phase: "asking" }));
    later(() => setMic((m) => ({ ...m, phase: "testing", known: true, live: true })), 700);
  };
  const chooseDevice = (id: string) => {
    setMic((m) => ({ ...m, deviceId: id }));
    setPicking(false);
    toast({ tone: "success", title: t("features.settings.mic.saved") });
  };

  const main = ordered.find((c) => c.id === def);
  const hints = {
    profile: saved.name || DEMO_ACCOUNT.email,
    account: DEMO_ACCOUNT.email,
    payment: main ? cardName(main) : t("tpl.settings.page.noCards"),
    microphone: DEMO_DEVICES.find((d) => d.value === mic.deviceId)?.label ?? SAVED_MIC_LABEL,
  };

  return (
    <SettingsView
      state={viewState}
      base={base}
      section={section}
      hints={hints}
      identity={{ name: saved.name || DEMO_ACCOUNT.email, photo: saved.photo ?? undefined }}
      onRetry={() => navigate(`${base}/${section ?? "profile"}`)}
      profile={{
        email: DEMO_ACCOUNT.email,
        name: draft.name,
        photo: draft.photo,
        createdAt: DEMO_ACCOUNT.createdAt,
        credits: DEMO_ACCOUNT.credits,
        google: true,
        nameFromGoogle: state === "profile-google",
        dirty, saving, fileError,
        saveError: state === "profile-save-error",
        onName: (name) => setDraft((x) => ({ ...x, name })),
        onChoose: () => fileRef.current?.click(),
        onRemovePhoto: () => { setDraft((x) => ({ ...x, photo: null })); setFileError(null); },
        onDiscard: () => { setDraft(saved); setFileError(null); },
        onSave: saveProfile,
        fileInput: (
          <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" hidden aria-hidden="true" tabIndex={-1} data-testid="photo-input"
            onChange={(e) => { pickFile(e.target.files?.[0]); e.target.value = ""; }} />
        ),
      }}
      account={{
        email: DEMO_ACCOUNT.email,
        google: true,
        hasPassword,
        onOpenPassword: () => setPw({ open: true, mode: hasPassword ? "change" : "set", state: "idle" }),
        onOpenDelete: openDelete,
        password: {
          open: pw.open, mode: pw.mode, state: pw.state, initial: pw.typed, fieldErrors: pw.errors,
          onSubmit: submitPassword,
          onClose: () => setPw((p) => ({ ...p, open: false, state: "idle", errors: undefined, typed: undefined })),
        },
        del: {
          open: del.open, state: del.state, summary: del.preparing ? DEMO_SUMMARIES.preparing : DEMO_SUMMARIES.plain,
          onRetrySummary: openDelete, onConfirm: confirmDelete, onClose: () => setDel((d) => ({ ...d, open: false })),
        },
      }}
      payment={{
        cards: ordered, defaultId: def, max: CARD_MAX, adding, notice, sheet, removing,
        onAdd: () => { setNotice(null); setAdding(true); later(() => navigate(cardSetupHref), 900); },
        onMakeDefault: (c) => { setCards((m) => ({ ...m, def: c.id })); setSheet(null); toast({ tone: "success", title: t("tpl.settings.pay.defaultSet", { card: cardName(c) }) }); },
        onSheet: setSheet,
        onAskRemove: (c) => { setSheet(null); setRemoving(c); },
        onCancelRemove: () => setRemoving(null),
        onConfirmRemove: (c) => {
          const next = c.id === def ? nextDefault(c) : null;
          setCards((m) => ({ cards: m.cards.filter((x) => x.id !== c.id), def: c.id === m.def ? next?.id ?? null : m.def }));
          setRemoving(null);
          toast({ tone: "success", title: t("tpl.settings.pay.removed") });
        },
      }}
      microphone={{
        phase: mic.phase,
        level,
        devices: mic.known ? DEMO_DEVICES : null,
        deviceId: mic.deviceId,
        savedLabel: mic.deviceId === "default" ? null : SAVED_MIC_LABEL,
        missingLabel: state === "microphone-saved-missing" ? SAVED_MIC_LABEL : undefined,
        picking,
        onPicking: setPicking,
        onDevice: chooseDevice,
        onTest: startTest,
        onStop: () => setMic((m) => ({ ...m, phase: "idle", live: false })),
        onRetry: startTest,
      }}
    />
  );
}

/** A small demo portrait (drawn, no real person) for the "photo chosen" states. */
export const DEMO_PHOTO =
  "data:image/svg+xml;utf8," +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#c9c9f2"/><stop offset="1" stop-color="#7f7fe0"/></linearGradient></defs><rect width="64" height="64" fill="url(#g)"/><circle cx="32" cy="26" r="11" fill="#f4f4fb"/><path d="M12 64c2-13 10-20 20-20s18 7 20 20z" fill="#f4f4fb"/></svg>`,
  );
