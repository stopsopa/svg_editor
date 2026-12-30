/**
 * E2E of text.html: writing, lines, alignment, complex text.
 *
 * Run only this file (add HEADLESS=true in front to run without a window):
 *   ./node_modules/.bin/playwright test text.e2e.ts
 */
import { expect, test, type Page } from "@playwright/test";
import { centreOf, galleryTests, gap, inside, openTool, smoke, dragNumber } from "./e2e.helpers.ts";

test("smoke", ({ page }) => smoke(page, "text"));

const editor = (page: Page) => page.getByTestId("text-editor");

test("click, type, two lines, one undo", async ({ page }) => {
  const { canvas, at, click, file } = await openTool(page, "text");
  const before = await file();
  await click(await at("simple", 60, 20));
  await expect(editor(page)).toBeFocused();
  await page.keyboard.type("a <b> & v");
  await page.keyboard.press("Enter");
  await page.keyboard.type("two");
  await page.keyboard.press("ControlOrMeta+Enter");
  const created = canvas.locator(".area text").nth(2);
  await expect(created.locator("tspan")).toHaveText(["a <b> & v", "two"]);
  const [first, second] = [
    await created.locator("tspan").nth(0).boundingBox(),
    await created.locator("tspan").nth(1).boundingBox(),
  ];
  expect((second?.y as number) - (first?.y as number)).toBeGreaterThan(20);
  await expect(canvas).toHaveAttribute("data-tool", "select");
  await page.getByTestId("undo").click();
  expect(await file()).toBe(before);
});

test("double click edits, escape leaves the tool, an empty text disappears", async ({ page }) => {
  const { canvas, at, el, click } = await openTool(page, "text");
  await page.keyboard.press("v");
  await page.getByTestId("tool-select").click();
  const spot = await at("simple", 25, 18);
  await page.mouse.dblclick(spot.x, spot.y);
  await expect(editor(page)).toHaveValue("Hello");
  await page.keyboard.type("Bye");
  await expect(el("simple")).toHaveText("Bye");
  const field = await editor(page).boundingBox();
  const text = await el("simple").boundingBox();
  expect(Math.abs((field?.y as number) - ((text?.y as number) + (text?.height as number)) - 10)).toBeLessThan(3);
  await click(await at("simple", 90, 5));
  await expect(editor(page)).toHaveCount(0);
  await expect(el("simple")).toHaveText("Bye");
  await page.mouse.dblclick(spot.x, spot.y);
  await editor(page).fill("");
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(canvas.locator(".area text")).toHaveCount(1);
  await page.getByTestId("undo").click();
  await expect(el("simple")).toHaveText("Bye");
});

test("complex text doesn't open and isn't changed", async ({ page }) => {
  const { at, file } = await openTool(page, "text");
  await page.getByTestId("tool-select").click();
  const before = await file();
  const spot = await at("complex", 14, 46);
  await page.mouse.dblclick(spot.x, spot.y);
  await expect(editor(page)).toHaveCount(0);
  await expect(page.getByTestId("text-complex")).toBeVisible();
  expect(await file()).toBe(before);
});

test("font, size, bold, alignment", async ({ page }) => {
  const { at, el, click } = await openTool(page, "text");
  await page.getByTestId("tool-select").click();
  await click(await at("simple", 25, 18));
  await page.getByTestId("text-size").fill("16");
  await page.getByTestId("text-size").press("Enter");
  // 16 in 200 pixels: 0.1 for one
  await dragNumber(page, "text-size", 20);
  await expect(page.getByTestId("text-size")).toHaveValue("18");
  await dragNumber(page, "text-size", -20);
  await expect(page.getByTestId("text-size")).toHaveValue("16");
  await expect(el("simple")).toHaveAttribute("font-size", "16");
  await page.getByTestId("text-bold").click();
  await expect(el("simple")).toHaveAttribute("font-weight", "700");
  await page.getByTestId("text-font").selectOption("serif");
  await expect(el("simple")).toHaveAttribute("font-family", "serif");
  const before = await centreOf(el("simple"));
  await page.getByTestId("text-end").click();
  await expect(el("simple")).toHaveAttribute("text-anchor", "end");
  expect(gap(await centreOf(el("simple")), before)).toBeLessThan(0.7);
});

galleryTests("text", {
  X1: {
    title: "all characters are there",
    check: async (_, stage) => (await inside(stage, "text").textContent()) === "a <b> & c",
  },
  X2: {
    title: "three spaces are wider than one",
    check: async (_, stage) =>
      (await inside(stage, "text").evaluate((e: SVGTextElement) => e.getComputedTextLength())) > 24,
  },
  X3: {
    title: "two lines",
    check: async (_, stage) => (await inside(stage, "text").evaluate((e: SVGTextElement) => e.getBBox().height)) > 25,
  },
  X4: {
    title: "text stays in place",
    check: async (_, stage) =>
      Math.abs((await inside(stage, "text").evaluate((e: SVGTextElement) => e.getBBox().x)) - 50) < 0.5,
  },
});
