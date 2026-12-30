/**
 * E2E of clipmask.html: clip, mask, release.
 *
 * Run only this file (add HEADLESS=true in front to run without a window):
 *   ./node_modules/.bin/playwright test clipmask.e2e.ts
 */
import { expect, test, type Page } from "@playwright/test";
import { centreOf, colorAt, galleryTests, gap, inside, openTool, smoke, whereIs } from "./e2e.helpers.ts";

test("smoke", ({ page }) => smoke(page, "clipmask"));

const select = (page: Page, ...ids: string[]) =>
  page.evaluate((list) => {
    const { editor } = window as any;
    editor.selection.set(list.map((id) => editor.doc.root().querySelector(`#${id}`)));
  }, ids);

const run = (page: Page, id: string) => page.evaluate((name) => (window as any).editor.actions.run(name), id);

test("clip shows exactly the place under the window, release brings it back", async ({ page }) => {
  const { at, file, canvas, el } = await openTool(page, "clipmask");
  const middle = await at("photo", 25, 20);
  const corner = await at("photo", 3, 3);
  await select(page, "photo", "window");
  await run(page, "clip");
  await page.keyboard.press("Escape");
  await page.waitForTimeout(40);
  expect(await colorAt(page, middle)).not.toBe("255,255,255");
  expect(await colorAt(page, corner)).not.toBe("26,115,232");
  await expect(canvas.locator(".area clipPath")).toHaveCount(1);
  await select(page, "photo");
  await run(page, "releaseCover");
  await expect(canvas.locator(".area clipPath")).toHaveCount(0);
  expect(gap(await centreOf(el("window")), middle)).toBeLessThan(0.7);
  expect(await file()).not.toContain("clip-path");
});

test("mask makes half transparent", async ({ page }) => {
  const { at } = await openTool(page, "clipmask");
  const spot = await at("blue", 70, 20);
  await select(page, "blue", "fade");
  await run(page, "mask");
  await page.keyboard.press("Escape");
  await page.waitForTimeout(40);
  const [red] = (await colorAt(page, spot)).split(",").map(Number);
  expect(red).toBeGreaterThan(60); // paler than #1a73e8
  expect(red).toBeLessThan(200);
});

galleryTests("clipmask", {
  C1: {
    title: "chosen place is visible",
    // the yellow circle of the picture is in the middle of the window
    check: async (page, stage) => (await colorAt(page, await whereIs(inside(stage, "#p"), 20, 12))) === "251,188,4",
  },
  C2: {
    title: "line is visible in the window",
    check: async (page, stage) => (await colorAt(page, await whereIs(inside(stage, "#p"), 45, 30))) === "26,115,232",
  },
});
