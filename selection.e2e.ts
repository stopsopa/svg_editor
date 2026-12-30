/**
 * E2E of selection.html: picking, marquee, groups, order.
 *
 * Run only this file (add HEADLESS=true in front to run without a window):
 *   ./node_modules/.bin/playwright test selection.e2e.ts
 */
import { expect, test } from "@playwright/test";
import { colorAt, drag, galleryTests, gap, inside, openTool, smoke, whereIs } from "./e2e.helpers.ts";

test("smoke", ({ page }) => smoke(page, "selection"));

test("marquee, shift, entering and leaving a group", async ({ page }) => {
  const { canvas, at, row, click } = await openTool(page, "selection");
  const start = await at("a", 2, 4);
  const end = await at("a", 88, 30);
  await drag(page, start, end);
  await expect(canvas.getByTestId("selected")).toHaveCount(2);
  await page.keyboard.down("Shift");
  await click(await at("a", 20, 18));
  await page.keyboard.up("Shift");
  await expect(canvas.getByTestId("selected")).toHaveCount(1);
  const circle = await at("c2", 26, 8);
  await page.mouse.dblclick(circle.x, circle.y);
  await expect(row("circle#c2")).toHaveClass(/selected/);
  await expect(canvas.getByTestId("scope")).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(row("g#g")).toHaveClass(/selected/);
  await page.keyboard.press("Escape");
  await expect(canvas.getByTestId("selected")).toHaveCount(0);
});

test("group with opacity can't be ungrouped, the reason is told", async ({ page }) => {
  const { row } = await openTool(page, "selection");
  await page.evaluate(() => {
    const { editor } = window as any;
    editor.doc.root().querySelector("#g").setAttribute("opacity", "0.5");
    editor.changed(true);
  });
  await row("g#g").click();
  expect(await page.evaluate(() => (window as any).editor.actions.run("ungroup"))).toBe(false);
});

galleryTests("selection", {
  G1: {
    title: "elements stay where they were, in their color",
    check: async (page, stage) => {
      // place of the middle of the rectangle in the whole drawing: 40 + 2 * 6, 10 + 2 * 4
      const at = await whereIs(inside(stage, "circle"), 6, 14);
      const expected = await stage.locator(".area > svg").evaluate((svg) => {
        const { a, d, e, f } = (svg as SVGSVGElement).getScreenCTM() as DOMMatrix;
        return { x: a * 52 + e, y: d * 38 + f };
      });
      return gap(at, expected) < 0.5 && (await colorAt(page, at)) === "26,115,232";
    },
  },
  G2: {
    title: "red is still on the top",
    check: async (page, stage) => (await colorAt(page, await whereIs(inside(stage, "#r"), 28, 26))) === "217,48,37",
  },
});
