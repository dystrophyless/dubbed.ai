import { useEffect, useRef, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { Icon, type IconName } from "@/components/icons";
import { Container } from "@/components/layout";
import { BackLink, Card, IconTile, PageHeader, SkeletonText, usePhone } from "@/components/ui";
import s from "./settings.module.css";

/*
 * Settings pieces shared by the 005 views and the /styleguide/templates/settings reference (one source, no copy):
 * the section frame (tray + phone index), the panel, the tappable row, the meta line, the card visual and the loading shape.
 * Shared copy lives under `tpl.settings.*` (approved with the template); feature copy under `features.settings.*`.
 */
export const K = "features.settings" as const;

export type SectionId = "profile" | "account" | "payment" | "microphone";
export const SECTION_IDS: SectionId[] = ["profile", "account", "payment", "microphone"];
export const SECTION_ICON: Record<SectionId, IconName> = { profile: "user", account: "password", payment: "purchase", microphone: "record" };

export const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("");

export type SectionLink = { id: SectionId; label: string; hint: string; icon: IconName; to: string };

/** The four sections with their one-line hints ("Visa •••• 4242", the email…) and addresses under `base`. */
export function useSections(base: string, hints: Record<SectionId, string>): SectionLink[] {
  const { t } = useTranslation();
  const label: Record<SectionId, string> = {
    profile: t("tpl.settings.profile.title"), account: t("tpl.settings.account"), payment: t("tpl.settings.pay.title"), microphone: t("tpl.settings.microphone"),
  };
  return SECTION_IDS.map((id) => ({ id, label: label[id], hint: hints[id], icon: SECTION_ICON[id], to: `${base}/${id}` }));
}

export function useSectionHeader(shown: SectionId) {
  const { t } = useTranslation();
  return {
    profile: { title: t("tpl.settings.profile.title"), description: t("tpl.settings.profile.text") },
    account: { title: t("tpl.settings.account"), description: t("tpl.settings.accountSectionText") },
    payment: { title: t("tpl.settings.pay.title"), description: t("tpl.settings.pay.text") },
    microphone: { title: t("tpl.settings.microphone"), description: t("tpl.settings.micSectionText") },
  }[shown];
}

/* ---------------- frame (content of the ordinary shell) ---------------- */
export function SettingsFrame({
  base, current, sections, header, identity, indexStatus, children,
}: {
  /** the Settings address ("/settings"): the phone list lives here, sections under it */
  base: string;
  /** null = the phone list (desktop shows Profile) */
  current: SectionId | null;
  sections: SectionLink[];
  header: { title: ReactNode; description: ReactNode };
  /** the name and photo of the identity row on the phone list */
  identity: { name: string; photo?: string };
  indexStatus?: ReactNode;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const phone = usePhone();
  const shown = current ?? "profile";
  const head = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!phone) return;
    window.scrollTo(0, 0);
    if (current) head.current?.querySelector<HTMLElement>("h1")?.focus();
  }, [current, phone]);
  return (
    <Container>
      <div className={s.page} data-view={current ? "section" : "index"} data-testid="settings-page">
        <div className={s.top}><PageHeader title={t("tpl.settings.title")} /></div>
        {indexStatus ? <div className={s.index}>{indexStatus}</div> : <PhoneIndex sections={sections} identity={identity} />}
        <div className={s.grid}>
          <div className={s.aside}>
            <nav aria-label={t("tpl.settings.sections")} data-testid="section-nav">
              <ul className={s.tray}>
                {sections.map((x) => (
                  <li key={x.id}>
                    <Link to={x.to} className={s.navLink} aria-current={x.id === shown ? "page" : undefined} data-testid={`section-nav-${x.id}`}>
                      <IconTile icon={x.icon} tone={x.id === shown ? "accent" : "neutral"} />
                      <span className={s.navText}>
                        <span className={s.navLabel}>{x.label}</span>
                        <span className={s.navHint}>{x.hint}</span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
          </div>
          <section className={s.main} aria-labelledby="section-title" data-testid={`section-${shown}`}>
            <div ref={head} className={s.head}>
              <span className={s.back}><BackLink to={base}>{t("tpl.settings.title")}</BackLink></span>
              {phone
                ? <h1 id="section-title" tabIndex={-1} className={s.title}>{header.title}</h1>
                : <h2 id="section-title" className={s.title}>{header.title}</h2>}
              <p className={s.lede}>{header.description}</p>
            </div>
            {children}
          </section>
        </div>
      </div>
    </Container>
  );
}

/** Phones, /settings: the identity card leads to Profile; the other sections are one card of rows. */
function PhoneIndex({ sections, identity }: { sections: SectionLink[]; identity: { name: string; photo?: string } }) {
  const { t } = useTranslation();
  const [profile, ...rest] = sections;
  return (
    <nav aria-label={t("tpl.settings.sections")} className={s.index} data-testid="section-list">
      <Link to={profile!.to} className={s.indexIdentity} data-testid="section-row-profile">
        <span className={s.indexAvatar} aria-hidden="true">{identity.photo ? <img src={identity.photo} alt="" /> : initials(identity.name)}</span>
        <span className={s.navText}>
          <span className={s.indexName}>{identity.name}</span>
          <span className={s.navHint}>{t("tpl.settings.page.indexProfile")}</span>
        </span>
        <Icon name="next" />
      </Link>
      <ul className={s.indexList}>
        {rest.map((x) => (
          <li key={x.id}>
            <Link to={x.to} className={s.indexRow} data-testid={`section-row-${x.id}`}>
              <IconTile icon={x.icon} tone="accent" />
              <span className={s.navText}>
                <span className={s.navLabel}>{x.label}</span>
                <span className={s.navHint}>{x.hint}</span>
              </span>
              <Icon name="next" />
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** A heading one level under the section title: h3 under the desktop h2, h2 under a phone screen's h1. */
export function SubHeading({ className, id, children }: { className: string; id?: string; children: ReactNode }) {
  const phone = usePhone();
  const H = phone ? "h2" : "h3";
  return <H className={className} id={id}>{children}</H>;
}

/** A panel: Card + optional head (title · action) — the one panel shape on every section. */
export function Panel({ title, action, children, footer, tone, testId }: {
  title?: string; action?: ReactNode; children: ReactNode; footer?: ReactNode; tone?: "danger"; testId?: string;
}) {
  return (
    <Card padding="none" data-testid={testId}>
      <div className={s.panel} data-tone={tone}>
        {title && (
          <div className={s.panelHead}>
            <SubHeading className={s.panelTitle}>{title}</SubHeading>
            {action}
          </div>
        )}
        {children}
      </div>
      {footer && <div className={s.panelFoot}>{footer}</div>}
    </Card>
  );
}

export type RowTap = {
  onClick: () => void;
  /** a short current value shown before the chevron ("Set", the device) */
  value?: ReactNode;
  /** a status tag kept on the tappable row ("Expired") */
  tag?: ReactNode;
  /** hide the muted line on the tappable row when `value` already says it */
  hideMeta?: boolean;
  tone?: "danger";
  testId?: string;
};

/**
 * A row inside a panel: visual · title + meta · trailing (tag / action).
 * `tap`: in a narrow panel (< 560px — phones) the row turns into ONE button, iOS-Settings style — visual, title (+ meta),
 * value, chevron — and the trailing control disappears; it opens the same dialog (as a sheet). Wide panels keep the
 * trailing control. Exactly one of the two forms is visible, so a row never has two interactive elements.
 * `phoneOnly`: a row that exists only in the tappable form (its wide form is a form row elsewhere in the panel).
 */
export function Row({ visual, title, meta, trailing, testId, tap, phoneOnly }: {
  visual: ReactNode; title: ReactNode; meta?: ReactNode; trailing?: ReactNode; testId?: string; tap?: RowTap; phoneOnly?: boolean;
}) {
  return (
    <li className={s.row} data-testid={testId} data-tap={tap ? "" : undefined} data-phone-only={phoneOnly ? "" : undefined}>
      {!phoneOnly && (
        <div className={s.rowWide}>
          {visual}
          <span className={s.rowText}>
            <span className={s.rowTitle}>{title}</span>
            {meta && <span className={s.rowMeta}>{meta}</span>}
          </span>
          {trailing && <span className={s.rowEnd}>{trailing}</span>}
        </div>
      )}
      {tap && (
        <button type="button" className={s.rowTap} data-tone={tap.tone} onClick={tap.onClick} data-testid={tap.testId}>
          {visual}
          <span className={s.rowText}>
            <span className={s.rowTitle}>{title}</span>
            {meta && !tap.hideMeta && <span className={s.rowMeta}>{meta}</span>}
          </span>
          {tap.tag}
          {tap.value && <span className={s.rowValue}>{tap.value}</span>}
          <span className={s.chevron} aria-hidden="true"><Icon name="next" /></span>
        </button>
      )}
    </li>
  );
}

/** The quiet meta line of a summary: icon + text items, one style. */
export function MetaLine({ items }: { items: { icon: ReactNode; text: ReactNode; strong?: boolean; tone?: "success" }[] }) {
  return (
    <ul className={s.meta}>
      {items.map((x, i) => (
        <li key={i} data-strong={x.strong ? "" : undefined} data-tone={x.tone}>{x.icon}{x.text}</li>
      ))}
    </ul>
  );
}

/* ---------------- loading in the section's shape ---------------- */
export function LoadingSection() {
  return (
    <>
      <Card padding="none" aria-busy>
        <div className={s.skeletonHero}>
          <span className={s.skeletonVisual} />
          <div className={s.skeletonLines}>
            <SkeletonText size="lg" width={220} />
            <SkeletonText width={280} />
            <SkeletonText size="sm" width={160} />
          </div>
        </div>
      </Card>
      <Card padding="none" aria-busy>
        <div className={s.panel}>
          {[200, 160].map((w) => (
            <div key={w} className={s.skeletonRow}><span className={s.skeletonTile} /><div className={s.skeletonLines}><SkeletonText width={w} /><SkeletonText size="sm" width={w - 60} /></div></div>
          ))}
        </div>
      </Card>
    </>
  );
}

/* ---------------- card drawings (no official logos: a wordmark and two discs) ---------------- */
export type CardBrandName = "Visa" | "Mastercard";
export type CardInfo = { id: string; brand: CardBrandName; last4: string; exp: string; expired?: boolean; added: number };

export function BrandMark({ brand, size = "lg" }: { brand: CardBrandName; size?: "lg" | "sm" }) {
  return brand === "Visa"
    ? <span className={s.visa} data-size={size}>VISA</span>
    : <span className={s.mc} data-size={size}><span /><span /></span>;
}

export function CardVisual({ c, label }: { c: CardInfo; label: string }) {
  const { t } = useTranslation();
  return (
    <div className={s.cardVisual} role="img" aria-label={label} data-testid="card-visual">
      <div className={s.cardTop}>
        <span className={s.chip} />
        <BrandMark brand={c.brand} />
      </div>
      <span className={s.cardNumber}><span>••••&nbsp;&nbsp;••••&nbsp;&nbsp;••••&nbsp;&nbsp;</span>{c.last4}</span>
      <div className={s.cardBottom}>
        <span className={s.cardEyebrow}>{t("tpl.settings.page.validThru")}</span>
        <span className={s.cardExp}>{c.exp}</span>
      </div>
    </div>
  );
}

export function CardGlyph({ c }: { c: CardInfo }) {
  return <span className={s.glyph} data-brand={c.brand} data-expired={c.expired ? "" : undefined} aria-hidden="true"><BrandMark brand={c.brand} size="sm" /></span>;
}

export { s as settingsStyles };
