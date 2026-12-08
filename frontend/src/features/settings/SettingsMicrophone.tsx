import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "@/components/ui";
import { MicrophoneError } from "@/services/media/browser-media";
import { openMicCheck } from "@/services/media/mic-check";
import { saveMicrophone, type MicChoice } from "@/services/media/mic-preference";
import { MicrophoneSection, type MicPhase } from "./views/MicrophoneSection";

type Check = Awaited<ReturnType<typeof openMicCheck>>;
type Test = { abort: AbortController; check?: Check; timer?: number };

function endTest(current: { current: Test | null }) {
  const test = current.current;
  if (!test) return;
  current.current = null;
  window.clearTimeout(test.timer);
  test.check?.stop();
  test.abort.abort();
}

export function SettingsMicrophone({ accountId, choice, onChoice }: {
  accountId: string;
  choice: MicChoice | null;
  onChoice: (choice: MicChoice) => void;
}) {
  const { t } = useTranslation();
  const [phase, setPhase] = useState<MicPhase>("idle");
  const [level, setLevel] = useState(0);
  const [inputs, setInputs] = useState<MediaDeviceInfo[] | null>(null);
  const [actualId, setActualId] = useState("");
  const [picking, setPicking] = useState(false);
  const [failedDevice, setFailedDevice] = useState<string | null>(null);
  const current = useRef<Test | null>(null);
  useLayoutEffect(() => () => endTest(current), []);

  // The saved device changed (here or in another tab): a running test moves to the new device.
  const savedDevice = choice?.deviceId;
  const testedDevice = useRef(savedDevice);
  useEffect(() => {
    if (testedDevice.current === savedDevice) return;
    testedDevice.current = savedDevice;
    if (current.current) {
      stop();
      start(savedDevice);
    }
  });

  const knowsInputs = inputs !== null;
  useEffect(() => {
    if (!knowsInputs) return;
    const media = navigator.mediaDevices;
    let revision = 0;
    const refresh = () => {
      const started = ++revision;
      void media.enumerateDevices().then((devices) => {
        if (started === revision) setInputs(devices.filter((device) => device.kind === "audioinput"));
      }).catch(() => undefined);
    };
    media.addEventListener("devicechange", refresh);
    return () => {
      revision++;
      media.removeEventListener("devicechange", refresh);
    };
  }, [knowsInputs]);

  function stop(phase: MicPhase = "idle") {
    endTest(current);
    setLevel(0);
    setPhase(phase);
  }

  function start(deviceId = choice?.deviceId) {
    if (current.current) return;
    const test: Test = { abort: new AbortController() };
    current.current = test;
    setPhase("asking");
    setLevel(0);
    void openMicCheck(deviceId, {
      signal: test.abort.signal,
      onAcquired: () => { test.timer = window.setTimeout(() => stop(), 15_000); },
    }).then((check) => {
      if (current.current !== test) { check.stop(); return; }
      test.check = check;
      setInputs(check.devices);
      setActualId(check.deviceId);
      setPhase("testing");
      check.onLevel(setLevel);
      check.onVoice(() => setPhase("heard"));
      check.onSilent(() => setPhase("silent"));
      check.onEnded(() => {
        if (current.current === test) stop("none");
      });
    }).catch((error: unknown) => {
      if (current.current !== test) return;
      setPicking(false);
      stop(error instanceof MicrophoneError && error.kind === "mic-blocked" ? "blocked" : "none");
    });
  }

  const devices = inputs?.map((device, i) => ({
    value: device.deviceId, label: device.label || `${t("features.auth.mic.device")} ${i + 1}`,
  })) ?? null;
  const selected = devices?.find((device) => device.value === choice?.deviceId);
  const missing = choice && devices && !selected;
  const fallback = devices?.find((device) => device.value === "default")
    ?? devices?.find((device) => device.value === actualId)
    ?? devices?.[0];
  const deviceId = selected?.value ?? fallback?.value ?? choice?.deviceId ?? "";

  function choose(id: string) {
    const device = devices?.find((item) => item.value === id);
    if (!device) { setFailedDevice(null); return; }
    const next = { deviceId: id, label: device.label };
    if (!saveMicrophone(accountId, next)) { setFailedDevice(id); return; }
    setFailedDevice(null);
    setPicking(false);
    onChoice(next);
    toast({ tone: "success", title: t("features.settings.mic.saved") });
  }

  return (
    <MicrophoneSection
      phase={phase} level={level} devices={devices?.length ? devices : null} deviceId={deviceId}
      savedLabel={missing ? null : choice?.label || null}
      missingLabel={missing ? choice.label || t("features.settings.mic.device") : undefined}
      picking={picking} onPicking={(open) => {
        setPicking(open);
        if (!open) setFailedDevice(null);
      }} onDevice={choose}
      onRetrySave={failedDevice === null ? undefined : () => choose(failedDevice)}
      onTest={() => start()} onStop={() => stop()} onRetry={() => start()}
    />
  );
}
