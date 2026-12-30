/**
 * E2E of boolean.html: areas counted on really painted pixels.
 *
 * Run only this file (add HEADLESS=true in front to run without a window):
 *   ./node_modules/.bin/playwright test boolean.e2e.ts
 */
import { expect, test, type Page } from "@playwright/test";
import { colorAt, galleryTests, inside, openTool, smoke, whereIs } from "./e2e.helpers.ts";

test("smoke", ({ page }) => smoke(page, "boolean"));

const select = (page: Page, ...ids: string[]) =>
  page.evaluate((list) => {
    const { editor } = window as any;
    editor.selection.set(list.map((id) => editor.doc.root().querySelector(`#${id}`)));
  }, ids);

const BLUE = "26,115,232";

test("four operations: what is painted where", async ({ page }) => {
  const expected: Record<string, boolean[]> = {
    // only a, both, only b
    unite: [true, true, true],
    subtract: [true, false, false],
    intersect: [false, true, false],
    exclude: [true, false, true],
  };
  for (const [operation, painted] of Object.entries(expected)) {
    const { at, canvas } = await openTool(page, "boolean");
    const spots = [await at("a", 20, 30), await at("a", 38, 30), await at("a", 55, 30)];
    await select(page, "a", "b");
    await page.getByTestId(`action-${operation}`).click();
    await expect(canvas.locator(".area circle")).toHaveCount(0);
    await page.keyboard.press("Escape");
    await page.mouse.move(5, 5);
    await page.waitForTimeout(40);
    const colors = [];
    for (const spot of spots) {
      colors.push((await colorAt(page, spot)) === BLUE);
    }
    expect(colors, operation).toEqual(painted);
  }
});

test("nothing in common: both disappear, one undo brings them back", async ({ page }) => {
  const { file, canvas } = await openTool(page, "boolean");
  const before = await file();
  await select(page, "a", "star");
  await page.getByTestId("action-intersect").click();
  await expect(canvas.locator(".area svg > *")).toHaveCount(1);
  await page.getByTestId("undo").click();
  expect(await file()).toBe(before);
});

galleryTests("boolean", {
  B1: {
    title: "yellow part stays in its place",
    check: async (page, stage) => (await colorAt(page, await whereIs(inside(stage, "#a"), 68, 45))) === BLUE,
  },
  B2: {
    title: "hole is still a hole",
    check: async (page, stage) => (await colorAt(page, await whereIs(inside(stage, "#a"), 32, 30))) !== BLUE,
  },
});
