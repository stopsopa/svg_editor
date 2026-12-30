/**
 * E2E of color.html: picker and palette.
 *
 * Run only this file (add HEADLESS=true in front to run without a window):
 *   ./node_modules/.bin/playwright test color.e2e.ts
 */
import { expect, test } from "@playwright/test";
import { galleryTests, openTool, smoke } from "./e2e.helpers.ts";

test("smoke", ({ page }) => smoke(page, "color"));

test("palette has every used color once, a click paints, the picker is one step of undo", async ({ page }) => {
  const { at, click, el, file } = await openTool(page, "color");
  await click(await at("a", 16, 29));
  const swatches = page.getByTestId("palette-fill").locator("[data-color]");
  const names = await swatches.evaluateAll((list) => list.map((e) => (e as HTMLElement).dataset.color));
  expect(names).toEqual(["tomato", "#1a73e8", "#FBBC04", "#188038", "#000000", "#ffffff", "currentColor", "none"]);
  await swatches.nth(1).click();
  await expect(el("a")).toHaveAttribute("fill", "#1a73e8");
  const before = await file();
  // dragging in the picker of the system: many "input", one "change"
  await page.getByTestId("pick-fill").evaluate((e: HTMLInputElement) => {
    for (const color of ["#111111", "#222222", "#333333"]) {
      e.value = color;
      e.dispatchEvent(new Event("input", { bubbles: true }));
    }
    e.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await expect(el("a")).toHaveAttribute("fill", "#333333");
  await page.getByTestId("undo").click();
  expect(await file()).toBe(before);
});

galleryTests("color", {
  P1: {
    title: "one color",
    check: async (_, stage) => (await stage.getByTestId("said").textContent()) === "palette: red",
  },
});
