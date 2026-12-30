/**
 * E2E of shapes.html: drawing and conversion to paths.
 *
 * Run only this file (add HEADLESS=true in front to run without a window):
 *   ./node_modules/.bin/playwright test shapes.e2e.ts
 */
import { expect, test } from "@playwright/test";
import {
  centreOf,
  colorAt,
  differentPixels,
  drag,
  galleryTests,
  gap,
  inside,
  openTool,
  smoke,
  whereIs,
} from "./e2e.helpers.ts";

test("smoke", ({ page }) => smoke(page, "shapes"));

test("drawing with modifiers", async ({ page }) => {
  const { canvas, at } = await openTool(page, "shapes");
  const from = await at("card", 50, 5);
  await drag(page, from, { x: from.x + 100, y: from.y + 40 }, ["Shift"]);
  const rect = canvas.locator(".area rect").nth(1);
  expect(await rect.getAttribute("width")).toBe(await rect.getAttribute("height"));
  await page.keyboard.press("e");
  const middle = await at("card", 88, 50);
  await drag(page, middle, { x: middle.x + 30, y: middle.y + 20 }, ["Alt"]);
  expect(gap(await centreOf(canvas.locator(".area ellipse")), middle)).toBeLessThan(1);
});

test("every shape converted to a path looks the same", async ({ page }) => {
  const { canvas, el } = await openTool(page, "shapes");
  await page.getByTestId("tool-select").click();
  for (const id of ["card", "dot", "star"]) {
    await page.evaluate((target) => {
      const { editor } = window as any;
      editor.selection.set([editor.doc.root().querySelector(`#${target}`)]);
    }, id);
    await page.evaluate(() => (window as any).editor.selection.clear());
    const before = await canvas.screenshot();
    await page.evaluate((target) => {
      const { editor } = window as any;
      editor.selection.set([editor.doc.root().querySelector(`#${target}`)]);
      editor.actions.run("toPath");
      editor.selection.clear();
    }, id);
    await page.waitForTimeout(40);
    expect(await el(id).evaluate((e) => e.localName)).toBe("path");
    expect(await differentPixels(page, before, await canvas.screenshot()), id).toBeLessThan(30);
  }
});

galleryTests("shapes", {
  H1: {
    title: "corners are round",
    // very close to the corner, outside of the round one
    check: async (page, stage) => (await colorAt(page, await whereIs(inside(stage, "path"), 21, 11))) !== "26,115,232",
  },
  H2: {
    title: "id, color and place are kept",
    check: async (page, stage) =>
      (await inside(stage, "path#sun").count()) === 1 &&
      (await colorAt(page, await whereIs(inside(stage, "path"), 40, 0))) === "249,171,0",
  },
  H3: {
    title: "outline is the one the browser draws",
    // an ellipse 60 x 30
    check: async (_, stage) =>
      Math.abs((await inside(stage, "path").evaluate((e: SVGPathElement) => e.getTotalLength())) - 145.3) < 1,
  },
});
