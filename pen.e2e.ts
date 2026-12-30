/**
 * E2E of pen.html: drawing with the real mouse.
 *
 * Run only this file (add HEADLESS=true in front to run without a window):
 *   ./node_modules/.bin/playwright test pen.e2e.ts
 */
import { expect, test } from "@playwright/test";
import { drag, galleryTests, inside, openTool, smoke } from "./e2e.helpers.ts";

test("smoke", ({ page }) => smoke(page, "pen"));

test("triangle, curve, taking back, continuing an open path", async ({ page }) => {
  const { canvas, at, click, el } = await openTool(page, "pen");
  // the only path is selected by continuing it from its end
  await page.keyboard.press("v");
  await click(await at("start", 17.5, 32.5));
  await page.keyboard.press("p");
  await click(await at("start", 25, 20));
  await click(await at("start", 40, 45));
  await click(await at("start", 60, 45));
  await page.keyboard.press("Backspace");
  await page.keyboard.press("Enter");
  expect(await el("start").getAttribute("d")).toMatch(/^M10 45 ?L25 20 ?L(40|39\.9|40\.1)/);
  await expect(canvas.locator(".area path")).toHaveCount(1);

  await page.keyboard.press("p");
  const spots = [await at("start", 60, 10), await at("start", 90, 10), await at("start", 75, 30)];
  for (const spot of spots) {
    await click(spot);
  }
  await expect(canvas.getByTestId("rubber-band")).toHaveCount(1);
  await click(spots[0]);
  const drawn = canvas.locator(".area path").nth(1);
  expect(await drawn.getAttribute("d")).toMatch(/Z$/);
  await page.getByTestId("undo").click();
  await expect(canvas.locator(".area path")).toHaveCount(1);
});

test("a click with a trembling hand makes a corner, a drag makes a curve", async ({ page }) => {
  const { canvas, at } = await openTool(page, "pen");
  const a = await at("start", 50, 10);
  const b = await at("start", 80, 10);
  await drag(page, a, { x: a.x + 2, y: a.y + 1 });
  await drag(page, b, { x: b.x, y: b.y + 40 });
  await page.keyboard.press("Enter");
  const d = (await canvas.locator(".area path").nth(1).getAttribute("d")) as string;
  const n = d.match(/-?[\d.]+/g)?.map(Number) as number[];
  expect(d).toContain("C");
  expect([n[2], n[3]]).toEqual([n[0], n[1]]); // first handle doesn't exist
});

test("choosing another tool keeps what was drawn, escape drops it", async ({ page }) => {
  const { canvas, at, click } = await openTool(page, "pen");
  await click(await at("start", 50, 10));
  await click(await at("start", 80, 10));
  await page.keyboard.press("v");
  await expect(canvas.locator(".area path")).toHaveCount(2);
  await page.keyboard.press("p");
  await click(await at("start", 50, 40));
  await click(await at("start", 80, 50));
  await page.keyboard.press("Escape");
  await expect(canvas.locator(".area path")).toHaveCount(2);
});

galleryTests("pen", {
  N1: {
    title: "only straight lines",
    check: async (_, stage) => (await stage.getByTestId("said").textContent()) === "commands: MLL",
  },
  N2: {
    title: "first curve stays",
    check: async (_, stage) =>
      /^M20 45 ?C20 10 80 10 80 45/.test((await inside(stage, "path").getAttribute("d")) as string),
  },
  N3: {
    title: "no empty segment",
    check: async (_, stage) => (await stage.getByTestId("said").textContent()) === "commands: MLL",
  },
});
