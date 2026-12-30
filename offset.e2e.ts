/**
 * E2E of offset.html: distance measured around the shape.
 *
 * Run only this file (add HEADLESS=true in front to run without a window):
 *   ./node_modules/.bin/playwright test offset.e2e.ts
 */
import { expect, test, type Page } from "@playwright/test";
import { colorAt, galleryTests, inside, openTool, smoke, whereIs } from "./e2e.helpers.ts";

test("smoke", ({ page }) => smoke(page, "offset"));

const select = (page: Page, ...ids: string[]) =>
  page.evaluate((list) => {
    const { editor } = window as any;
    editor.selection.set(list.map((id) => editor.doc.root().querySelector(`#${id}`)));
  }, ids);

test("bigger, smaller, area around a line", async ({ page }) => {
  const { el } = await openTool(page, "offset");
  const box = (id: string) =>
    el(id).evaluate((e: SVGPathElement) => {
      const { x, y, width, height } = e.getBBox();
      return [x, y, width, height].map((n) => Math.round(n * 10) / 10);
    });
  await select(page, "l");
  await page.getByTestId("setting-distance").fill("3");
  await page.getByTestId("action-offset").click();
  expect(await box("l")).toEqual([9, 7, 34, 42]);
  await page.getByTestId("undo").click();
  await select(page, "l");
  await page.getByTestId("setting-distance").fill("-2");
  await page.getByTestId("action-offset").click();
  expect(await box("l")).toEqual([14, 12, 24, 32]);
  await select(page, "line");
  await page.getByTestId("setting-distance").fill("2");
  await page.getByTestId("action-offset").click();
  expect(await el("line").getAttribute("d")).toMatch(/Z\s*$/i);
  // not hundreds of points left by circles moved along the line
  expect(((await el("line").getAttribute("d")) as string).match(/[a-z]/gi)?.length).toBeLessThan(40);
});

test("sharp corners are painted to the very tip and add no points", async ({ page }) => {
  const { el, at } = await openTool(page, "offset");
  await select(page, "l");
  await page.getByTestId("setting-distance").fill("3");
  await page.getByTestId("setting-corners").selectOption("sharp");
  const tip = await at("l", 9.4, 7.4);
  await page.getByTestId("action-offset").click();
  expect(((await el("l").getAttribute("d")) as string).match(/[a-z]/gi)?.length).toBeLessThanOrEqual(7);
  await page.keyboard.press("Escape");
  await page.mouse.move(5, 5);
  expect(await colorAt(page, tip)).toBe("26,115,232");
});

galleryTests("offset", {
  J1: {
    title: "inner corner went outside too",
    // between the old corner (49, 36) and the new one (54, 31)
    check: async (page, stage) =>
      (await colorAt(page, await whereIs(inside(stage, "path").nth(1), 52, 33))) === "138,180,248",
  },
  J2: {
    title: "corner is sharp",
    check: async (page, stage) =>
      (await colorAt(page, await whereIs(inside(stage, "#x"), 28.7, 12.7))) === "138,180,248",
  },
});
