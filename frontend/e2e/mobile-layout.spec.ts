import { expect, test, type Page } from "@playwright/test";
import { readDemoCode, submitSignUp, typeCode } from "./support/auth";
import { gotoGuest, noHorizontalScroll, recordCurrentTurn, resetDemo } from "./support/flow";
import { fitsViewport, openScreen } from "./support/screens";
import { sceneVariant } from "./support/media-fixtures";

async function layoutState(page: Page, kind: "last-take" | "pending") {
  await page.evaluate(async (kind) => {
    const db = await new Promise<IDBDatabase>((resolve) => { const r = indexedDB.open("dubbed-mock"); r.onsuccess = () => resolve(r.result); });
    const tx = db.transaction(["projects", "takes", "results"], "readwrite");
    if (kind === "last-take") {
      // every turn recorded (a first recording can only reach turn 40 that way): copy the turn-1 take to 2…40
      const r = tx.objectStore("takes").get(["layout", 1]);
      r.onsuccess = () => { for (let n = 2; n <= 40; n++) tx.objectStore("takes").put({ ...r.result, n }); };
    } else {
      const r = tx.objectStore("projects").get("layout");
      r.onsuccess = () => tx.objectStore("projects").put({ ...r.result, pendingVersion: 2 });
      tx.objectStore("results").put({ projectId: "layout", number: 2, state: "assembling", progress: 0, takes: {},
        format: null, fileName: null, rerecorded: [40], attempts: 0, startedAt: Date.now(), blob: null, mime: null, failing: true });
    }
    await new Promise<void>((resolve) => { tx.oncomplete = () => resolve(); }); db.close();
  }, kind);
}

for (const lang of ["en", "ru"] as const) {
  test(`credits · ${lang} · balance and Buy fit 390×844`, async ({ page }) => {
    await resetDemo(page, "", "/credits", lang);
    await expect(page.locator("html")).toHaveAttribute("lang", lang);
    await fitsViewport(page, page.getByTestId("credits-balance"));
    await fitsViewport(page, page.getByTestId("credits-buy"));
    await noHorizontalScroll(page);
  });
}

for (const lang of ["en", "ru"] as const) {
  test(`checkout · ${lang} · the whole panel and Pay fit 390×844`, async ({ page }) => {
    await resetDemo(page, "", "/credits", lang);
    await page.getByTestId("credits-buy").click();
    await expect(page).toHaveURL(/\/checkout\/[^/]+$/);
    await expect(page.getByTestId("checkout-page")).toHaveAttribute("data-state", "default");
    await fitsViewport(page, page.locator("main > div").first());
    const save = page.getByTestId("checkout-save-card");
    await expect(save.getByRole("checkbox")).toHaveAccessibleName(lang === "en" ? "Save this card for next time" : "Сохранить карту для следующих покупок");
    await expect(save.getByRole("checkbox")).toHaveAccessibleDescription(lang === "en"
      ? "Pay in one click on Credits. The card number stays with the payment provider."
      : "Платите в один клик на странице «Кредиты». Номер карты хранит платёжный провайдер.");
    await fitsViewport(page, save);
    await fitsViewport(page, page.getByTestId("checkout-pay"));
    await fitsViewport(page, page.getByRole("button", { name: lang === "en" ? "Back to Dubbed" : "Назад в Dubbed" }));
    await noHorizontalScroll(page);
  });
}

