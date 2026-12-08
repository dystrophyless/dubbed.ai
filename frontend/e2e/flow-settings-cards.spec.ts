import { expect, test, type Page } from "@playwright/test";
import { expectNoA11yViolations } from "./support/a11y";
import { createAccount, GOOD_PASSWORD, signUpToMicrophone } from "./support/auth";
import { gotoGuest, noHorizontalScroll, resetDemo } from "./support/flow";

const defaultCard = (page: Page) => page.getByTestId("card-default");
const buy = (page: Page) => page.getByTestId("credits-buy");
const change = (page: Page) => page.getByTestId("credits-change-card");
const balance = (page: Page) => page.getByTestId("credits-balance");
const history = (page: Page) => page.getByTestId("history-row");

async function openCardSetup(page: Page) {
  await page.getByTestId("card-add").click();
  await expect(page).toHaveURL(/\/checkout\/setup\/[^/?]+$/);
  await expect(page.getByTestId("card-setup-save")).toBeEnabled();
}

async function chooseDemoCard(page: Page, last4: string) {
  await page.getByRole("radio", { name: new RegExp(last4) }).check();
}

async function saveCard(page: Page) {
  await page.getByTestId("card-setup-save").click();
  await expect(page).toHaveURL(/\/settings\/payment(?:\?|$)/);
}

async function addCard(page: Page, last4: string) {
  await openCardSetup(page);
  await chooseDemoCard(page, last4);
  await saveCard(page);
}

async function openCheckout(page: Page) {
  await buy(page).click();
  await expect(page).toHaveURL(/\/checkout\/[^/?]+$/);
  await expect(page.getByTestId("checkout-page")).toHaveAttribute("data-state", "default");
  return new URL(page.url()).pathname;
}

async function payAndCheckReceipt(page: Page, checkout: string, message: string) {
  await page.getByTestId("checkout-pay").click();
  await expect(page).toHaveURL(new RegExp(`${checkout}$`));
  await expect(page.getByTestId("checkout-page")).toHaveAttribute("data-state", "completed");
  await expect(page.getByTestId("checkout-card-saved")).toContainText(message);
  await expectNoA11yViolations(page);
  await page.getByRole("button", { name: "Back to Dubbed", exact: true }).click();
  await expect(page).toHaveURL(/\/credits\?purchase=/);
  await expect(page.getByTestId("credits-notice")).toHaveAttribute("data-kind", "success");
}

/** The provider has four distinct setup choices. Extend one real saved record to exercise the five-card UI. */
async function seedCardCapacity(page: Page) {
  await page.evaluate(async () => {
    const names = (await indexedDB.databases()).map((db) => db.name);
    const accountDatabases = names.filter((name) => name?.startsWith("dubbed-mock-") && name !== "dubbed-mock-auth");
    if (accountDatabases.length !== 1) throw new Error("Expected one disposable account's data database");
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const open = indexedDB.open(accountDatabases[0]!);
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction("cards", "readwrite");
        const store = tx.objectStore("cards");
        const all = store.getAll();
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
        all.onsuccess = () => {
          const [sample] = all.result;
          if (all.result.length !== 1) {
            reject(new Error("Expected one saved card to use as a fixture"));
            tx.abort();
            return;
          }
          for (const [offset, last4] of ["5100", "1881", "6881", "8118"].entries()) {
            store.put({ ...sample, id: `fixture-${last4}`, last4, addedAt: sample.addedAt + offset + 1 });
          }
        };
      });
    } finally {
      db.close();
    }
  });
  await page.reload();
}

