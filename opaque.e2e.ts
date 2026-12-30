/**
 * E2E of opaque.html: elements without tools are only moved from the outside.
 *
 * Run only this file (add HEADLESS=true in front to run without a window):
 *   ./node_modules/.bin/playwright test opaque.e2e.ts
 */
import { expect, test } from "@playwright/test";
import { centreOf, drag, galleryTests, gap, inside, openTool, smoke, whereIs } from "./e2e.helpers.ts";

test("smoke", ({ page }) => smoke(page, "opaque"));

test("moving and scaling change only transform, nothing inside", async ({ page }) => {
  const { at, el, file } = await openTool(page, "opaque");
  const clean = (text: string) => text.replace(/ transform="[^"]*"/g, "");
  const before = await file();
  for (const [id, x, y] of [
    ["switch", 75, 18],
    ["two", 42, 18],
    ["one", 14, 18],
  ] as const) {
    const from = await at(id, x, y);
    await drag(page, from, { x: from.x + 25, y: from.y + 15 });
    expect(gap(await at(id, x, y), { x: from.x + 25, y: from.y + 15 }), id).toBeLessThan(0.7);
  }
  expect(clean(await file())).toBe(clean(before));
  await expect(el("two")).toHaveAttribute("transform", /^translate\(.+\) rotate\(15 42 18\)$/);
});

test("box is dashed, there are no points to edit", async ({ page }) => {
  const { canvas, at, row } = await openTool(page, "opaque");
  await row("switch#switch").click();
  await expect(canvas.locator('[data-testid="selected"][data-kind="opaque"]')).toHaveCount(1);
  const spot = await at("switch", 75, 18);
  await page.mouse.dblclick(spot.x, spot.y);
  await expect(canvas.locator('[data-hit="anchor"]')).toHaveCount(0);
  await expect(row("text#letters").locator(".tree-badge")).toHaveCount(1);
});

test("animations stand still at their beginning", async ({ page }) => {
  const { el } = await openTool(page, "opaque");
  const first = await centreOf(el("moving"));
  await page.waitForTimeout(400);
  expect(gap(await centreOf(el("moving")), first)).toBeLessThan(0.01);
  expect(gap(first, await whereIs(el("moving"), 20, 46))).toBeLessThan(0.5);
});

galleryTests("opaque", {
  Q1: {
    title: "numbers inside are the same",
    check: async (_, stage) => (await inside(stage, "text").getAttribute("x")) === "20 34 48",
  },
});
