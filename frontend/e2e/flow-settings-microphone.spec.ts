import { expect, test, type Page } from "@playwright/test";
import { expectNoA11yViolations } from "./support/a11y";
import { gotoGuest, noHorizontalScroll, recordCurrentTurn, resetDemo } from "./support/flow";
import { openScreen } from "./support/screens";

type MicWindow = Window & {
  testMic?: {
    mode: "tone" | "silent" | "blocked" | "none" | "pending";
    requests: (string | undefined)[];
    inputs: { deviceId: string; label: string }[];
    streams: MediaStream[];
    release?: () => void;
  };
};

// Retain Chromium's fake audio stream. Simulate multiple inputs and permission/device errors at the browser API.
function installMicrophone(page: Page) {
  return page.addInitScript(() => {
    const media = navigator.mediaDevices;
    const capture = media.getUserMedia.bind(media);
    const simulation: NonNullable<MicWindow["testMic"]> = {
      mode: "tone", requests: [], streams: [],
      inputs: [{ deviceId: "default", label: "System microphone" }, { deviceId: "headset", label: "USB headset" }],
    };
    (window as MicWindow).testMic = simulation;
    media.enumerateDevices = async () => simulation.inputs.map((input) => ({
      ...input, groupId: "test-audio", kind: "audioinput" as const, toJSON: () => input,
    }));
    media.getUserMedia = async (constraints) => {
      const device = typeof constraints?.audio === "object" ? constraints.audio.deviceId : undefined;
      simulation.requests.push(device && typeof device === "object" && !Array.isArray(device) && typeof device.ideal === "string"
        ? device.ideal : undefined);
      if (simulation.mode === "blocked") throw new DOMException("Permission denied", "NotAllowedError");
      if (simulation.mode === "none") throw new DOMException("No device", "NotFoundError");
      const stream = await capture({ audio: true });
      simulation.streams.push(stream);
      if (simulation.mode === "silent") stream.getAudioTracks().forEach((track) => { track.enabled = false; });
      if (simulation.mode === "pending") await new Promise<void>((resolve) => { simulation.release = resolve; });
      return stream;
    };
  });
}

const requestCount = (page: Page) => page.evaluate(() => (window as MicWindow).testMic!.requests.length);
const allStreamsStopped = (page: Page) => page.evaluate(() => {
  const { streams } = (window as MicWindow).testMic!;
  return Boolean(streams.length) && streams.every((stream) => stream.getTracks().every((track) => track.readyState === "ended"));
});

test("Settings requires sign-in and redirects the legacy microphone link", async ({ page }) => {
  await gotoGuest(page, "/settings/microphone");
  await expect(page).toHaveURL(/\/sign-in\?next=%2Fsettings%2Fmicrophone/);
  await resetDemo(page, "", "/settings");
  await page.waitForURL(/\/settings$/);
  await page.goto("/settings#microphone");
  await expect(page).toHaveURL(/\/settings\/microphone$/);
  await expect(page.getByTestId("settings-microphone")).toBeVisible();
  await page.goto("/settings/other");
  await expect(page).toHaveURL(/\/settings$/);
});

test("retries the Settings session load at the phone index", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await resetDemo(page, "", "/settings");
  await expect(page.getByTestId("section-list")).toBeVisible();
  await page.addInitScript(() => {
    const transaction = IDBDatabase.prototype.transaction;
    let failures = 2; // initial attempt and the app's automatic retry
    IDBDatabase.prototype.transaction = function (names, mode, options) {
      if (this.name === "dubbed-mock-auth" && mode === "readonly" && failures-- > 0) {
        throw new DOMException("Simulated settings load error", "UnknownError");
      }
      return transaction.call(this, names, mode, options);
    };
  });
  await page.reload();
  const error = page.getByTestId("settings-error");
  await expect(error).toBeVisible();
  await error.getByRole("button").click();
  await expect(page.getByTestId("section-list")).toBeVisible();
});