// Mobile checks reachable long-label substates, not a second desktop upload→record→render chain.
for (const lang of ["en", "ru"] as const) {
  for (const screen of ["projects", "new", "processing", "studio", "result"] as const) {
    test(`${screen} · ${lang} · primary action and long copy fit 390×844`, async ({ page }) => {
      test.setTimeout(60_000);
      if (screen === "new") {
        await resetDemo(page, "", "/new", lang);
        await fitsViewport(page, page.getByRole("button", { name: lang === "en" ? "Choose a video" : "Выбрать видео", exact: true }));
      }
      await openScreen(page, screen, lang);
      await expect(page.locator("html")).toHaveAttribute("lang", lang);
      await noHorizontalScroll(page);
      const primary = screen === "projects" ? page.locator('main a[href="/projects/layout/result"]')
        : screen === "new" ? page.getByTestId("cost-button")
        : screen === "processing" ? page.getByTestId("processing-cancel")
        : screen === "studio" ? page.locator('button[aria-keyshortcuts="R"]')
        : page.getByTestId("result-download");
      await fitsViewport(page, primary.first());

      if (screen === "new") {
        await resetDemo(page, "", "/new", lang);
        await page.locator('input[type="file"]').first().setInputFiles(sceneVariant("portrait"));
        await expect(page.getByTestId("new-dub")).toHaveAttribute("data-state", "ready", { timeout: 20_000 });
        const stage = page.getByTestId("new-dub-stage").locator("figure");
        const box = (await stage.boundingBox())!;
        expect(Math.abs(box.width / box.height - 960 / 408)).toBeLessThan(0.02);
        const video = stage.locator("video");
        // Upload/probe readiness does not mean the newly mounted preview has loaded its own metadata yet.
        await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.videoWidth > 0 && v.videoWidth < v.videoHeight)).toBe(true);
        expect(await video.evaluate((v) => getComputedStyle(v).objectFit)).toBe("contain");
        expect(await video.evaluate((v) => getComputedStyle(v).objectPosition)).toBe("50% 50%");
        await page.goto("/new?demo=balance:0");
        await expect(primary).toBeDisabled();
        await fitsViewport(page, primary);
        await fitsViewport(page, page.getByRole("button", { name: lang === "en" ? "Buy credits" : "Купить кредиты", exact: true }));
      }

      if (screen === "processing") {
        await page.clock.setFixedTime(Date.now() + 150_000); // actual timestamp run: step 2, finished-step refund quote
        await expect(page.getByTestId("processing")).toHaveAttribute("data-phase", "running");
        await fitsViewport(page, primary);
        await primary.click();
        await fitsViewport(page, page.getByTestId("processing-cancel-dialog"));
        await noHorizontalScroll(page);
      }

      if (screen === "studio") {
        await expect(page.getByTestId("turn-dots").locator("[data-s]")).toHaveCount(40);
        await fitsViewport(page, page.getByTestId("turn-dots"));
        // The 40-turn fixture's real window is 325ms; the helper snapshots the recording layout on transition.
        expect(await recordCurrentTurn(page)).toBe(true);
        await fitsViewport(page, primary);
        await fitsViewport(page, page.getByTestId("studio-next"));
        await layoutState(page, "last-take");
        await page.goto("/projects/layout/turns/40");
        await fitsViewport(page, page.getByTestId("studio-next")); // longest normal Build result label

        await page.evaluate(() => { navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException("Denied", "NotAllowedError")); });
        await primary.click();
        const notice = page.getByTestId("mic-blocked");
        await expect(notice).toBeVisible();
        const actions = (await page.getByTestId("studio-actions").boundingBox())!;
        const warning = (await notice.boundingBox())!;
        expect(warning.y >= actions.y + actions.height || warning.y + warning.height <= actions.y).toBe(true);
        await fitsViewport(page, notice.getByRole("button"));
        await fitsViewport(page, page.locator('button[aria-describedby="studio-mic-reason"]'));

        await openScreen(page, "result", lang); // coherent saved takes + cached playable v1, no render setup
        await page.goto("/projects/layout/turns/40?mode=rerecord");
        await recordCurrentTurn(page);
        await fitsViewport(page, page.getByTestId("studio-build")); // long RU Build new version
        await expect(page.getByTestId("studio-forward")).toHaveCount(0);
      }

      if (screen === "result") {
        await page.getByTestId("result-choose").click();
        await fitsViewport(page, page.getByTestId("result-chooser"));
        await page.keyboard.press("Escape");
        await layoutState(page, "pending");
        await page.reload();
        await expect(page.getByTestId("result")).toHaveAttribute("data-newer", "assembling");
        await fitsViewport(page, page.getByTestId("result-rerecord-reason"));
        await fitsViewport(page, page.getByTestId("result-download"));
      }
      await noHorizontalScroll(page);
    });
  }
}

// Feature 004: S1–S6 at 390×844 — no horizontal scroll, the primary action visible; Sign out through the phone menu sheet.
for (const lang of ["en", "ru"] as const) {
  test(`auth · ${lang} · S1, S2, S5, S6 fit 390×844 with the primary action visible`, async ({ page }) => {
    for (const [route, id, primary] of [
      ["/sign-in", "signin-page", "auth-submit"],
      ["/sign-up", "signup-page", "auth-submit"],
      ["/reset-password", "reset-page", "auth-submit"],
      ["/auth/google", "google-page", "auth-submit"],
    ] as const) {
      await gotoGuest(page, route, lang);
      await expect(page.getByTestId(id)).toBeVisible();
      await expect(page.locator("html")).toHaveAttribute("lang", lang);
      if (route === "/sign-up") {
        await expect(page.getByText(lang === "en"
          ? "New accounts get 120 credits — about two minutes of dubbing."
          : "Новым аккаунтам — 120 кредитов, около двух минут озвучки.")).toBeVisible();
      }
      await fitsViewport(page, page.getByTestId(primary));
      await noHorizontalScroll(page);
    }
  });

  test(`auth · ${lang} · S3 code page and S4 microphone page fit 390×844`, async ({ page }) => {
    await gotoGuest(page, "/sign-up", lang);
    await submitSignUp(page, `mobile-${lang}@dubbed.test`, undefined, lang);
    await expect(page).toHaveURL(/\/sign-up\/verify$/);
    await expect(page.getByTestId("verify-page")).toBeVisible();
    await fitsViewport(page, page.getByTestId("auth-code"));
    await noHorizontalScroll(page);
    await typeCode(page, await readDemoCode(page), lang);
    await expect(page).toHaveURL(/\/sign-up\/microphone$/);
    await expect(page.getByTestId("microphone-page")).toBeVisible();
    await fitsViewport(page, page.getByTestId("mic-finish"));
    await noHorizontalScroll(page);
  });
}

