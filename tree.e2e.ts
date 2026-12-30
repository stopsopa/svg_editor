/**
 * E2E of tree.html: layers panel.
 *
 * Run only this file (add HEADLESS=true in front to run without a window):
 *   ./node_modules/.bin/playwright test tree.e2e.ts
 */
import { expect, test } from "@playwright/test";
import { colorAt, galleryTests, inside, openTool, smoke, whereIs } from "./e2e.helpers.ts";

test("smoke", ({ page }) => smoke(page, "tree"));

test("covered, empty and invisible elements can be selected", async ({ page }) => {
  const { canvas, row } = await openTool(page, "tree");
  await row("circle#covered").click();
  await expect(canvas.getByTestId("selected")).toHaveCount(1);
  await row("g#empty").click();
  await expect(row("g#empty")).toHaveClass(/selected/);
  await expect(row("linearGradient#sun")).toHaveCount(1);
  await row("g#house").getByTestId("tree-children").click();
  await expect(canvas.getByTestId("selected")).toHaveCount(2);
});

test("dragging changes order and parent, impossible places refuse", async ({ page }) => {
  const { file, row } = await openTool(page, "tree");
  await row("circle#covered").dragTo(row("g#house"), { targetPosition: { x: 90, y: 13 } });
  expect(await file()).toMatch(/<g id="house">.*id="covered".*<\/g>/);
  const before = await file();
  await row("g#house").dragTo(row("path#roof"), { targetPosition: { x: 90, y: 3 } });
  expect(await file()).toBe(before);
  await page.getByTestId("undo").click();
  expect(await file()).not.toBe(before);
});

test("hidden while working: not visible, not written", async ({ page }) => {
  const { at, file, row } = await openTool(page, "tree");
  const before = await file();
  const spot = await at("wall", 50, 30);
  expect(await colorAt(page, spot)).toBe("26,115,232");
  await row("rect#wall").getByTestId("tree-hide").click();
  await row("circle#covered").click();
  await page.keyboard.press("Escape");
  expect(await colorAt(page, spot)).toBe("251,188,4");
  expect(await file()).toBe(before);
});

test("wrong id is refused with a reason", async ({ page }) => {
  const { file, row } = await openTool(page, "tree");
  const before = await file();
  await row("rect#wall").locator(".tree-name").dblclick();
  await page.getByTestId("tree-rename").fill("roof");
  await page.keyboard.press("Enter");
  await expect(page.locator("popover-toaster")).toContainText("already used");
  expect(await file()).toBe(before);
});

galleryTests("tree", {
  T1: {
    title: "circle keeps its color",
    check: async (page, stage) => (await colorAt(page, await whereIs(inside(stage, "circle"), 50, 30))) === "249,171,0",
  },
  T2: {
    title: "the second circle keeps its color",
    check: async (page, stage) =>
      (await colorAt(page, await whereIs(inside(stage, "circle").nth(1), 72, 30))) === "24,128,56",
  },
});
