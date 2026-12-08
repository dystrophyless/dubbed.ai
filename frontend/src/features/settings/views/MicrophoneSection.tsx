import type { CSSProperties } from "react";
import { useTranslation } from "react-i18next";
import { Icon } from "@/components/icons";
import { LevelMeter } from "@/components/media";
import { Alert, Button, Card, Dialog, IconTile, RadioGroup, Select, Tag } from "@/components/ui";
import { K, Panel, Row, settingsStyles as s } from "./parts";

export type MicPhase = "idle" | "asking" | "testing" | "heard" | "silent" | "blocked" | "none";

export type MicrophoneSectionProps = {
  phase: MicPhase;
  /** live level 0..1 (only while the test runs) */
  level: number;
  /** null until the browser has given the device list: opening Settings never asks for permission */
  devices: { value: string; label: string }[] | null;
  deviceId: string;
  /** the name saved for this account in this browser (shown before the list is known); null = the default microphone */
  savedLabel: string | null;
  /** the saved device is not connected: its name; the default one is used */
  missingLabel?: string;
  /** the device sheet (phones) is open */
  picking: boolean;
  onPicking: (open: boolean) => void;
  onDevice: (id: string) => void;
  onTest: () => void;
  onStop: () => void;
  onRetry: () => void;
  onRetrySave?: () => void;
};

/*
 * Microphone: SUMMARY = a stage with a live halo (decorative; the thin LevelMeter is the measurement), the device name,
 * one status and ONE primary "Test microphone" (→ "Stop test"). Blocked / none: the summary turns into the how-to with
 * "Try again". CONTENT: the device Select (a tappable row + sheet on phones) and the headphones tip.
 */
