import { expect, test, type Page } from "@playwright/test";
import { expectNoA11yViolations } from "./support/a11y";
import { createAccount, GOOD_PASSWORD, signInWith, signUpToMicrophone } from "./support/auth";
import { gotoGuest, noHorizontalScroll, uploadScene } from "./support/flow";

/** Simulate one unavailable auth write after the summary has already loaded. */
async function failNextAccountWrite(page: Page) {
  await page.evaluate(() => {
    const transaction = IDBDatabase.prototype.transaction;
    IDBDatabase.prototype.transaction = function (this: IDBDatabase, stores, mode, options) {
      if (this.name === "dubbed-mock-auth" && mode === "readwrite" && [stores].flat().includes("accounts")) {
        IDBDatabase.prototype.transaction = transaction;
        throw new DOMException("simulated failure", "UnknownError");
      }
      return transaction.call(this, stores, mode, options);
    };
  });
}

test("deletes an account with preparation underway, signs out another tab and welcomes the same email without credits", async ({ page, context }) => {
  test.setTimeout(90_000);
  const email = "delete-and-register@example.test";
  await createAccount(page, email);
  await page.goto("/new?demo=speed:0.1");
  await uploadScene(page);
  await expect(page.getByTestId("new-dub")).toHaveAttribute("data-state", "ready", { timeout: 20_000 });
  await page.getByTestId("cost-button").click();
  await expect(page).toHaveURL(/\/projects\/[^/]+\/processing$/);
  const oldDataDb = await page.evaluate(async () => (await indexedDB.databases())
    .find(({ name }) => name?.startsWith("dubbed-mock-") && name !== "dubbed-mock-auth")?.name);
  expect(oldDataDb).toBeDefined();

  const other = await context.newPage();
  await other.clock.install();
  await other.goto("/projects");
  await expect(other.getByTestId("project-card")).toHaveCount(1);
  await page.goto("/settings/account?demo=fail:auth");
  await page.getByTestId("delete-open").click();
  const dialog = page.getByRole("alertdialog", { name: "Delete your account?" });
  const confirm = dialog.getByTestId("delete-confirm");
  const summaryError = dialog.getByTestId("delete-summary-error");
  await expect(summaryError).toContainText("Couldn’t check what will be deleted");
  await expect(confirm).toBeDisabled();
  await expectNoA11yViolations(page);
  await summaryError.getByRole("button", { name: "Try again" }).click();
  const summary = dialog.getByTestId("delete-summary");
  await expect(summary).toContainText("1 project with its takes and results");
  await expect(summary).toContainText("120 credits — not refundable");
  await expect(summary).toContainText("1 project is being prepared — preparation will stop");
  await expect(dialog.locator("input")).toHaveCount(0);
  await expectNoA11yViolations(page);

  await other.goto("/new");
  await uploadScene(other);
  await expect(other.getByTestId("new-dub")).toHaveAttribute("data-state", "ready");
  await expect(summary).toContainText("2 projects with their takes and results");
  await other.goto("/projects");
  await expect(other.getByTestId("project-card")).toHaveCount(2);

  await failNextAccountWrite(page);
  await confirm.click();
  await expect(dialog.getByTestId("delete-service-error")).toContainText("Nothing was deleted. Try again.");
  await expect(page).toHaveURL(/\/settings\/account$/);
  await expect(other.getByTestId("project-card")).toHaveCount(2);
  await expectNoA11yViolations(page);

  // Hold the same browser lock in the second tab, then queue deletion before the due settlement.
  const gateName = `dubbed:account-data:${oldDataDb!.slice("dubbed-mock-".length)}`;
  type GateWindow = Window & { releaseDeleteGate?: () => void };
  await other.evaluate((name) => new Promise<void>((acquired) => {
    void navigator.locks.request(name, async () => {
      await new Promise<void>((release) => {
        (window as GateWindow).releaseDeleteGate = release;
        acquired();
      });
    });
  }), gateName);
  const queued = () => other.evaluate(async (name) =>
    (await navigator.locks.query()).pending?.filter((entry) => entry.name === name).length ?? 0, gateName);
  try {
    await page.evaluate(() => {
      const original = IDBDatabase.prototype.transaction;
      IDBDatabase.prototype.transaction = function (this: IDBDatabase, stores, mode, options) {
        const names = [stores].flat();
        if (this.name === "dubbed-mock-auth" && mode === "readwrite" && names.includes("accounts") && names.includes("photos")) {
          sessionStorage.setItem("test.delete-writes", String(Number(sessionStorage.getItem("test.delete-writes") ?? 0) + 1));
        }
        return original.call(this, stores, mode, options);
      };
    });
    await confirm.evaluate((button: HTMLButtonElement) => { button.click(); button.click(); });
    await expect(confirm).toBeDisabled();
    await expect(confirm).toHaveText("Deleting…");
    await expect(dialog.getByRole("button", { name: "Cancel" })).toBeDisabled();
    await expect.poll(queued).toBe(1);
    await other.evaluate((name) => {
      const original = IDBDatabase.prototype.transaction;
      IDBDatabase.prototype.transaction = function (this: IDBDatabase, stores, mode, options) {
        if (this.name === name && mode === "readwrite" && [stores].flat().includes("history")) {
          sessionStorage.setItem("test.settlement-after-deletion", "started");
        }
        return original.call(this, stores, mode, options);
      };
    }, oldDataDb);
    await other.clock.fastForward(300_000);
    await expect.poll(queued).toBeGreaterThan(1);
    await expect(dialog).toBeVisible();
  } finally {
    await other.evaluate(() => (window as GateWindow).releaseDeleteGate?.());
  }
  await expect(page).toHaveURL(/\/sign-in$/);
  const notice = page.getByTestId("auth-notice");
  await expect(notice).toHaveAttribute("data-kind", "account-deleted");
  expect(await page.evaluate(() => sessionStorage.getItem("test.delete-writes"))).toBe("1");
  await expect(notice).toContainText("Your account and everything in it were removed.");
  await expectNoA11yViolations(page);
  await expect(other).toHaveURL(/\/sign-in\?next=/);
  await expect(other.getByTestId("signin-form")).toBeVisible();
  expect(await other.evaluate(() => sessionStorage.getItem("test.settlement-after-deletion"))).toBeNull();
  await expect(other.getByTestId("auth-notice")).toHaveCount(0);
  await expect.poll(() => page.evaluate(async (name) => (await indexedDB.databases()).some((database) => database.name === name), oldDataDb)).toBe(false);
  await other.close();

  await page.reload();
  await expect(page.getByTestId("signin-form")).toBeVisible();
  await expect(notice).toHaveCount(0);
  await signInWith(page, email, GOOD_PASSWORD);
  await expect(page.getByTestId("auth-error")).toContainText("Email or password is wrong");

  await page.goto("/sign-up");
  await expect(page.getByText("New accounts get 120 credits — about two minutes of dubbing.")).toBeVisible();
  await signUpToMicrophone(page, email);
  await expect(page.getByTestId("mic-heard")).toBeVisible({ timeout: 25_000 });
  await page.getByTestId("mic-finish").click();
  await expect(page).toHaveURL(/\/new$/);
  await expect(page.getByTestId("toaster")).toContainText("Welcome to Dubbed!");
  await page.goto("/credits");
  await expect(page.getByTestId("credits-balance")).toContainText("Buy a pack to dub your next scene");
  await expect(page.getByTestId("credits-history-empty")).toBeVisible();
  await expect(page.getByTestId("history-row")).toHaveCount(0);
  await page.goto("/projects");
  await expect(page.getByText("No projects yet", { exact: true })).toBeVisible();
});

