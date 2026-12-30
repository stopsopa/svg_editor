/**
 * E2E of style.html: thickness, ends, dashes, many shapes at once.
 *
 * Run only this file (add HEADLESS=true in front to run without a window):
 *   ./node_modules/.bin/playwright test style.e2e.ts
 */
import { expect, test } from "@playwright/test";
import { colorAt, galleryTests, inside, openTool, smoke, dragNumber } from "./e2e.helpers.ts";

test("smoke", ({ page }) => smoke(page, "style"));

test("thickness for all selected shapes", async ({ page }) => {
  const { at, el, click } = await openTool(page, "style");
  await click(await at("a", 30, 14));
  await page.getByTestId("prop-stroke-width").fill("8");
  await expect(el("a")).toHaveAttribute("stroke-width", "8");
  await page.keyboard.press("Escape");
  await page.getByTestId("canvas").focus();
  await page.keyboard.press("ControlOrMeta+a");
  await expect(page.getByTestId("source-stroke-width")).toHaveText("different values");
  await page.getByTestId("prop-stroke-width").fill("4.5");
  await expect(el("a")).toHaveAttribute("stroke-width", "4.5");
  await expect(el("b")).toHaveAttribute("stroke-width", "4.5");
});

test("thickness slider: from 0 to the shorter side, live while dragging, one undo", async ({ page }) => {
  const { at, el, click, file } = await openTool(page, "style");
  await click(await at("a", 30, 14));
  const before = await file();
  const slider = page.getByTestId("prop-stroke-width");
  // the document is 100 x 60
  await expect(slider).toHaveAttribute("min", "0");
  await expect(slider).toHaveAttribute("max", "60");
  const box = await slider.boundingBox();
  const { x, y, width, height } = box as NonNullable<typeof box>;
  await page.mouse.move(x + width * 0.2, y + height / 2);
  await page.mouse.down();
  await page.mouse.move(x + width * 0.5, y + height / 2, { steps: 4 });
  const live = Number(await el("a").getAttribute("stroke-width"));
  expect(Math.abs(live - 30)).toBeLessThan(2);
  await expect(page.getByTestId("stroke-width-value")).toHaveText(String(live));
  await page.mouse.move(x + width + 20, y + height / 2, { steps: 4 });
  await page.mouse.up();
  await expect(el("a")).toHaveAttribute("stroke-width", "60");
  await page.getByTestId("undo").click();
  expect(await file()).toBe(before);
});

test("offset of dashes is dragged: live, fractions, one undo", async ({ page }) => {
  const { at, el, click, file } = await openTool(page, "style");
  await click(await at("a", 30, 14));
  const before = await file();
  // range is a quarter of 60: 0.1 for 5 pixels
  await dragNumber(page, "prop-stroke-dashoffset", 125, false);
  await expect(el("a")).toHaveAttribute("stroke-dashoffset", "2.5");
  await page.mouse.up();
  await expect(el("a")).toHaveAttribute("stroke-dashoffset", "2.5");
  await expect(page.getByTestId("prop-stroke-dashoffset")).toHaveValue("2.5");
  await page.getByTestId("undo").click();
  expect(await file()).toBe(before);
});

test("ends, corners, dashes, transparency", async ({ page }) => {
  const { at, el, click } = await openTool(page, "style");
  await click(await at("b", 74, 30));
  await page.getByTestId("prop-stroke-linecap").selectOption("round");
  await page.getByTestId("prop-stroke-linejoin").selectOption("bevel");
  await page.getByTestId("prop-stroke-dasharray").fill("4 2");
  await page.getByTestId("prop-stroke-dasharray").press("Enter");
  await page.getByTestId("prop-opacity").fill("0.5");
  await expect(el("b")).toHaveAttribute("stroke-linecap", "round");
  await expect(el("b")).toHaveAttribute("stroke-linejoin", "bevel");
  await expect(el("b")).toHaveAttribute("stroke-dasharray", "4 2");
  await expect(el("b")).toHaveAttribute("opacity", "0.5");
});

test("tips of corners: chosen by the angle, only for miter, number from a file is kept", async ({ page }) => {
  const { at, el, click, file } = await openTool(page, "style");
  await click(await at("a", 30, 14));
  const before = await file();
  const tips = page.getByTestId("prop-stroke-miterlimit");
  await expect(tips).toHaveValue("4");
  // the corner has 59 degrees
  await tips.selectOption("60° and sharper");
  await expect(el("a")).toHaveAttribute("stroke-miterlimit", "1.99");
  await page.getByTestId("prop-stroke-linejoin").selectOption("round");
  await expect(tips).toHaveCount(0);
  await page.getByTestId("undo").click();
  await page.getByTestId("undo").click();
  expect(await file()).toBe(before);
  await page.evaluate(() => {
    const { editor } = window as any;
    editor.doc.root().querySelector("#a").setAttribute("stroke-miterlimit", "10");
    editor.changed(true);
  });
  await expect(tips.locator("option:checked")).toHaveText("11.5° and sharper (from the file)");
});

test("explanation of tips: opens on hover, stays after a click, pictures are true", async ({ page }) => {
  const { at, click } = await openTool(page, "style");
  await click(await at("a", 30, 14));
  const card = page.getByTestId("tips-help");
  await page.getByTestId("tips-help-button").hover();
  await expect(card).toBeVisible();
  await page.mouse.move(5, 5);
  await expect(card).toBeHidden();
  await page.getByTestId("tips-help-button").click();
  await page.mouse.move(5, 5);
  await page.waitForTimeout(600);
  await expect(card).toBeVisible();

  // for every corner: which of five choices cut it. The place is inside of the tip, above the cut
  const expected: Record<number, boolean[]> = {
    90: [false, false, false, false, true],
    60: [false, false, false, true, true],
    30: [false, false, false, true, true],
    15: [false, true, true, true, true],
  };
  for (const [angle, cut] of Object.entries(expected)) {
    await page.getByTestId(`tips-tab-${angle}`).click();
    await page.mouse.move(5, 5);
    const svg = page.getByTestId(`tips-${angle}`);
    await expect(svg).toBeVisible();
    const seen = [];
    for (let i = 0; i < 5; i += 1) {
      const spot = await svg.evaluate(
        (e, [step, degrees]) => {
          const picture = e as unknown as SVGSVGElement;
          picture.pauseAnimations();
          picture.setCurrentTime(step * 1.8 + 0.9);
          const up = (0.75 * 8) / Math.sin((degrees * Math.PI) / 360);
          const { x, y } = new DOMPoint(66, 78 - up).matrixTransform(picture.getScreenCTM() as DOMMatrix);
          return { x, y };
        },
        [i, Number(angle)],
      );
      const [red, , blue] = (await colorAt(page, spot)).split(",").map(Number);
      seen.push(red > blue);
    }
    expect(seen, angle).toEqual(cut);
    await expect(svg.locator("text.cut")).toHaveCount(cut.filter(Boolean).length);
  }
  await page.keyboard.press("Escape");
  await expect(card).toBeHidden();
});

galleryTests("style", {
  W1: {
    title: "thickness stays 12",
    check: async (_, stage) => (await inside(stage, "#x").getAttribute("stroke-width")) === "12",
  },
});
