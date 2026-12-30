/**
 * E2E of style.html: thickness, ends, dashes, many shapes at once.
 *
 * Run only this file (add HEADLESS=true in front to run without a window):
 *   ./node_modules/.bin/playwright test style.e2e.ts
 */
import { expect, test } from "@playwright/test";
import { galleryTests, inside, openTool, smoke } from "./e2e.helpers.ts";

test("smoke", ({ page }) => smoke(page, "style"));

test("thickness from the list and any other, for all selected shapes", async ({ page }) => {
  const { at, el, click } = await openTool(page, "style");
  await click(await at("a", 30, 14));
  await page.getByTestId("width-8").click();
  await expect(el("a")).toHaveAttribute("stroke-width", "8");
  await page.keyboard.press("Escape");
  await page.getByTestId("canvas").focus();
  await page.keyboard.press("ControlOrMeta+a");
  await expect(page.getByTestId("source-stroke-width")).toHaveText("different values");
  await page.getByTestId("prop-stroke-width").fill("4.5");
  await page.getByTestId("prop-stroke-width").press("Enter");
  await expect(el("a")).toHaveAttribute("stroke-width", "4.5");
  await expect(el("b")).toHaveAttribute("stroke-width", "4.5");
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
