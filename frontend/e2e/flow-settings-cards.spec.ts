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