test("adds cards through the provider, recovers from cancel and failure, and handles default, expired and removed cards", async ({ page }) => {
  test.setTimeout(75_000);
  await createAccount(page, "settings-card-management@example.test");
  await page.goto("/settings/payment");
  await expect(page.getByTestId("payment-summary")).toContainText("No saved cards");
  await expectNoA11yViolations(page);
  await openCardSetup(page);
  await expect(page.getByRole("heading", { name: "Save a card" })).toBeVisible();
  await expect(page.getByText("Demo page — no real card", { exact: true })).toBeVisible();
  await expect(page.getByRole("textbox")).toHaveCount(0);
  await expectNoA11yViolations(page);
  await page.getByTestId("card-setup-back").click();
  await expect(page.getByTestId("card-cancelled")).toContainText("no card was added");
  await expect(defaultCard(page)).toHaveCount(0);

  await page.goto("/settings/payment?demo=fail:cards");
  const readFailure = page.getByTestId("settings-error");
  await expect(readFailure).toContainText("Check your connection and try again.");
  await expectNoA11yViolations(page);
  await readFailure.getByRole("button", { name: "Try again" }).click();
  await openCardSetup(page);
  // Read-only setup lookup keeps the one-shot mutation fault for Save.
  await page.goto(`${new URL(page.url()).pathname}?demo=fail:cards`);
  await page.getByTestId("card-setup-save").click();
  const failure = page.getByTestId("card-setup-error");
  await expect(failure).toContainText("Nothing was charged.");
  await expect(defaultCard(page)).toHaveCount(0);
  await expectNoA11yViolations(page);
  await chooseDemoCard(page, "4242");
  await saveCard(page);
  await expect(defaultCard(page)).toHaveText("Visa •••• 4242");
  await expect(page.getByTestId("card-visual")).toHaveAccessibleName(/Visa.*4242.*Expires 08\/28.*Default card/);

  await addCard(page, "4444");
  await page.getByTestId("card-menu-4444").click();
  await page.getByRole("menuitem", { name: "Make default" }).click();
  await expect(defaultCard(page)).toHaveText("Mastercard •••• 4444");
  await addCard(page, "0069");
  await expect(page.getByTestId("card-0069")).toContainText("Expired");
  await page.getByTestId("card-menu-0069").click();
  await expect(page.getByRole("menuitem", { name: "Make default" })).toHaveCount(0);
  await expect(page.getByRole("menuitem", { name: "Remove" })).toBeVisible();
  await page.keyboard.press("Escape");

  await page.goto("/credits");
  await expect(buy(page)).toHaveAccessibleName("Buy 1,000 credits · $9 · Mastercard •••• 4444");
  await change(page).click();
  await expect(page.getByRole("menuitem", { name: /0069.*expired/ })).toBeDisabled();
  await page.goto("/settings/payment");
  await page.getByTestId("card-menu-4444").click();
  await page.getByRole("menuitem", { name: "Remove" }).click();
  const confirm = page.getByTestId("card-remove-dialog");
  await expect(confirm).toHaveRole("alertdialog");
  await expect(confirm).toContainText("Visa •••• 4242 becomes your default card.");
  await expectNoA11yViolations(page);
  await confirm.getByTestId("card-remove-confirm").click();
  await expect(defaultCard(page)).toHaveText("Visa •••• 4242");
  await expect(page.getByTestId("card-4444")).toHaveCount(0);
  for (const last4 of ["0069", "4242"]) {
    await page.getByTestId(`card-menu-${last4}`).click();
    await page.getByRole("menuitem", { name: "Remove" }).click();
    await page.getByTestId("card-remove-confirm").click();
    await expect(page.getByTestId(`card-menu-${last4}`)).toHaveCount(0);
  }
  await expect(page.getByTestId("payment-summary")).toContainText("No saved cards");
  await page.goto("/credits");
  await expect(buy(page)).toHaveAccessibleName("Buy 1,000 credits · $9");
  await expect(change(page)).toHaveCount(0);
  await openCheckout(page);
});

