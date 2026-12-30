/**
 * E2E of pathops.html: split, join, simplify, flatten, trim, extend.
 *
 * Run only this file (add HEADLESS=true in front to run without a window):
 *   ./node_modules/.bin/playwright test pathops.e2e.ts
 */
import { expect, test, type Page } from "@playwright/test";
import { galleryTests, inside, openTool, smoke, dragNumber } from "./e2e.helpers.ts";

test("smoke", ({ page }) => smoke(page, "pathops"));

const select = (page: Page, ...ids: string[]) =>
  page.evaluate((list) => {
    const { editor } = window as any;
    editor.selection.set(list.map((id) => editor.doc.root().querySelector(`#${id}`)));
  }, ids);

test("simplify, flatten, trim, extend, reverse", async ({ page }) => {
  const { el } = await openTool(page, "pathops");
  await select(page, "many");
  await page.getByTestId("action-simplify").click();
  await expect(el("many")).toHaveAttribute("d", /^M58 34 ?L88 34 ?L88 10$/);
  await dragNumber(page, "setting-to", -250);
  await expect(page.getByTestId("setting-to")).toHaveValue("50");
  await page.getByTestId("action-trim").click();
  await expect(el("many")).toHaveAttribute("d", /^M58 34 ?L85 34$/);
  await page.getByTestId("setting-distance").fill("2");
  await page.getByTestId("action-extend").click();
  await expect(el("many")).toHaveAttribute("d", /^M56 34 ?L58 34 ?L85 34 ?L87 34$/);
  await page.getByTestId("action-reverse").click();
  await expect(el("many")).toHaveAttribute("d", /^M87 34 ?L85 34/);
  await select(page, "wave");
  await page.getByTestId("action-flatten").click();
  expect(await el("wave").getAttribute("d")).not.toMatch(/[CS]/);
});

test("two paths joined, split in a chosen point", async ({ page }) => {
  const { canvas, el } = await openTool(page, "pathops");
  await select(page, "many", "other");
  await page.getByTestId("action-join").click();
  await expect(el("other")).toHaveCount(0);
  await expect(el("many")).toHaveAttribute("d", /^M88 10.*L58 34 ?L40 50 ?L10 50$/);
  await page.getByTestId("tool-node").click();
  await canvas.getByTestId("anchor-0-3").click();
  await page.getByTestId("action-splitPath").click();
  expect(((await el("many").getAttribute("d")) as string).match(/M/g)).toHaveLength(2);
});

galleryTests("pathops", {
  Z1: {
    title: "joined by the short way",
    check: async (_, stage) => (await inside(stage, "path").evaluate((e: SVGPathElement) => e.getTotalLength())) < 100,
  },
  Z2: {
    title: "still looks like a circle",
    check: async (_, stage) =>
      Math.abs((await inside(stage, "path").evaluate((e: SVGPathElement) => e.getTotalLength())) - 2 * Math.PI * 25) <
      1,
  },
  Z3: {
    title: "all three sides are there",
    check: async (_, stage) => (await inside(stage, "path").evaluate((e: SVGPathElement) => e.getTotalLength())) > 160,
  },
});