export function MicrophoneSection(p: MicrophoneSectionProps) {
  const { t } = useTranslation();
  const blocked = p.phase === "blocked";
  const none = p.phase === "none";
  const failed = blocked || none;
  const running = p.phase === "testing" || p.phase === "heard" || p.phase === "silent";
  const lvl = running ? p.level : 0;
  const several = (p.devices?.length ?? 0) > 1;
  const deviceName = p.devices?.find((d) => d.value === p.deviceId)?.label ?? p.savedLabel ?? t(`${K}.mic.defaultName`);
  const saveError = p.onRetrySave && (
    <div data-testid="mic-save-error">
      <Alert tone="danger" title={t(`${K}.mic.saveError`)}
        action={<Button variant="secondary" size="sm" onClick={p.onRetrySave}>{t("kit.retry")}</Button>}
      />
    </div>
  );

  const status = blocked ? <Tag tone="danger" size="sm" dot>{t(`${K}.mic.blockedTitle`)}</Tag>
    : none ? <Tag tone="warning" size="sm" dot>{t(`${K}.mic.noneTitle`)}</Tag>
    : p.phase === "heard" ? <Tag tone="success" size="sm" icon={<Icon name="success" size={14} />} data-testid="mic-heard">{t("tpl.auth.micHeard")}</Tag>
    : p.phase === "silent" ? <span className={s.footNote}><Icon name="waveform" size={14} />{t(`${K}.mic.silentTitle`)}</span>
    : p.phase === "asking" ? <span className={s.footNote}><Icon name="info" size={14} />{t(`${K}.mic.asking`)}</span>
    : p.phase === "testing" ? <span className={s.footNote}><Icon name="waveform" size={14} />{t("tpl.auth.micSay")}</span>
    : <span className={s.footNote}><Icon name="info" size={14} />{t("tpl.settings.page.micIdle")}</span>;

  return (
    <div className={s.stack} data-testid="settings-microphone" data-phase={p.phase}>
      {p.missingLabel && (
        <div data-testid="mic-missing"><Alert tone="info">{t(`${K}.mic.missing`, { name: p.missingLabel })}</Alert></div>
      )}
      <Card padding="none" data-testid="mic-summary">
        <div className={s.micSummary}>
          <div className={s.stage} data-live={running ? "" : undefined} aria-hidden="true">
            <span className={s.halo} style={{ "--lvl": lvl } as CSSProperties} data-blocked={failed ? "" : undefined}>
              <Icon name={failed ? "micOff" : "record"} size={24} />
            </span>
          </div>
          <div className={s.micText}>
            <div className={s.summaryText}>
              <span className={s.summaryLabel}>{t("tpl.settings.page.recordingWith")}</span>
              <p className={s.summaryValue} data-testid="mic-device">{deviceName}</p>
            </div>
            {failed ? (
              <>
                <span role="status">{status}</span>
                <div data-testid={blocked ? "mic-blocked" : "mic-none"}>
                  <Alert
                    tone={blocked ? "danger" : "warning"}
                    title={blocked ? t(`${K}.mic.blockedText`) : t(`${K}.mic.noneText`)}
                    action={<Button variant="secondary" size="sm" icon={<Icon name="retry" size={14} />} onClick={p.onRetry} data-testid="mic-retry">{t("kit.retry")}</Button>}
                  >
                    {blocked && (
                      <ol className={s.steps} data-testid="mic-how-to">
                        <li>{t(`${K}.mic.step1`)}</li>
                        <li>{t(`${K}.mic.step2`)}</li>
                        <li>{t(`${K}.mic.step3`)}</li>
                      </ol>
                    )}
                  </Alert>
                </div>
              </>
            ) : (
              <>
                <div className={s.meter}><LevelMeter level={lvl} label={t(`${K}.mic.level`)} /></div>
                <div className={s.micAction}>
                  {running
                    ? <Button variant="secondary" icon={<Icon name="stop" />} onClick={p.onStop} data-testid="mic-stop">{t("tpl.settings.micStop")}</Button>
                    : <Button icon={<Icon name="record" />} loading={p.phase === "asking"} onClick={p.phase === "asking" ? undefined : p.onTest} data-testid="mic-test">{t("tpl.settings.micTest")}</Button>}
                  <span role="status">{status}</span>
                </div>
                {p.phase === "silent" && (
                  <div data-testid="mic-silent"><Alert tone="info" title={t(`${K}.mic.silentTitle`)}>{t(`${K}.mic.${several ? "silentText" : "silentTextOne"}`)}</Alert></div>
                )}
              </>
            )}
          </div>
        </div>
      </Card>

      <Panel title={t("tpl.settings.page.input")}>
        {p.devices ? (
          <>
            <div className={s.formRow} data-phone-tap="">
              <div className={s.formLabel}>
                <span className={s.rowTitle}>{t("tpl.settings.microphone")}</span>
                <span className={s.rowMeta}>{t("tpl.settings.page.micText")}</span>
              </div>
              <Select label={t("tpl.settings.microphone")} hideLabel value={p.deviceId} disabled={blocked} onChange={p.onDevice} options={p.devices} />
            </div>
            {!p.picking && saveError}
            <ul className={s.rows}>
              {!blocked && (
                <Row phoneOnly visual={<IconTile icon="record" tone="accent" />} title={t("tpl.settings.microphone")}
                  tap={{ onClick: () => p.onPicking(true), value: deviceName, testId: "mic-device-row" }} />
              )}
              <HeadphonesRow />
            </ul>
          </>
        ) : (
          <ul className={s.rows}>
            <Row visual={<IconTile icon="record" tone="accent" />} title={t("tpl.settings.microphone")} meta={failed ? t("tpl.settings.page.micText") : t(`${K}.mic.idle`)} testId="mic-device-row" />
            <HeadphonesRow />
          </ul>
        )}
      </Panel>

      <Dialog sheet open={p.picking && p.devices !== null} onClose={() => p.onPicking(false)} title={t("tpl.settings.microphone")} data-testid="mic-device-sheet">
        {saveError}
        {p.devices && (
          <RadioGroup legend={t("tpl.settings.page.micChoose")} value={p.deviceId} onChange={p.onDevice} options={p.devices} />
        )}
        <p className={s.footNote}><Icon name="headphones" size={14} />{t("tpl.settings.page.headphonesText")}</p>
      </Dialog>
    </div>
  );
}

function HeadphonesRow() {
  const { t } = useTranslation();
  return (
    <Row
      visual={<IconTile icon="headphones" tone="success" />}
      title={t("tpl.settings.page.headphones")}
      meta={t("tpl.settings.page.headphonesText")}
      trailing={<Tag tone="success" size="sm">{t("tpl.settings.page.recommended")}</Tag>}
    />
  );
}
