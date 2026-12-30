/**
 * E2E of filter.html - case study of filter.lib.ts. The effects are measured on pixels: the text of the
 * drawing is drawn by the browser into a canvas (as an image, the way the saved file is shown anywhere)
 * and single pixels are read from it.
 *   - a shadow is painted where its offset says, in its colour; none removes it
 *   - L1 a far, soft shadow is not cut off: its pixels at the far side are there
 *   - L2 a horizontal line keeps its shadow
 *   - L3 a change of a shared shadow goes to a copy: the other shape looks as before
 *   - L4 the filter of the last user is removed, also an emptied <defs>; L6 a new filter gets a free id
 *   - L5 a custom filter is announced, never changed, and can only be taken off
 *   - glow and blur; sliders stay inside of the limits of the config
 *
 * Run all e2e tests:
 *   /bin/bash xx e2e
 *
 * Run only this file (headed locally, headless when CI=true or HEADLESS=true):
 *   ./node_modules/.bin/playwright test filter.e2e.ts
 *
 * Run single test from this file by title:
 *   ./node_modules/.bin/playwright test filter.e2e.ts -g "L1"
 *
 * Debug with inspector:
 *   ./node_modules/.bin/playwright test filter.e2e.ts --debug
 */
import { test, expect } from "@playwright/test";
import type { Page } from "@playwright/test";

import { openPage } from "./e2e.helpers.ts";

const text = async (page: Page): Promise<string> => {
  const value = await page.getByTestId("fx-source").textContent();

  return value || "";
};

/**
 * Colour of points of the drawing (in its own units, 210 x 90), as the browser paints the current text
 * of the file. Each is [red, green, blue, alpha].
 */
