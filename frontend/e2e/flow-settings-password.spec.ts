import { expect, test } from "@playwright/test";
import { expectNoA11yViolations } from "./support/a11y";
import { DEMO_EMAIL, DEMO_PASSWORD, failNextServiceCall, holdServiceStores, signInWith, signOutFromMenu, submit } from "./support/auth";
import { gotoGuest, noHorizontalScroll, resetDemo } from "./support/flow";

const NEXT = "changed-demo-password";
const PASSWORD_STORES = ["accounts", "sessions", "kv", "photos"];

test("changes the password after local validation and a recoverable failure", async ({ page }) => {
  await resetDemo(page, "", "/projects");
  await page.getByRole("button", { name: "Account" }).click();
  await page.getByRole("menuitem", { name: "Settings" }).click();
  await page.getByTestId("section-nav-account").click();
  await expect(page.getByTestId("password-open")).toBeVisible();
  await page.getByTestId("password-open").click();
  const dialog = page.getByTestId("password-dialog");
  const save = page.getByTestId("password-submit");
  const next = dialog.getByLabel("New password", { exact: true });
  const repeat = dialog.getByLabel("Repeat new password", { exact: true });
  await expect(dialog.locator('input[autocomplete="new-password"]')).toHaveCount(2);
  await expect(dialog.locator('input[autocomplete="current-password"]')).toHaveCount(0);
  await expectNoA11yViolations(page);

  await save.click();
  await expect(dialog.getByText("Enter a new password.")).toBeVisible();
  await expect(dialog.getByText("Repeat the new password.")).toBeVisible();
  await next.fill("1234567");
  await repeat.fill("different");
  await save.click();
  await expect(dialog.getByText("Use at least 8 characters.")).toBeVisible();
  await expect(dialog.getByText("The passwords don’t match.")).toBeVisible();
  await next.fill(NEXT);
  await repeat.fill(NEXT);

  const fault = await failNextServiceCall(page, PASSWORD_STORES);
  await save.click();
  await expect(page.getByTestId("password-service-error")).toBeVisible();
  expect(await fault.fired()).toBe(true);
  await expect(next).toHaveValue(NEXT);
  await expect(repeat).toHaveValue(NEXT);

  const held = await holdServiceStores(page, PASSWORD_STORES);
  const transactions = await page.evaluateHandle((stores) => {
    const probe = { writes: 0 };
    const original = IDBDatabase.prototype.transaction;
    const wanted = [...stores].sort().join(",");
    IDBDatabase.prototype.transaction = function (names, mode, options) {
      const actual = (Array.isArray(names) ? [...names] : [names]).sort().join(",");
      if (this.name === "dubbed-mock-auth" && mode === "readwrite" && actual === wanted) probe.writes++;
      return original.call(this, names, mode, options);
    };
    return probe;
  }, PASSWORD_STORES);
  try {
    await dialog.locator("form").evaluate((form: HTMLFormElement) => {
      form.requestSubmit();
      form.requestSubmit();
    });
    await expect(save).toBeDisabled();
    await expect(next).toBeDisabled();
    await expect(dialog).toBeVisible();
  } finally { await held.release(); }
  await expect(dialog).not.toBeVisible();
  await expect(page.getByText("Password changed", { exact: true })).toBeVisible();
  expect(await transactions.evaluate((probe) => probe.writes)).toBe(1);
  await transactions.dispose();
  await expect(page).toHaveURL(/\/settings\/account$/);
  await signOutFromMenu(page);
  await signInWith(page, DEMO_EMAIL, DEMO_PASSWORD);
  await expect(page.getByTestId("auth-error")).toBeVisible();
  await signInWith(page, DEMO_EMAIL, NEXT);
  await expect(page).toHaveURL(/\/projects$/);
});

test("sets a Google-only account's first password from the Russian phone sheet", async ({ page }) => {
  await page.setViewportSize({ width: 430, height: 844 });
  await gotoGuest(page, "/auth/google?from=sign-in", "ru");
  await submit(page).click();
  await expect(page.getByTestId("mic-heard")).toBeVisible({ timeout: 12_000 });
  await page.getByTestId("mic-finish").click();
  await expect(page).toHaveURL(/\/new$/);
  await page.goto("/settings");
  await page.getByTestId("section-row-account").click();
  await expect(page.getByTestId("password-row")).toBeVisible();
  await page.getByTestId("password-row").click();
  const dialog = page.getByTestId("password-dialog");
  await expect(dialog.getByRole("heading", { name: "Задать пароль" })).toBeVisible();
  await noHorizontalScroll(page);
  await expectNoA11yViolations(page);
  await dialog.getByLabel("Новый пароль", { exact: true }).fill(NEXT);
  await dialog.getByLabel("Повторите новый пароль", { exact: true }).fill(NEXT);
  await page.getByTestId("password-submit").click();
  await expect(dialog).not.toBeVisible();
  await expect(page.getByTestId("toaster").getByText("Пароль задан", { exact: true })).toBeVisible();

  // Enter through the phone navigation instead of the desktop account button.
  await page.getByRole("button", { name: "Открыть меню" }).click();
  await page.getByText("Выйти", { exact: true }).click();
  await expect(page).toHaveURL(/\/sign-in$/);
  await page.waitForLoadState("networkidle");
  await signInWith(page, "alex.rivera@example.com", NEXT, "ru");
  await expect(page).toHaveURL(/\/projects$/);
});