// Feature 005: the real phone section screens and the provider form. Story tests exercise their mutations.
for (const copy of [
  { lang: "en", menu: "Open menu", settings: "Settings", profile: "Profile", account: "Account", payment: "Payment methods", microphone: "Microphone" },
  { lang: "ru", menu: "Открыть меню", settings: "Настройки", profile: "Профиль", account: "Аккаунт", payment: "Способы оплаты", microphone: "Микрофон" },
] as const) {
  test(`Settings · ${copy.lang} · the index, four sections and card setup fit 390×844`, async ({ page }) => {
    await resetDemo(page, "", "/projects", copy.lang);
    await page.getByRole("button", { name: copy.menu }).click();
    await page.getByRole("link", { name: copy.settings, exact: true }).click();
    const settings = page.getByTestId("settings-page");
    await expect(settings).toHaveAttribute("data-view", "index");
    await expect(page.getByTestId("section-nav")).toBeHidden();
    await fitsViewport(page, page.getByTestId("section-list"));
    await expect(page.locator("html")).toHaveAttribute("lang", copy.lang);
    await noHorizontalScroll(page);

    for (const [section, primary] of [
      ["profile", "photo-upload"],
      ["account", "password-row"],
      ["microphone", "mic-test"],
      ["payment", "card-add"],
    ] as const) {
      await page.getByTestId(`section-row-${section}`).click();
      await expect(page).toHaveURL(new RegExp(`/settings/${section}$`));
      await expect(settings).toHaveAttribute("data-view", "section");
      const content = page.getByTestId(`section-${section}`);
      await expect(content.getByRole("heading", { level: 1, name: copy[section] })).toBeFocused();
      await fitsViewport(page, content.getByTestId(primary));
      if (section === "account") await fitsViewport(page, content.getByTestId("delete-row"));
      await noHorizontalScroll(page);
      if (section !== "payment") {
        await content.getByRole("link", { name: copy.settings, exact: true }).click();
        await expect(page).toHaveURL(/\/settings$/);
        await expect(page.getByTestId("section-list")).toBeVisible();
      }
    }
    await page.getByTestId("card-add").click();
    await expect(page).toHaveURL(/\/checkout\/setup\/[^/]+$/);
    await expect(page.getByTestId("card-setup-page")).toHaveAttribute("data-state", "default");
    await fitsViewport(page, page.getByTestId("card-setup-save"));
    await fitsViewport(page, page.getByTestId("card-setup-back"));
    await noHorizontalScroll(page);
  });
}

test("Settings · RU · the 430px password sheet keeps both fields and footer actions within the viewport", async ({ page }) => {
  await page.setViewportSize({ width: 430, height: 932 });
  await resetDemo(page, "", "/settings/account", "ru");
  await page.getByTestId("password-row").click();
  const sheet = page.getByRole("dialog", { name: "Изменить пароль" });
  const next = sheet.getByLabel("Новый пароль", { exact: true });
  const repeat = sheet.getByLabel("Повторите новый пароль", { exact: true });
  const cancel = sheet.getByRole("button", { name: "Отмена" });
  const submit = sheet.getByTestId("password-submit");
  await expect(sheet.locator('input[autocomplete="current-password"]')).toHaveCount(0);
  await next.fill("123456");
  await repeat.fill("different");
  await submit.click();
  await expect(next).toHaveAttribute("aria-invalid", "true");
  await expect(repeat).toHaveAttribute("aria-invalid", "true");
  for (const control of [sheet, next, repeat, cancel, submit]) await fitsViewport(page, control);
  const cancelBox = (await cancel.boundingBox())!;
  const submitBox = (await submit.boundingBox())!;
  expect(cancelBox.y).toBeCloseTo(submitBox.y, 0);
  expect(cancelBox.x + cancelBox.width).toBeLessThan(submitBox.x);
  await noHorizontalScroll(page);
});