test("starts and stops the microphone explicitly on the Russian phone route", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await installMicrophone(page);
  await resetDemo(page, "", "/settings", "ru");
  await page.getByTestId("section-row-microphone").click();
  await expect(page.getByTestId("mic-test")).toContainText("Проверить");
  expect(await requestCount(page)).toBe(0);
  await page.getByTestId("mic-test").click();
  await expect(page.getByTestId("mic-heard")).toBeVisible();
  await expect(page.getByRole("meter")).not.toHaveAttribute("aria-valuenow", "0");
  await page.getByTestId("mic-device-row").click();
  const sheet = page.getByTestId("mic-device-sheet");
  await expect(sheet).toBeVisible();
  await page.evaluate(() => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === "dubbed.mic.demo") {
        Storage.prototype.setItem = original;
        throw new DOMException("Storage denied", "SecurityError");
      }
      original.call(this, key, value);
    };
  });
  await sheet.getByRole("radio", { name: "USB headset" }).click();
  await expect(sheet.getByTestId("mic-save-error")).toContainText("Не удалось сохранить микрофон");
  expect(await requestCount(page)).toBe(1);
  await sheet.getByTestId("mic-save-error").getByRole("button").click();
  await expect(sheet).not.toBeVisible();
  await expect(page.getByTestId("mic-heard")).toBeVisible();
  expect(await requestCount(page)).toBe(2);
  await page.getByTestId("mic-stop").click();
  await expect(page.getByTestId("settings-microphone")).toHaveAttribute("data-phase", "idle");
  expect(await allStreamsStopped(page)).toBe(true);
  await noHorizontalScroll(page);
  await expectNoA11yViolations(page);
});

test("uses a saved selection for the next Studio take and falls back when the device is absent", async ({ page }) => {
  await installMicrophone(page);
  await openScreen(page, "studio", "en", { turns: 1, windowMs: 1_000 });
  await page.evaluate(() => { (window as MicWindow).testMic!.mode = "blocked"; });
  await page.locator('button[aria-keyshortcuts="R"]').click();
  const link = page.getByTestId("mic-blocked").getByRole("link", { name: /settings/i });
  const studioUrl = page.url();
  await link.click();
  await expect(page).toHaveURL(/\/settings\/microphone$/);
  await expect(page.getByTestId("mic-device")).toHaveText("Default microphone");
  expect(await requestCount(page)).toBe(1);
  await page.evaluate(() => { (window as MicWindow).testMic!.mode = "tone"; });
  await page.getByTestId("mic-test").click();
  await expect(page.getByTestId("mic-heard")).toBeVisible();
  await page.locator('button[aria-haspopup="listbox"]').click();
  await page.getByRole("option", { name: "USB headset" }).click();
  await expect(page.getByText("Microphone saved", { exact: true })).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(studioUrl);
  await expect.poll(() => allStreamsStopped(page)).toBe(true);
  const notice = page.getByTestId("mic-blocked");
  if (await notice.isVisible()) await notice.getByRole("button", { name: "Try again" }).click();
  await recordCurrentTurn(page);
  expect(await page.evaluate(() => (window as MicWindow).testMic!.requests.at(-1))).toBe("headset");

  await page.goto("/settings/microphone");
  await expect(page.getByTestId("mic-device")).toHaveText("USB headset");
  expect(await requestCount(page)).toBe(0);
  await page.evaluate(() => { (window as MicWindow).testMic!.inputs.pop(); });
  await page.getByTestId("mic-test").click();
  await expect(page.getByTestId("mic-missing")).toContainText("USB headset");
  await expect(page.getByTestId("mic-device")).toHaveText("System microphone");
});