test("saves a card on successful checkout, buys with it in Dubbed, and can still pay with another card at capacity", async ({ page }) => {
  test.setTimeout(70_000);
  await createAccount(page, "settings-card-checkout@example.test");
  await page.goto("/credits");
  const first = await openCheckout(page);
  const save = page.getByRole("checkbox", { name: "Save this card for next time" });
  await expect(save).not.toBeChecked();
  await save.check();
  await expectNoA11yViolations(page);
  await payAndCheckReceipt(page, first, "Card saved for next time");
  await page.goto("/settings/payment");
  await expect(defaultCard(page)).toHaveText("Visa •••• 4242");

  await page.goto("/credits");
  await expect(balance(page)).toContainText("1,120");
  await expect(buy(page)).toHaveAccessibleName("Buy 1,000 credits · $9 · Visa •••• 4242");
  await buy(page).click();
  await expect(page.getByTestId("credits-notice")).toHaveAttribute("data-kind", "success");
  await expect(page).toHaveURL(/\/credits(?:\?|$)/);
  await expect(balance(page)).toContainText("2,120");
  await expect(history(page).first()).toContainText("$9 · Visa •••• 4242");
  await expect(history(page)).toHaveCount(3);
  await expectNoA11yViolations(page);

  await page.goto("/settings/payment");
  await page.getByTestId("card-menu-4242").click();
  await page.getByRole("menuitem", { name: "Remove" }).click();
  await page.getByTestId("card-remove-confirm").click();
  await expect(defaultCard(page)).toHaveCount(0);
  await addCard(page, "4444");
  await expect(defaultCard(page)).toHaveText("Mastercard •••• 4444");
  await seedCardCapacity(page);
  await expect(page.getByTestId("card-limit")).toContainText("5 of 5 saved");
  await expect(page.getByTestId("card-add")).toBeDisabled();
  await page.goto("/credits");
  await change(page).click();
  await page.getByRole("menuitem", { name: "Pay with another card" }).click();
  await expect(buy(page)).toHaveAccessibleName("Buy 1,000 credits · $9");
  const atLimit = await openCheckout(page);
  await save.check();
  await expect(page.getByTestId("checkout-save-card")).toContainText("You already have 5 saved cards");
  await payAndCheckReceipt(page, atLimit, "Paid. The card wasn’t saved — you already have 5 saved cards.");
  await page.goto("/settings/payment");
  await expect(page.getByTestId("card-limit")).toContainText("5 of 5 saved");
  await page.goto("/credits");
  await expect(balance(page)).toContainText("3,120");
  await expect(history(page)).toHaveCount(4);
});

async function purchaseStates(page: Page): Promise<string[]> {
  return page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("dubbed-mock");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    try {
      return await new Promise<string[]>((resolve, reject) => {
        const request = db.transaction("purchases").objectStore("purchases").getAll();
        request.onsuccess = () => resolve(request.result.map((purchase: { state: string }) => purchase.state));
        request.onerror = () => reject(request.error);
      });
    } finally {
      db.close();
    }
  });
}

for (const outcome of ["completed", "declined"] as const) {
  test(`ignores a quick second Buy on the newly mounted ${outcome} result with no payment delay`, async ({ page }) => {
    await resetDemo(page, "", "/settings/payment");
    if (outcome === "declined") await addCard(page, "0002");
    await addCard(page, "4242");
    await page.goto("/credits");
    await expect(buy(page)).toHaveAccessibleName(outcome === "completed" ? /4242$/ : /0002$/);
    await expect(balance(page)).toContainText("120");
    const initialBalance = await balance(page).innerText();
    await expect(history(page)).toHaveCount(1);

    // Deliver the second click to the new, actionable button, not to the old pending one.
    const resultSearch = await buy(page).evaluate((first: HTMLButtonElement) => new Promise<string>((resolve) => {
      const observer = new MutationObserver(() => {
        const next = document.querySelector<HTMLButtonElement>('[data-testid="credits-buy"]');
        if (!new URLSearchParams(location.search).has("purchase") || !next || next === first || next.disabled) return;
        observer.disconnect();
        const search = location.search;
        next.click();
        resolve(search);
      });
      observer.observe(document.body, { subtree: true, childList: true, attributes: true });
      first.click();
    }));
    // Let any erroneously started asynchronous second purchase settle before checking the counts.
    await page.waitForTimeout(500);
    await expect(page).toHaveURL(`/credits${resultSearch}`);
    expect(await purchaseStates(page)).toEqual([outcome]);
    if (outcome === "completed") {
      await expect(page.getByTestId("credits-notice")).toHaveAttribute("data-kind", "success");
      await expect(balance(page)).toContainText("1,120");
      await expect(history(page)).toHaveCount(2); // welcome + exactly one purchase
      await expect(history(page).first()).toContainText("$9 · Visa •••• 4242");
    } else {
      await expect(page.getByTestId("credits-notice")).toHaveAttribute("data-kind", "card-declined");
      await expect(balance(page)).toHaveText(initialBalance, { useInnerText: true });
      await expect(history(page)).toHaveCount(1);
      await expect(buy(page)).toHaveAccessibleName(/4242$/);
      await buy(page).click(); // a deliberate retry with the offered next card still works
      await expect(page.getByTestId("credits-notice")).toHaveAttribute("data-kind", "success");
      expect((await purchaseStates(page)).sort()).toEqual(["completed", "declined"]);
      await expect(balance(page)).toContainText("1,120");
      await expect(history(page)).toHaveCount(2);
    }
  });
}

