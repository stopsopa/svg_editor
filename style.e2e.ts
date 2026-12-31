/**
 * E2E of style.html: thickness, ends, dashes, many shapes at once.
 *
 * Run only this file (add HEADLESS=true in front to run without a window):
 *   ./node_modules/.bin/playwright test style.e2e.ts
 */
import { expect, test } from "@playwright/test";
import { colorAt, galleryTests, inside, openTool, smoke, dragNumber } from "./e2e.helpers.ts";
import { isCut, TIP_CHOICES } from "./tips.lib.ts";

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

test("explanation of tips: opens on hover, stays after a click, begins with the setting of the shape", async ({
  page,
}) => {
  const { at, click, file } = await openTool(page, "style");
  await click(await at("a", 30, 14));
  await page.getByTestId("prop-stroke-miterlimit").selectOption("60° and sharper");
  const before = await file();
  const card = page.getByTestId("tips-help");
  await page.getByTestId("tips-help-button").hover();
  await expect(card).toBeVisible();
  await expect(page.getByTestId("tips-choice-1.99")).toBeChecked();
  await page.mouse.move(5, 5);
  await expect(card).toBeHidden();
  await page.getByTestId("tips-help-button").click();
  await page.mouse.move(5, 5);
  await page.waitForTimeout(600);
  await expect(card).toBeVisible();
  // only a demonstration
  await page.getByTestId("tips-choice-100").check();
  await expect(card).toBeVisible();
  expect(await file()).toBe(before);
  await page.keyboard.press("Escape");
  await expect(card).toBeHidden();
});

test("explanation of tips: the corner opens and closes, tips are cut when the list says so", async ({ page }) => {
  test.setTimeout(40000);
  await page.clock.install();
  const { at, click } = await openTool(page, "style");
  await click(await at("a", 30, 14));
  await page.getByTestId("tips-help-button").click();
  const picture = page.getByTestId("tips-picture");
  await expect(picture).toBeVisible();
  await page.clock.pauseAt(Date.now() + 60000);

  const angles: number[] = [];
  const seen = new Set<string>();
  for (const { limit } of TIP_CHOICES) {
    await page.getByTestId(`tips-choice-${limit}`).check();
    await page.mouse.move(5, 5);
    for (let i = 0; i < 9; i += 1) {
      // 9 x 800 is a bit more than one round
      await page.clock.runFor(800);
      const { angle, spot, listed } = await picture.evaluate((e) => {
        const svg = e as unknown as SVGSVGElement;
        const [x1, y1, x2, y2] = (
          svg
            .querySelector(".real")
            ?.getAttribute("d")
            ?.match(/-?[\d.]+/g) || []
        ).map(Number);
        const degrees = (Math.atan2(x2 - x1, y1 - y2) * 360) / Math.PI;
        // inside of the tip, above the place where it is cut
        const up = (0.75 * 7) / Math.sin((degrees * Math.PI) / 360);
        const { x, y } = new DOMPoint(x2, y2 - up).matrixTransform(svg.getScreenCTM() as DOMMatrix);
        const on = [...document.querySelectorAll<HTMLElement>("[data-limit].on")].map((m) => Number(m.dataset.limit));
        return { angle: degrees, spot: { x, y }, listed: on };
      });
      angles.push(angle);
      expect(listed, `${angle}°`).toEqual(TIP_CHOICES.filter((c) => isCut(angle, c.limit)).map((c) => c.limit));
      // blunt corners: the tip is too short to measure one pixel in it
      if (angle < 112) {
        const [red, , blue] = (await colorAt(page, spot)).split(",").map(Number);
        expect(red > blue, `${angle}° with ${limit}`).toBe(isCut(angle, limit));
        seen.add(`${limit} ${red > blue}`);
      }
    }
  }
  expect(Math.min(...angles)).toBeLessThan(15);
  expect(Math.max(...angles)).toBeGreaterThan(110);
  // both states were really seen for every setting which cuts something
  expect([...seen].sort()).toEqual(
    TIP_CHOICES.flatMap(({ limit }) => (limit === 100 ? ["100 false"] : [`${limit} false`, `${limit} true`])).sort(),
  );
});

galleryTests("style", {
  W1: {
    title: "thickness stays 12",
    check: async (_, stage) => (await inside(stage, "#x").getAttribute("stroke-width")) === "12",
  },
});