test("recovers from permission denial and no input, then ends a silent check after 15 seconds", async ({ page }) => {
  await installMicrophone(page);
  await resetDemo(page, "", "/settings/microphone");
  await page.evaluate(() => { (window as MicWindow).testMic!.mode = "blocked"; });
  await page.getByTestId("mic-test").click();
  await expect(page.getByTestId("mic-how-to").getByRole("listitem")).toHaveCount(3);
  await page.evaluate(() => { (window as MicWindow).testMic!.mode = "none"; });
  await page.getByTestId("mic-retry").click();
  await expect(page.getByTestId("mic-none")).toBeVisible();
  await page.evaluate(() => { (window as MicWindow).testMic!.mode = "silent"; });
  await page.getByTestId("mic-retry").click();
  await expect(page.getByTestId("mic-silent")).toBeVisible({ timeout: 12_000 });
  await expect(page.getByTestId("settings-microphone")).toHaveAttribute("data-phase", "idle", { timeout: 6_000 });
  expect(await allStreamsStopped(page)).toBe(true);
});

test("releases a stream that resolves after navigating away", async ({ page }) => {
  await installMicrophone(page);
  await resetDemo(page, "", "/settings/microphone");
  await page.evaluate(() => { (window as MicWindow).testMic!.mode = "pending"; });
  await page.getByTestId("mic-test").click();
  await expect(page.getByTestId("settings-microphone")).toHaveAttribute("data-phase", "asking");
  await page.waitForFunction(() => Boolean((window as MicWindow).testMic?.release));
  await page.getByTestId("section-nav-account").click();
  await page.evaluate(() => (window as MicWindow).testMic!.release?.());
  await expect.poll(() => allStreamsStopped(page)).toBe(true);
});

test("releases acquired input at the deadline even if device enumeration stalls", async ({ page }) => {
  await page.clock.install();
  await installMicrophone(page);
  await resetDemo(page, "", "/settings/microphone");
  await page.evaluate(() => {
    const media = navigator.mediaDevices;
    const enumerate = media.enumerateDevices.bind(media);
    media.enumerateDevices = () => new Promise((resolve, reject) => {
      (window as MicWindow).testMic!.release = () => { void enumerate().then(resolve, reject); };
    });
  });
  await page.getByTestId("mic-test").click();
  await page.waitForFunction(() => Boolean((window as MicWindow).testMic?.release));
  await page.clock.fastForward(15_000);
  await expect(page.getByTestId("settings-microphone")).toHaveAttribute("data-phase", "idle");
  expect(await allStreamsStopped(page)).toBe(true);
  await page.evaluate(() => (window as MicWindow).testMic!.release?.());
  await expect(page.getByTestId("settings-microphone")).toHaveAttribute("data-phase", "idle");
});

test("a microphone chosen in another tab reaches this tab and moves a running test", async ({ page, context }) => {
  await installMicrophone(page);
  await resetDemo(page, "", "/settings/microphone");
  await page.getByTestId("mic-test").click();
  await expect(page.getByTestId("mic-heard")).toBeVisible();
  await expect(page.getByTestId("mic-device")).toHaveText("System microphone");
  expect(await requestCount(page)).toBe(1);

  const other = await context.newPage();
  await installMicrophone(other);
  await other.goto("/settings/microphone");
  await other.getByTestId("mic-test").click();
  await expect(other.getByTestId("mic-heard")).toBeVisible();
  await other.locator('button[aria-haspopup="listbox"]').click();
  await other.getByRole("option", { name: "USB headset" }).click();
  await expect(other.getByText("Microphone saved", { exact: true })).toBeVisible();

  // this tab now shows the new device and its running check was reopened on it
  await expect(page.getByTestId("mic-device")).toHaveText("USB headset");
  await expect.poll(() => requestCount(page)).toBe(2);
  expect(await page.evaluate(() => (window as MicWindow).testMic!.requests.at(-1))).toBe("headset");
  await expect(page.getByTestId("mic-heard")).toBeVisible();
  await expectNoA11yViolations(page);
  await page.getByTestId("mic-stop").click();
  expect(await allStreamsStopped(page)).toBe(true);
  await other.close();
});