test("repeated Buy without a saved card opens just one provider checkout", async ({ page }) => {
  await resetDemo(page, "", "/credits");
  await expect(buy(page)).toHaveAccessibleName("Buy 1,000 credits · $9");
  await buy(page).evaluate((button: HTMLButtonElement) => { button.click(); button.click(); });
  await expect(page).toHaveURL(/\/checkout\/[^/?]+$/);
  await expect(page.getByTestId("checkout-page")).toHaveAttribute("data-state", "default");
  expect(await purchaseStates(page)).toEqual(["awaiting"]);
  await page.getByTestId("checkout-pay").click();
  await expect(page.getByTestId("credits-notice")).toHaveAttribute("data-kind", "success");
  expect(await purchaseStates(page)).toEqual(["completed"]);
  await expect(balance(page)).toContainText("1,120");
  await expect(history(page)).toHaveCount(2);
});

test("guards repeated Buy, offers the desktop declined action and refreshes cards from another tab", async ({ page, context }) => {
  await resetDemo(page, "paydelay:600", "/settings/payment");
  await addCard(page, "4242");
  await addCard(page, "0002");
  await page.goto("/credits");
  await expect(buy(page)).toHaveAccessibleName(/4242$/);
  await buy(page).evaluate((button: HTMLButtonElement) => { button.click(); button.click(); });
  await expect(page.getByTestId("credits-notice")).toHaveAttribute("data-kind", "success");
  await expect(balance(page)).toContainText("1,120");
  await expect(history(page)).toHaveCount(2);
  await change(page).click();
  await page.getByRole("menuitem", { name: "Visa •••• 0002", exact: true }).click();
  await buy(page).click();
  const warning = page.locator('[data-testid="credits-notice"][data-kind="card-declined"]');
  await expect(warning).toContainText("Nothing was charged.");
  await expect(balance(page)).toContainText("1,120");
  await expect(history(page)).toHaveCount(2);
  await warning.getByTestId("credits-pay-other").click();
  await expect(buy(page)).toHaveAccessibleName("Buy 1,000 credits · $9");
  await expectNoA11yViolations(page);

  const other = await context.newPage();
  await other.goto("/settings/payment");
  for (const last4 of ["0002", "4242"]) {
    await other.getByTestId(`card-menu-${last4}`).click();
    await other.getByRole("menuitem", { name: "Remove" }).click();
    await other.getByTestId("card-remove-confirm").click();
    await expect(other.getByTestId(`card-menu-${last4}`)).toHaveCount(0);
  }
  await expect(change(page)).toHaveCount(0);
  await expect(page).toHaveURL(/\/credits\?purchase=/);
  await expect(balance(page)).toContainText("1,120");
  await expect(history(page)).toHaveCount(2);
  await openCheckout(page);
  await other.close();
});

test("leaving through the provider brand while Save awaits never reports an unconfirmed failure or redirects late", async ({ page, context }) => {
  await resetDemo(page, "", "/settings/payment");
  await openCardSetup(page);
  const setupId = new URL(page.url()).pathname.split("/").at(-1)!;
  const other = await context.newPage();
  await other.goto("/settings/payment");
  type GateWindow = Window & { releaseCardGate?: () => void };
  // A real auth transaction delays the write's session checks while the displayed account remains cached.
  await other.evaluate(() => new Promise<void>((acquired, reject) => {
    const open = indexedDB.open("dubbed-mock-auth");
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const database = open.result;
      const tx = database.transaction(["accounts", "sessions", "kv"], "readwrite");
      let held = true;
      (window as GateWindow).releaseCardGate = () => { held = false; };
      const pump = () => { if (held) tx.objectStore("kv").count().onsuccess = pump; };
      tx.oncomplete = () => database.close();
      tx.onabort = tx.onerror = () => { database.close(); reject(tx.error); };
      pump(); acquired();
    };
  }));
  try {
    await page.getByTestId("card-setup-save").click();
    await expect(page.getByTestId("card-setup-page")).toHaveAttribute("data-state", "saving");
    await page.getByRole("link", { name: "Dubbed", exact: true }).click();
    await expect(page).toHaveURL(`/settings/payment?setup=${setupId}`);
    await expect(page.getByTestId("settings-payment")).toBeVisible();
    await expect(page.getByTestId("card-failed")).toHaveCount(0);
  } finally { await other.evaluate(() => (window as GateWindow).releaseCardGate?.()); }
  await expect(defaultCard(page)).toHaveText("Visa •••• 4242");
  await expect(page.getByTestId("toaster")).toContainText("Visa •••• 4242 added");
  await expect(page.getByTestId("card-failed")).toHaveCount(0);
  await expect(page).toHaveURL(`/settings/payment?setup=${setupId}`);
  await expectNoA11yViolations(page);
  await other.close();
});

