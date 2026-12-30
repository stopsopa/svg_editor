/**
 * E2E of filter.html: shadow, glow, blur.
 *
 * Run only this file (add HEADLESS=true in front to run without a window):
 *   ./node_modules/.bin/playwright test filter.e2e.ts
 */
import { expect, test } from "@playwright/test";
import { colorAt, drag, galleryTests, inside, openTool, similarColor, smoke, whereIs } from "./e2e.helpers.ts";

test("smoke", ({ page }) => smoke(page, "filter"));

test("shadow with sliders, follows the shape, disappears with its definition", async ({ page }) => {
  const { at, click, canvas, el, file } = await openTool(page, "filter");
  await click(await at("a", 23, 27));
  const before = await file();
  await page.getByTestId("effect").selectOption("shadow");
  await expect(el("a")).toHaveAttribute("filter", "url(#shadow)");
  await page.getByTestId("effect-dx").fill("12");
  await page.getByTestId("effect-dy").fill("0");
  await page.getByTestId("effect-blur").fill("0");
  await page.getByTestId("effect-opacity").fill("1");
  expect(await colorAt(page, await at("a", 42, 27))).toBe("0,0,0");
  const region = canvas.locator(".area filter#shadow");
  const x = Number(await region.getAttribute("x"));
  const from = await at("a", 23, 27);
  const to = await at("a", 23, 32);
  await drag(page, from, to);
  expect(Number(await region.getAttribute("y"))).not.toBe(x);
  expect(await colorAt(page, await at("a", 42, 32))).toBe("0,0,0");
  await page.getByTestId("effect").selectOption("none");
  await expect(region).toHaveCount(0);
  for (let i = 0; i < 7; i += 1) {
    await page.getByTestId("undo").click();
  }
  expect(await file()).toBe(before);
});

test("custom filter is shown as custom and survives moving", async ({ page }) => {
  const { at, click, canvas } = await openTool(page, "filter");
  const spot = await at("custom", 70, 26);
  await click(spot);
  await expect(page.getByTestId("effect-custom")).toBeVisible();
  const own = canvas.locator(".area filter#own");
  const before = await own.evaluate((e) => e.outerHTML);
  await drag(page, spot, { x: spot.x + 20, y: spot.y });
  expect(await own.evaluate((e) => e.outerHTML)).toBe(before);
  await page.getByTestId("effect").selectOption("none");
  await expect(own).toHaveCount(1);
});

galleryTests("filter", {
  L1: {
    title: "far shadow is visible",
    check: async (page, stage) =>
      similarColor(await colorAt(page, await whereIs(inside(stage, "#x"), 55, 38)), "217,48,37"),
  },
  L2: {
    title: "line is visible",
    check: async (page, stage) =>
      similarColor(await colorAt(page, await whereIs(inside(stage, "#x"), 30, 26)), "26,115,232"),
  },
  L3: {
    title: "shadow on the right is grey",
    check: async (page, stage) => {
      const [red, green] = (await colorAt(page, await whereIs(inside(stage, "#y"), 85.5, 30))).split(",").map(Number);
      return red - green < 30;
    },
  },
  L4: {
    title: "filter made by hand is still there",
    check: async (_, stage) => (await inside(stage, "#own feTurbulence").count()) === 1,
  },
});
