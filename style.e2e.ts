/**
 * E2E of style.html: thickness, ends, dashes, many shapes at once.
 *
 * Run only this file (add HEADLESS=true in front to run without a window):
 *   ./node_modules/.bin/playwright test style.e2e.ts
 */
import { expect, test } from "@playwright/test";
import { galleryTests, inside, openTool, smoke } from "./e2e.helpers.ts";

test("smoke", ({ page }) => smoke(page, "style"));

test("thickness for all selected shapes", async ({ page }) => {
  const { at, el, click } = await openTool(page, "style");
  await click(await at("a", 30, 14));
  await page.getByTestId("prop-stroke-width").fill("8");
  await expect(el("a")).toHaveAttribute("stroke-width", "8");
  await page.keyboard.press("Escape");
  await page.getByTestId("canvas").focus();
  await page.keyboard.press("ControlOrMeta+a");
  await expect(page.getByTestId("source-stroke-width")).toHaveText("different values");
  await page.getByTestId("prop-stroke-width").fill("4.5");
  await expect(el("a")).toHaveAttribute("stroke-width", "4.5");
  await expect(el("b")).toHaveAttribute("stroke-width", "4.5");
});

test("thickness slider: from 0 to the shorter side, live while dragging, one undo", async ({ page }) => {
  const { at, el, click, file } = await openTool(page, "style");
  await click(await at("a", 30, 14));
  const before = await file();
  const slider = page.getByTestId("prop-stroke-width");
  // the document is 100 x 60
  await expect(slider).toHaveAttribute("min", "0");
  await expect(slider).toHaveAttribute("max", "60");
  const box = await slider.boundingBox();
  const { x, y, width, height } = box as NonNullable<typeof box>;
  await page.mouse.move(x + width * 0.2, y + height / 2);
  await page.mouse.down();
  await page.mouse.move(x + width * 0.5, y + height / 2, { steps: 4 });
  const live = Number(await el("a").getAttribute("stroke-width"));
  expect(Math.abs(live - 30)).toBeLessThan(2);
  await expect(page.getByTestId("stroke-width-value")).toHaveText(String(live));
  await page.mouse.move(x + width + 20, y + height / 2, { steps: 4 });
  await page.mouse.up();
  await expect(el("a")).toHaveAttribute("stroke-width", "60");
  await page.getByTestId("undo").click();
  expect(await file()).toBe(before);
});

test("ends, corners, dashes, transparency", async ({ page }) => {
  const { at, el, click } = await openTool(page, "style");
  await click(await at("b", 74, 30));
  await page.getByTestId("prop-stroke-linecap").selectOption("round");
  await page.getByTestId("prop-stroke-linejoin").selectOption("bevel");
  await page.getByTestId("prop-stroke-dasharray").fill("4 2");
  await page.getByTestId("prop-stroke-dasharray").press("Enter");
  await page.getByTestId("prop-opacity").fill("0.5");
  await expect(el("b")).toHaveAttribute("stroke-linecap", "round");
  await expect(el("b")).toHaveAttribute("stroke-linejoin", "bevel");
  await expect(el("b")).toHaveAttribute("stroke-dasharray", "4 2");
  await expect(el("b")).toHaveAttribute("opacity", "0.5");
});

galleryTests("style", {
  W1: {
    title: "thickness stays 12",
    check: async (_, stage) => (await inside(stage, "#x").getAttribute("stroke-width")) === "12",
  },
});