for (const phone of [
  { lang: "en", change: "Change", declined: "Visa •••• 0002 was declined", unchanged: "Nothing was charged.", other: "Pay with another card", buy: "Buy" },
  { lang: "ru", change: "Изменить", declined: "Visa •••• 0002: платёж отклонён", unchanged: "Ничего не списано.", other: "Оплатить другой картой", buy: "Купить" },
] as const) {
  test(`phone (${phone.lang}) offers Change after a decline and leaves the balance and history intact`, async ({ page }) => {
    test.setTimeout(55_000);
    await page.setViewportSize({ width: 390, height: 844 });
    await gotoGuest(page, "/sign-up", phone.lang);
    await signUpToMicrophone(page, `cards-phone-${phone.lang}@example.test`, GOOD_PASSWORD, phone.lang);
    await expect(page.getByTestId("mic-heard")).toBeVisible({ timeout: 25_000 });
    await page.getByTestId("mic-finish").click();
    await expect(page).toHaveURL(/\/new$/);
    await page.goto("/settings/payment");
    await addCard(page, "4242");
    await addCard(page, "0002");
    await page.getByTestId("card-row-0002").click();
    await expect(page.getByTestId("card-sheet")).toBeVisible();
    await expectNoA11yViolations(page);
    await page.getByTestId("card-sheet-default").click();
    await expect(defaultCard(page)).toHaveText("Visa •••• 0002");
    await page.getByTestId("card-row-4242").click();
    await page.getByTestId("card-sheet-default").click();
    await expect(defaultCard(page)).toHaveText("Visa •••• 4242");
    await page.goto("/credits");
    await expect(buy(page)).toHaveAccessibleName(`${phone.buy} · $9 · Visa •••• 4242`);
    await expect(change(page)).toHaveAccessibleName(phone.change);
    await change(page).click();
    await page.getByRole("menuitem", { name: "Visa •••• 0002", exact: true }).click();
    await expect(buy(page)).toHaveAccessibleName(`${phone.buy} · $9 · Visa •••• 0002`);
    await expect(history(page)).toHaveCount(1);
    await expect(balance(page)).toContainText("120");
    const before = await balance(page).innerText();
    await buy(page).click();

    const warning = page.locator('[data-testid="credits-notice"][data-kind="card-declined"]');
    await expect(warning).toContainText(phone.declined);
    await expect(warning).toContainText(phone.unchanged);
    await expect(warning.getByTestId("credits-pay-other")).toBeHidden();
    await expect(balance(page)).toHaveText(before, { useInnerText: true });
    await expect(history(page)).toHaveCount(1);
    await expect(page).toHaveURL(/\/credits(?:\?|$)/);
    await expect(buy(page)).toHaveAccessibleName(`${phone.buy} · $9 · Visa •••• 4242`);
    await noHorizontalScroll(page);
    await expectNoA11yViolations(page);
    await change(page).click();
    await expect(page.getByRole("menuitem", { name: "Visa •••• 4242", exact: true })).toBeVisible();
    await expect(page.getByRole("menuitem", { name: phone.other })).toBeVisible();
    await expectNoA11yViolations(page);
  });
}

/* ---------- code-review fixes (005): checkout without cards, dialog errors, provider Back, expired-only list ---------- */

const LANG_COPY = {
  en: { retry: "Try again", failed: "Couldn’t update your cards", cancelled: "no card was added", noValid: "No valid card — add a new one.", empty: "No saved cards", count: "1 of 5 cards saved", pay: /^Pay \$9/, saved: "Card saved for next time" },
  ru: { retry: "Повторить", failed: "Не удалось обновить карты", cancelled: "карта не добавлена", noValid: "Нет действующей карты — добавьте новую", empty: "Нет сохранённых карт", count: "Сохранено 1 из 5 карт", pay: /^Оплатить/, saved: "Карта сохранена" },
} as const;