async function pixels(page: Page, points: [number, number][]): Promise<number[][]> {
  const source = await text(page);

  return page.evaluate(
    async ([svg, list]) => {
      const image = new Image();

      const loaded = new Promise((resolve, reject) => {
        image.onload = resolve;

        image.onerror = reject;
      });

      image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg as string)}`;

      await loaded;

      // 4 pixels per unit
      const canvas = document.createElement("canvas");

      canvas.width = 840;

      canvas.height = 360;

      const context = canvas.getContext("2d") as CanvasRenderingContext2D;

      context.drawImage(image, 0, 0, 840, 360);

      return (list as [number, number][]).map(([x, y]) => [...context.getImageData(Math.round(x * 4), Math.round(y * 4), 1, 1).data]);
    },
    [source, points] as [string, [number, number][]],
  );
}

/**
 * Is a pixel that colour? Filters calculate in linear light and convert back: a channel may be a few off.
 */
function expectColor(actual: number[], expected: number[]): void {
  for (const [index, channel] of expected.entries()) {
    expect(Math.abs(actual[index] - channel), `channel ${index} of ${JSON.stringify(actual)}`).toBeLessThanOrEqual(4);
  }
}

async function slide(page: Page, testId: string, value: number): Promise<void> {
  await page.getByTestId(testId).evaluate((element, next) => {
    const input = element as HTMLInputElement;

    input.value = String(next);

    input.dispatchEvent(new Event("input", { bubbles: true }));

    input.dispatchEvent(new Event("change", { bubbles: true }));
  }, value);
}

test.describe("filter.e2e.ts", () => {
  test("a drop shadow is painted where its offset says, in its colour; none takes it away with its filter", async ({ page }) => {
    await openPage(page, "/filter.html");

    const initial = await text(page);

    await expect(page.getByTestId("fx-panel")).toHaveAttribute("data-effect", "none");

    // right below the square: nothing is painted yet
    const [before] = await pixels(page, [[30, 47]]);

    expect(before[3]).toBe(0);

    await page.getByTestId("fx-preset-shadow").click();

    await expect(page.getByTestId("fx-panel")).toHaveAttribute("data-effect", "shadow");

    // the defaults of config.json
    expect(await text(page)).toContain('<feDropShadow dx="0.5" dy="0.5" stdDeviation="0.5" flood-color="#000000" flood-opacity="0.4"/></filter></defs>');

    expect(await text(page)).toContain('<rect id="box" x="15" y="15" width="30" height="30" fill="#1a73e8" filter="url(#shadow-2)"/>');

    await slide(page, "fx-dy", 4);

    await slide(page, "fx-blur", 0);

    await slide(page, "fx-opacity", 1);

    await page.getByTestId("fx-color").fill("#ff0000");

    await page.getByTestId("fx-color").blur();

    // a sharp red shadow 4 units lower: below the square it is red, further down nothing
    const [shadow, beyond, square] = await pixels(page, [
      [30, 47],
      [30, 52],
      [30, 30],
    ]);

    expectColor(shadow, [255, 0, 0, 255]);

    expect(beyond[3]).toBe(0);

    // the square itself is on top of its shadow
    expectColor(square, [26, 115, 232, 255]);

    await page.getByTestId("fx-preset-none").click();

    // L4: nothing of it is left
    expect(await text(page)).toBe(initial);
  });

  test("L1: a far and soft shadow is not cut off", async ({ page }) => {
    await openPage(page, "/filter.html");

    await page.getByTestId("fx-preset-shadow").click();

    await slide(page, "fx-dx", 8);

    await slide(page, "fx-dy", 8);

    await slide(page, "fx-blur", 3);

    await slide(page, "fx-opacity", 1);

    // the region grew with the sliders: the box 15..45 plus 3 x blur plus the offset
    expect(await text(page)).toMatch(/<filter id="shadow-2" filterUnits="userSpaceOnUse" x="5" y="5" width="58" height="58">/);

    // well outside of the default region of a filter (10% around the box): the soft edge of the shadow
    const [far, corner] = await pixels(page, [
      [56, 40],
      [55, 55],
    ]);

    expect(far[3]).toBeGreaterThan(20);

    expect(corner[3]).toBeGreaterThan(0);
  });

  test("L2: a horizontal line keeps its shadow", async ({ page }) => {
    await openPage(page, "/filter.html");

    await page.getByTestId("fx-target-line").click();

    await page.getByTestId("fx-preset-shadow").click();

    await slide(page, "fx-dx", 0);

    await slide(page, "fx-dy", 5);

    await slide(page, "fx-blur", 0);

    await slide(page, "fx-opacity", 1);

    // the line is at y 30, two units thick: its shadow at y 35
    const [line, shadow, between] = await pixels(page, [
      [150, 30],
      [150, 35],
      [150, 32.5],
    ]);

    expectColor(line, [217, 48, 37, 255]);

    expectColor(shadow, [0, 0, 0, 255]);

    expect(between[3]).toBe(0);

    // a region with a height, although the box of the line has none
    expect(await text(page)).toMatch(/<filter id="shadow-2" filterUnits="userSpaceOnUse" x="118" y="28" width="74" height="9">/);
  });

  test("L3: a change of a shared shadow goes to a copy; the other shape looks as before", async ({ page }) => {
    await openPage(page, "/filter.html");

    await page.getByTestId("fx-target-first").click();

    await expect(page.getByTestId("fx-panel")).toHaveAttribute("data-effect", "shadow");

    // recognised from the file: the sliders show what it says
    await expect(page.getByTestId("fx-dx")).toHaveValue("2");

    await expect(page.getByTestId("fx-shared")).toHaveText("Used by 2 shapes: a change makes a copy for this one.");

    // the shadow of the second square: right of it, 2 lower
    const probe: [number, number][] = [[101, 62]];

    const [before] = await pixels(page, probe);

    expect(before[3]).toBeGreaterThan(0);

    await slide(page, "fx-dx", -6);

    const after = await text(page);

    expect(after).toContain('<rect id="first" x="70" y="10" width="30" height="20" fill="#fbbc04" filter="url(#shadow-2)"/>');

    expect(after).toContain('<rect id="second" x="70" y="50" width="30" height="20" fill="#fbbc04" filter="url(#shadow)"/>');

    // the filter they shared is what it was
    expect(after).toContain('<filter id="shadow" filterUnits="userSpaceOnUse" x="62" y="2" width="48" height="78"><feDropShadow dx="2" dy="2" stdDeviation="1" flood-color="#000000" flood-opacity="0.5"/></filter>');

    expect(await pixels(page, probe)).toEqual([before]);

    await expect(page.getByTestId("fx-shared")).toHaveCount(0);
  });

  test("L5: a custom filter is announced, never changed, and can only be taken off", async ({ page }) => {
    await openPage(page, "/filter.html");

    const initial = await text(page);

    await page.getByTestId("fx-target-odd").click();

    await expect(page.getByTestId("fx-panel")).toHaveAttribute("data-effect", "custom");

    await expect(page.getByTestId("fx-custom")).toContainText("Custom filter: it is kept as it is and edited in the source.");

    // no preset can be put over it by accident
    await expect(page.getByTestId("fx-preset-shadow")).toBeDisabled();

    await expect(page.getByTestId("fx-dx")).toHaveCount(0);

    expect(await text(page)).toBe(initial);

    await page.getByTestId("fx-remove").click();

    const after = await text(page);

    expect(after).toContain('<rect id="odd" x="130" y="50" width="30" height="20" fill="#34a853"/>');

    // taken off the shape, still in the file
    expect(after).toContain('<filter id="grey"><feColorMatrix type="saturate" values="0"/></filter>');

    await expect(page.getByTestId("fx-panel")).toHaveAttribute("data-effect", "none");
  });

  test("glow and blur; from one preset to another the blur and the colour are kept; L6 ids are free ones", async ({ page }) => {
    await openPage(page, "/filter.html");

    await page.getByTestId("fx-preset-glow").click();

    expect(await text(page)).toContain('<filter id="glow" filterUnits="userSpaceOnUse" x="11" y="11" width="38" height="38"><feDropShadow dx="0" dy="0" stdDeviation="1" flood-color="#000000" flood-opacity="0.6"/></filter>');

    // no offset sliders for a glow
    await expect(page.getByTestId("fx-dx")).toHaveCount(0);

    await slide(page, "fx-blur", 2);

    await page.getByTestId("fx-color").fill("teal");

    await page.getByTestId("fx-color").blur();

    await page.getByTestId("fx-preset-shadow").click();

    // "shadow" is taken by the filter of the file: the new one is shadow-2; blur and colour came along
    expect(await text(page)).toContain('<filter id="shadow-2" filterUnits="userSpaceOnUse" x="8" y="8" width="44.5" height="44.5"><feDropShadow dx="0.5" dy="0.5" stdDeviation="2" flood-color="teal" flood-opacity="0.4"/></filter>');

    expect(await text(page)).not.toContain('id="glow"');

    await page.getByTestId("fx-preset-blur").click();

    expect(await text(page)).toContain('<filter id="blur" filterUnits="userSpaceOnUse" x="8" y="8" width="44" height="44"><feGaussianBlur stdDeviation="2"/></filter>');

    await expect(page.getByTestId("fx-opacity")).toHaveCount(0);

    // blurred: the middle is still the colour of the square, its edge is half gone
    const [middle, edge] = await pixels(page, [
      [30, 30],
      [15, 30],
    ]);

    expect(middle[3]).toBe(255);

    expect(edge[3]).toBeGreaterThan(60);

    expect(edge[3]).toBeLessThan(200);

    await page.getByTestId("fx-preset-glow").click();

    await page.getByTestId("fx-color").fill("wat");

    await page.getByTestId("fx-color").blur();

    await expect(page.getByTestId("fx-warning")).toHaveText('"wat" is not a colour');
  });
});
