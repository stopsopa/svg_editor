/**
 * E2E of transform.html: moving, scaling, rotating.
 *
 * Run only this file (add HEADLESS=true in front to run without a window):
 *   ./node_modules/.bin/playwright test transform.e2e.ts
 */
import { expect, test } from "@playwright/test";
import { centreOf, differentPixels, drag, galleryTests, gap, inside, openTool, smoke } from "./e2e.helpers.ts";

test("smoke", ({ page }) => smoke(page, "transform"));

test("moving changes numbers of the path, rotated rectangle keeps its rotation", async ({ page }) => {
  const { at, el, click } = await openTool(page, "transform");
  const from = await at("arrow", 20, 35);
  await drag(page, from, { x: from.x + 50, y: from.y - 30 });
  expect(await el("arrow").getAttribute("d")).toMatch(/^M[\d.]+ [\d.]+h24v-10l16 16l-16 16v-10h-24z$/);
  expect(gap(await at("arrow", 20, 35), from)).toBeLessThan(0.7); // numbers moved, not the units
  const middle = await at("turned", 76, 23);
  await drag(page, middle, { x: middle.x - 40, y: middle.y + 30 });
  await expect(el("turned")).toHaveAttribute("transform", "rotate(20 76 23)");
  expect(gap(await centreOf(el("turned")), { x: middle.x - 40, y: middle.y + 30 })).toBeLessThan(1);
  await click(await at("arrow", 2, 2));
});

test("arrows move by one unit whatever the zoom is", async ({ page }) => {
  const { at, el, click } = await openTool(page, "transform");
  await click(await at("arrow", 20, 35));
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Shift+ArrowUp");
  expect(await el("arrow").getAttribute("d")).toMatch(/^M11 20h24/);
});

test("apply transform: the attribute is gone, the picture is the same", async ({ page }) => {
  const { canvas, at, click, el } = await openTool(page, "transform");
  const before = await canvas.screenshot();
  await click(await at("turned", 76, 23));
  await page.getByTestId("action-applyTransform").click();
  await expect(el("turned")).not.toHaveAttribute("transform");
  await page.keyboard.press("Escape");
  await page.mouse.move(5, 5);
  await page.waitForTimeout(60);
  // edges are smoothed a bit differently, and the focus ring of the canvas is new
  expect(await differentPixels(page, before, await canvas.screenshot(), 4)).toBeLessThan(120);
});

galleryTests("transform", {
  M1: {
    title: "still rotated",
    check: async (_, stage) => /rotate\(30/.test((await inside(stage, "#x").getAttribute("transform")) as string),
  },
  M2: {
    title: "the middle stays in place",
    check: async (_, stage) => {
      const expected = await stage.locator(".area > svg").evaluate((svg) => {
        const { a, d, e, f } = (svg as SVGSVGElement).getScreenCTM() as DOMMatrix;
        return { x: a * 48 + e, y: d * 29 + f };
      });
      return gap(await centreOf(inside(stage, "#x")), expected) < 1;
    },
  },
  M3: {
    title: "steps are equal",
    check: async (_, stage) => {
      const n = ((await inside(stage, "#x").getAttribute("d")) as string).match(/[\d.]+/g)?.map(Number) as number[];
      const steps = [2, 4, 6, 8].map((i) => n[i] - n[i - 2]);
      return Math.max(...steps) - Math.min(...steps) < 0.01;
    },
  },
});
