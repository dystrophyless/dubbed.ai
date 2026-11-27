import { expect, test, type Locator, type Page } from "@playwright/test";
import { expectNoA11yViolations } from "./support/a11y";
import { createAccount, GOOD_PASSWORD, signUpToMicrophone } from "./support/auth";
import { gotoGuest, noHorizontalScroll, resetDemo } from "./support/flow";

const identity = (page: Page) => page.getByTestId("profile-identity");
const save = (page: Page) => page.getByTestId("profile-save");
const accountMenu = (page: Page) => page.getByRole("dialog", { name: "Account", exact: true });

async function openAccountMenu(page: Page) {
  await page.getByRole("button", { name: "Account", exact: true }).click();
  await expect(accountMenu(page)).toBeVisible();
}

async function expectLoadedPhoto(avatar: Locator) {
  const image = avatar.locator("img");
  await expect(image).toBeVisible();
  await expect.poll(() => image.evaluate((el) => (el as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
}

async function choosePhoto(page: Page) {
  // Make a rectangular image to exercise the square preview, using a real PNG in the file chooser.
  const png = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 64;
    canvas.height = 32;
    const context = canvas.getContext("2d")!;
    context.fillStyle = "#285aac";
    context.fillRect(0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/png").split(",")[1]!;
  });
  const pendingChooser = page.waitForEvent("filechooser");
  await page.getByTestId("photo-upload").click();
  const chooser = await pendingChooser;
  await chooser.setFiles({ name: "profile.png", mimeType: "image/png", buffer: Buffer.from(png, "base64") });
}

test("previews profile changes, keeps the draft on failure and updates the account menu in both tabs after saving", async ({ page, context }) => {
  test.setTimeout(65_000);
  const email = "profile-two-tabs@example.test";
  const name = "Jamie Rivera";
  await createAccount(page, email);
  await page.goto("/settings/profile?demo=fail:auth");
  const field = page.getByRole("textbox", { name: "Name", exact: true });
  const file = page.getByTestId("photo-input");
  const fileError = identity(page).getByTestId("photo-error");

  await expect(field).toHaveValue("");
  await expect(field).toHaveAttribute("placeholder", email);
  await expect(field).toHaveAttribute("maxlength", "40");
  await expect(identity(page).getByRole("img", { name: email })).toHaveText("P");
  await expect(save(page)).toBeHidden();
  await expectNoA11yViolations(page);

  const other = await context.newPage();
  await other.goto("/projects");
  await openAccountMenu(other);
  await expect(accountMenu(other).getByText(email, { exact: true })).toBeVisible();

  await file.setInputFiles({ name: "unsupported.gif", mimeType: "image/gif", buffer: Buffer.from("GIF89a") });
  await expect(fileError).toHaveRole("alert");
  await expect(fileError).toHaveText("Choose a JPG, PNG or WebP image.");
  await expect(save(page)).toBeHidden();
  await file.setInputFiles({ name: "oversize.png", mimeType: "image/png", buffer: Buffer.alloc(6 * 1024 * 1024) });
  await expect(fileError).toContainText("Choose one up to 5 MB.");
  await expect(identity(page).locator("img")).toHaveCount(0);
  await expect(save(page)).toBeHidden();

  await field.fill(`  ${name}  `);
  await choosePhoto(page);
  const avatar = identity(page).getByRole("img", { name, exact: true });
  await expectLoadedPhoto(avatar);
  expect(await avatar.locator("img").evaluate((image: HTMLImageElement) => ({ width: image.naturalWidth, height: image.naturalHeight })))
    .toEqual({ width: 256, height: 256 });
  await expect.poll(() => avatar.evaluate((element) => {
    const { width, height } = element.getBoundingClientRect();
    return Math.abs(width - height);
  })).toBeLessThan(1);
  await expect(fileError).toHaveCount(0);
  await expect(save(page)).toBeEnabled();
  await expect(accountMenu(other).getByText(email, { exact: true })).toBeVisible();

  await field.press("Enter");
  await expect(page.getByTestId("profile-save-error")).toContainText("Nothing was changed. Try again.");
  await expect(field).toHaveValue(`  ${name}  `);
  await expectLoadedPhoto(avatar);
  await expect(accountMenu(other).getByText(email, { exact: true })).toBeVisible();
  await expectNoA11yViolations(page);

  await save(page).click();
  await expect(page.getByTestId("toaster")).toContainText("Profile saved");
  await expect(field).toHaveValue(name);
  await expect(save(page)).toBeHidden();
  await expect(accountMenu(other).getByText(name, { exact: true })).toBeVisible();
  await expectLoadedPhoto(accountMenu(other).getByRole("img", { name, exact: true }));
  await openAccountMenu(page);
  await expect(accountMenu(page).getByText(name, { exact: true })).toBeVisible();
  await expectLoadedPhoto(accountMenu(page).getByRole("img", { name, exact: true }));
  await expectNoA11yViolations(page);
  await page.keyboard.press("Escape");
  await expect(accountMenu(page)).toHaveCount(0);

  await field.fill("Discard this draft");
  await page.getByTestId("photo-remove").click();
  await page.getByTestId("profile-discard").click();
  await expect(field).toHaveValue(name);
  await expectLoadedPhoto(avatar);
  await expect(save(page)).toBeHidden();

  await page.getByTestId("photo-remove").click();
  await save(page).click();
  const otherAvatar = accountMenu(other).getByRole("img", { name, exact: true });
  await expect(otherAvatar).toHaveText("JR");
  await expect(otherAvatar.locator("img")).toHaveCount(0);
  await page.reload();
  await expect(field).toHaveValue(name);
  await expect(avatar).toHaveText("JR");

  await field.fill("");
  await save(page).click();
  await expect(accountMenu(other).getByText(email, { exact: true })).toBeVisible();
  await expect(accountMenu(other).getByText(name, { exact: true })).toHaveCount(0);
  await other.close();
});

test("rejects a broken image, releases replaced previews and ignores a crop finishing after navigation", async ({ page }) => {
  type ProfileWindow = Window & { profileUrls?: Set<string>; releaseProfileCrop?: () => void };
  await page.addInitScript(() => {
    const active = new Set<string>();
    (window as ProfileWindow).profileUrls = active;
    const create = URL.createObjectURL.bind(URL);
    const revoke = URL.revokeObjectURL.bind(URL);
    URL.createObjectURL = (blob) => { const url = create(blob); active.add(url); return url; };
    URL.revokeObjectURL = (url) => { active.delete(url); revoke(url); };
  });
  await resetDemo(page, "", "/settings/profile");
  const activeUrls = () => page.evaluate(() => (window as ProfileWindow).profileUrls?.size ?? 0);
  await choosePhoto(page);
  await expect.poll(activeUrls).toBe(1);
  await page.getByTestId("photo-input").setInputFiles({ name: "broken.png", mimeType: "image/png", buffer: Buffer.from("not an image") });
  await expect(page.getByTestId("photo-error")).toContainText("This image couldn’t be opened.");
  await expect.poll(activeUrls).toBe(1);
  await choosePhoto(page);
  await expect.poll(activeUrls).toBe(1);
  await page.getByTestId("profile-discard").click();
  await expect.poll(activeUrls).toBe(0);
  await page.evaluate(() => {
    const decode = createImageBitmap;
    window.createImageBitmap = (async (...args: Parameters<typeof createImageBitmap>) => {
      const bitmap = await decode(...args);
      return new Promise<ImageBitmap>((resolve) => {
        (window as ProfileWindow).releaseProfileCrop = () => resolve(bitmap);
      });
    }) as typeof createImageBitmap;
  });
  await choosePhoto(page);
  await expect.poll(() => page.evaluate(() => typeof (window as ProfileWindow).releaseProfileCrop)).toBe("function");
  await page.getByTestId("section-nav-account").click();
  await expect(page).toHaveURL("/settings/account");
  await page.evaluate(() => (window as ProfileWindow).releaseProfileCrop?.());
  await expect.poll(activeUrls).toBe(0);
  await page.getByTestId("section-nav-profile").click();
  await expect(identity(page).locator("img")).toHaveCount(0);
  await expect(save(page)).toHaveCount(0);
  await expectNoA11yViolations(page);
});

test.describe("Profile on a Russian touch screen", () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

  test("opens the profile from the section list and saves a name from the phone field", async ({ page }) => {
    await gotoGuest(page, "/sign-up", "ru");
    await signUpToMicrophone(page, "profile-phone@example.test", GOOD_PASSWORD, "ru");
    await expect(page.getByTestId("mic-heard")).toBeVisible({ timeout: 25_000 });
    await page.getByTestId("mic-finish").click();
    await expect(page).toHaveURL(/\/new$/);
    await page.goto("/settings");
    await page.getByTestId("section-row-profile").click();
    const field = page.getByRole("textbox", { name: "Имя", exact: true });
    await expect(field).toBeVisible();
    const bodySize = await field.evaluate((input: HTMLInputElement) => {
      const label = Array.from(input.labels ?? []).find((el) => el.getBoundingClientRect().width > 1);
      if (!label) throw new Error("Expected a visible name label");
      return getComputedStyle(label).fontSize;
    });
    await expect(field).toHaveCSS("font-size", bodySize);
    await field.click();
    await expect(field).toHaveCSS("font-size", "16px");
    await field.fill("Валерия Ильина");
    await expect(save(page)).toHaveAccessibleName("Сохранить изменения");
    await noHorizontalScroll(page);
    await expectNoA11yViolations(page);
    await save(page).click();
    await expect(page.getByTestId("toaster")).toContainText("Профиль сохранён");
    await expect(identity(page).getByRole("img", { name: "Валерия Ильина" })).toHaveText("ВИ");
  });
});
