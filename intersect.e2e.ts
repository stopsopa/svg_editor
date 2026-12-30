/**
 * E2E of intersect.html: places of crossings.
 *
 * Run only this file (add HEADLESS=true in front to run without a window):
 *   ./node_modules/.bin/playwright test intersect.e2e.ts
 */
import { expect, test, type Page } from "@playwright/test";
import { galleryTests, inside, openTool, smoke } from "./e2e.helpers.ts";

test("smoke", ({ page }) => smoke(page, "intersect"));

const select = (page: Page, ...ids: string[]) =>
  page.evaluate((list) => {
    const { editor } = window as any;
    editor.selection.set(list.map((id) => editor.doc.root().querySelector(`#${id}`)));
  }, ids);

test("points are added in both paths, shapes stay", async ({ page }) => {
  const { el } = await openTool(page, "intersect");
  const size = (id: string) => el(id).evaluate((e: SVGPathElement) => e.getTotalLength());
  const before = [await size("wave"), await size("line")];
  await select(page, "wave", "line");
  await page.getByTestId("action-crossings").click();
  expect(((await el("line").getAttribute("d")) as string).match(/L/g)?.length).toBeGreaterThan(2);
  expect(Math.abs((await size("wave")) - before[0])).toBeLessThan(0.1);
  expect(Math.abs((await size("line")) - before[1])).toBeLessThan(0.01);
});

galleryTests("intersect", {
  I1: { title: "all crossings are found", check: async (_, stage) => (await inside(stage, "circle").count()) >= 3 },
  I2: {
    title: "the wave has the same length",
    check: async (_, stage) => {
      const length = await inside(stage, "path")
        .first()
        .evaluate((e: SVGPathElement) => {
          const original = e.cloneNode() as SVGPathElement;
          original.setAttribute("d", "M10 30 C30 -20 45 85 60 30 S85 0 92 40");
          return Math.abs(e.getTotalLength() - original.getTotalLength());
        });
      return length < 0.2;
    },
  },
});