test("Credits · RU · the 430px declined view keeps equal Buy gutters and offers cards through Change", async ({ page }) => {
  await page.setViewportSize({ width: 430, height: 932 });
  // This approved shared-view state isolates the layout regression from the saved-card purchase journey.
  await gotoGuest(page, "/prototypes/002-credits-flow-mock/credits?state=card-declined", "ru");
  const notice = page.getByTestId("credits-notice");
  const change = page.getByTestId("credits-change-card");
  const buy = page.getByTestId("credits-buy");
  await expect(notice).toHaveAttribute("data-kind", "card-declined");
  await expect(notice).toContainText("Ничего не списано.");
  await expect(notice.getByTestId("credits-pay-other")).toBeHidden();
  await expect(buy).toHaveAccessibleName("Купить · $9 · Mastercard •••• 4444");
  await fitsViewport(page, notice);
  await fitsViewport(page, buy);
  await fitsViewport(page, change);
  const packBox = (await page.getByTestId("credits-packs").boundingBox())!;
  const buyBox = (await buy.boundingBox())!;
  const changeBox = (await change.boundingBox())!;
  const buyRight = buyBox.x + buyBox.width;
  const left = buyBox.x - packBox.x;
  const right = packBox.x + packBox.width - buyRight;
  expect(left).toBeGreaterThan(0);
  expect(right).toBeCloseTo(left, 0);
  expect(changeBox.x + changeBox.width).toBeCloseTo(buyRight, 0);
  expect(changeBox.y + changeBox.height).toBeLessThan(buyBox.y);
  await change.click();
  await expect(page.getByRole("menuitem", { name: "Оплатить другой картой" })).toBeVisible();
  await noHorizontalScroll(page);
});

for (const [lang, message] of [["en", "Account deleted"], ["ru", "Аккаунт удалён"]] as const) {
  test(`Sign in · ${lang} · the account-deleted notice fits 390×844`, async ({ page }) => {
    await gotoGuest(page, "/prototypes/005-settings-mock/sign-in?state=account-deleted", lang);
    const notice = page.getByTestId("auth-notice");
    await expect(notice).toHaveAttribute("data-kind", "account-deleted");
    await expect(notice).toContainText(message);
    await fitsViewport(page, notice);
    await noHorizontalScroll(page);
  });
}

test("auth · Sign out through the phone menu sheet → sign-in (FR-015)", async ({ page }) => {
  await resetDemo(page, "", "/projects");
  await page.getByRole("button", { name: "Open menu" }).click();
  await page.getByRole("navigation", { name: "Main" }).getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/sign-in/);
  await expect(page.getByTestId("signin-page")).toBeVisible();
  await noHorizontalScroll(page);
});

// Feature 003: the slots notices and the Credits slots line at 390×844.
for (const lang of ["en", "ru"] as const) {
  test(`slots · ${lang} · New dub notices (more, max) keep the primary above the fold`, async ({ page }) => {
    await resetDemo(page, "slots:10,slots:full", "/new", lang);
    await expect(page.getByTestId("new-dub-no-slot")).toHaveAttribute("data-offer", "more");
    await fitsViewport(page, page.getByTestId("new-dub-no-slot").getByRole("button").first());
    await noHorizontalScroll(page);
    await resetDemo(page, "slots:50,slots:full", "/new", lang);
    await expect(page.getByTestId("new-dub-no-slot")).toHaveAttribute("data-offer", "max");
    await fitsViewport(page, page.getByTestId("new-dub-no-slot").getByRole("button").first());
    await noHorizontalScroll(page);
  });

  test(`slots · ${lang} · My projects alert (more) and Credits line / success at 50`, async ({ page }) => {
    await resetDemo(page, "slots:10,slots:full", "/projects", lang);
    await expect(page.getByTestId("projects-slots-full")).toHaveAttribute("data-offer", "more");
    await fitsViewport(page, page.getByTestId("projects-slots-full"));
    await noHorizontalScroll(page);
    await resetDemo(page, "slots:20,paydelay:100", "/credits", lang);
    await expect(page.getByTestId("credits-slots")).toBeVisible();
    await fitsViewport(page, page.getByTestId("credits-buy"));
    await noHorizontalScroll(page);
    await resetDemo(page, "slots:45,paydelay:100", "/credits", lang);
    await page.getByTestId("credits-buy").click();
    await page.getByTestId("checkout-pay").click();
    await expect(page.getByTestId("credits-notice")).toHaveAttribute("data-kind", "success");
    await fitsViewport(page, page.getByTestId("credits-notice"));
    await noHorizontalScroll(page);
  });
}