test("checkout shows Pay and the receipt even when the cards list fails to load", async ({ page }) => {
  test.setTimeout(60_000);
  await resetDemo(page, "", "/credits");
  const first = await openCheckout(page);
  // the one-shot cards fault hits the list the reloaded checkout page reads
  await page.goto(`${first}?demo=fail:cards`);
  const view = page.getByTestId("checkout-page");
  await expect(view).toHaveAttribute("data-state", "default");
  await expect(page.getByTestId("checkout-pack")).toContainText("1,000 credits");
  await expect(page.getByTestId("checkout-save-card")).toBeVisible();
  await expectNoA11yViolations(page);
  await page.getByTestId("checkout-pay").click(); // pay without saving stays possible
  await expect(page).toHaveURL(/\/credits\?purchase=/);
  await expect(page.getByTestId("credits-notice")).toHaveAttribute("data-kind", "success");

  await page.goto("/credits");
  const second = await openCheckout(page);
  await page.getByRole("checkbox", { name: "Save this card for next time" }).check();
  await page.getByTestId("checkout-pay").click();
  await expect(view).toHaveAttribute("data-state", "completed");
  await expect(page.getByTestId("checkout-card-saved")).toContainText("Card saved for next time");
  await page.goto(`${second}?demo=fail:cards`); // the receipt after a reload does not depend on the list either
  await expect(view).toHaveAttribute("data-state", "completed");
  await expect(page.getByTestId("checkout-card-saved")).toContainText("Card saved for next time");
  await expectNoA11yViolations(page);
});

for (const lang of ["en", "ru"] as const) {
  test(`a failed Remove or Make default shows its error with Try again inside the dialog (${lang})`, async ({ page }) => {
    test.setTimeout(75_000);
    const c = LANG_COPY[lang];
    await resetDemo(page, "", "/settings/payment", lang);
    await addCard(page, "4242");
    await addCard(page, "4444");
    await page.goto("/settings/payment?demo=fail:cardwrite"); // only a card change fails; the list still loads
    // Remove: the error and Try again sit in the confirmation dialog, not under it
    await page.getByTestId("card-menu-4242").click();
    await page.getByRole("menuitem").last().click();
    const dialog = page.getByTestId("card-remove-dialog");
    await dialog.getByTestId("card-remove-confirm").click();
    const error = dialog.getByTestId("card-operation-failed");
    await expect(error).toContainText(c.failed);
    await expect(page.getByTestId("card-operation-failed")).toHaveCount(1);
    await expectNoA11yViolations(page);
    await error.getByRole("button", { name: c.retry }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByTestId("card-menu-4242")).toHaveCount(0);
    await expect(page.getByTestId("card-default")).toContainText("4444");
  });
}

test("Make default fails inside the phone sheet; an expired card loses Make default; a card removed in another tab closes its dialog", async ({ page, context }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await resetDemo(page, "", "/settings/payment");
  await addCard(page, "4242");
  await addCard(page, "4444");
  await page.goto("/settings/payment?demo=fail:cardwrite");
  await page.getByTestId("card-row-4444").click();
  const sheet = page.getByTestId("card-sheet");
  await sheet.getByTestId("card-sheet-default").click();
  await expect(sheet.getByTestId("card-operation-failed")).toContainText("Couldn’t update your cards");
  await expect(page.getByTestId("card-operation-failed")).toHaveCount(1);
  await expectNoA11yViolations(page);
  await sheet.getByTestId("card-operation-failed").getByRole("button", { name: "Try again" }).click();
  await expect(page.getByTestId("card-default")).toHaveText("Mastercard •••• 4444");
  await expect(sheet).toBeHidden();

  // the demo card 4242 expires 08/28: the service refuses and the refreshed list drops Make default
  await page.getByTestId("card-row-4242").click();
  await page.clock.setFixedTime(new Date("2028-09-15T12:00:00Z"));
  await expect(sheet.getByTestId("card-sheet-default")).toBeVisible();
  await sheet.getByTestId("card-sheet-default").click();
  await expect(sheet.getByTestId("card-sheet-default")).toHaveCount(0);
  await expect(sheet).toContainText("Was valid until 08/28");
  await expect(page.getByTestId("card-operation-failed")).toHaveCount(0);
  await page.keyboard.press("Escape");

  // another tab removes a card while its confirmation is open here
  await page.clock.setFixedTime(new Date());
  const other = await context.newPage();
  await other.goto("/settings/payment");
  await page.getByTestId("card-row-4242").click();
  await sheet.getByRole("button", { name: "Remove card" }).click();
  await expect(page.getByTestId("card-remove-dialog")).toBeVisible();
  await other.getByTestId("card-menu-4242").click();
  await other.getByRole("menuitem", { name: "Remove" }).click();
  await other.getByTestId("card-remove-confirm").click();
  await expect(page.getByTestId("card-remove-dialog")).toBeHidden();
  await expect(page.getByTestId("card-row-4242")).toHaveCount(0);
  await expect(page.getByTestId("card-operation-failed")).toHaveCount(0);
  await other.close();
});