test("Russian phone sheet shows the deletion summary, allows cancellation and confirms deletion in Russian", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await gotoGuest(page, "/sign-up", "ru");
  await signUpToMicrophone(page, "delete-phone@example.test", GOOD_PASSWORD, "ru");
  await expect(page.getByTestId("mic-heard")).toBeVisible({ timeout: 25_000 });
  await page.getByTestId("mic-finish").click();
  await expect(page).toHaveURL(/\/new$/);
  await page.goto("/settings");
  await page.getByTestId("section-row-account").click();
  await page.getByTestId("delete-row").click();
  const dialog = page.getByRole("alertdialog", { name: "Удалить аккаунт?" });
  await expect(dialog.getByTestId("delete-summary")).toContainText("120 кредитов — без возврата");
  await noHorizontalScroll(page);
  await expectNoA11yViolations(page);
  await dialog.getByRole("button", { name: "Отмена", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page).toHaveURL(/\/settings\/account$/);

  await page.getByTestId("delete-row").click();
  await dialog.getByRole("button", { name: "Удалить аккаунт", exact: true }).click();
  await expect(page).toHaveURL(/\/sign-in$/);
  await expect(page.getByTestId("auth-notice")).toContainText("Аккаунт удалён");
  await noHorizontalScroll(page);
  await expectNoA11yViolations(page);
});
