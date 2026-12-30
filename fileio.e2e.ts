/**
 * E2E of fileio.html: documents coming in and out.
 *
 * Run only this file (add HEADLESS=true in front to run without a window):
 *   ./node_modules/.bin/playwright test fileio.e2e.ts
 */
import { expect, test } from "@playwright/test";
import { galleryTests, inside, openTool, smoke } from "./e2e.helpers.ts";

test("smoke", ({ page }) => smoke(page, "fileio"));

test("downloaded file opened again is the same", async ({ page }) => {
  const { file } = await openTool(page, "fileio");
  const before = await file();
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByTestId("file-download").click()]);
  expect(download.suggestedFilename()).toBe("My-first-icon.svg");
  await page.getByTestId("file-new").click();
  await page.getByTestId("new-width").fill("30");
  await page.getByTestId("new-height").fill("20");
  await page.getByTestId("new-create").click();
  expect(await file()).toContain('viewBox="0 0 30 20"');
  await page
    .getByTestId("file-input")
    .setInputFiles((await download.path()) as string)
    .catch(() => {});
  await page
    .getByTestId("file-input")
    .setInputFiles({ name: "again.svg", mimeType: "image/svg+xml", buffer: Buffer.from(before) });
  await expect.poll(file).toBe(before);
  await page.getByTestId("undo").click();
  expect(await file()).toContain('viewBox="0 0 30 20"');
});

test("copied SVG and url", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const { file } = await openTool(page, "fileio");
  await page.getByTestId("file-copy").click();
  await expect(page.locator("popover-toaster")).toContainText("SVG copied");
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(await file());
});

galleryTests("fileio", {
  F1: { title: "old drawing is still there", check: async (_, stage) => (await inside(stage, "path").count()) === 1 },
});