for (const lang of ["en", "ru"] as const) {
  test(`browser Back from the add-card provider page shows the cancelled result, and Forward never shows a form (${lang})`, async ({ page }) => {
    const c = LANG_COPY[lang];
    await resetDemo(page, "", "/settings/payment", lang);
    await openCardSetup(page);
    const setupPath = new URL(page.url()).pathname;
    const setupId = setupPath.split("/").at(-1)!;
    await page.goBack();
    await expect(page).toHaveURL(`/settings/payment?setup=${setupId}`);
    await expect(page.getByTestId("card-cancelled")).toContainText(c.cancelled);
    await expect(page.getByTestId("card-default")).toHaveCount(0);
    await expectNoA11yViolations(page);
    await page.goForward();
    await expect(page).toHaveURL(`/settings/payment?setup=${setupId}`); // the cancelled setup returns its result, no form
    await expect(page.getByTestId("card-cancelled")).toContainText(c.cancelled);
    await expect(page.getByTestId("card-setup-save")).toHaveCount(0);
    // a fresh Add still works after that
    await openCardSetup(page);
    await saveCard(page);
    await expect(page.getByTestId("card-default")).toHaveText("Visa •••• 4242");
  });
}

for (const lang of ["en", "ru"] as const) {
  for (const how of ["save", "cancel"] as const) {
    test(`one Back after an explicit ${how} on the provider page leaves Payment for the page before it (${lang})`, async ({ page }) => {
      const c = LANG_COPY[lang];
      await resetDemo(page, "", "/projects", lang);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await page.goto("/settings/payment");
      await openCardSetup(page);
      if (how === "save") {
        await page.getByTestId("card-setup-save").click();
        await expect(page).toHaveURL(/\/settings\/payment\?setup=/);
        await expect(page.getByTestId("card-default")).toHaveText("Visa •••• 4242");
      } else {
        await page.getByTestId("card-setup-back").click();
        await expect(page).toHaveURL(/\/settings\/payment\?setup=/);
        await expect(page.getByTestId("card-cancelled")).toContainText(c.cancelled);
      }
      await page.goBack();
      await expect(page).toHaveURL(/\/projects$/);
    });
  }
}

for (const phone of [{ lang: "en", width: 1440, height: 900 }, { lang: "ru", width: 390, height: 844 }] as const) {
  test(`only expired cards: no valid card is not "no cards" (${phone.lang})`, async ({ page }) => {
    const c = LANG_COPY[phone.lang];
    await page.setViewportSize({ width: phone.width, height: phone.height });
    await resetDemo(page, "", "/settings/payment", phone.lang);
    await addCard(page, "0069");
    const summary = page.getByTestId("payment-summary");
    await expect(page.getByTestId("card-none-valid")).toHaveText(c.noValid);
    await expect(summary).not.toContainText(c.empty);
    await expect(page.getByTestId("card-count")).toContainText(c.count);
    await expect(page.getByTestId("card-0069")).toBeVisible();
    await expect(page.getByTestId("card-default")).toHaveCount(0);
    await expect(page.getByTestId("card-add")).toBeEnabled();
    await expectNoA11yViolations(page);
    if (phone.width < 600) {
      await page.goto("/settings");
      await expect(page.getByTestId("section-row-payment")).toContainText(c.noValid);
      await expect(page.getByTestId("section-row-payment")).not.toContainText(c.empty);
      await expectNoA11yViolations(page);
    }
  });
}
