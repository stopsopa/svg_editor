/**
 * E2E of offset.html - case study of offset.lib.ts, measured against the browser. The oracle is the
 * stroke of the original shape: "is this point within d of the outline" is exactly "is it inside of a
 * stroke 2 d wide with round joins". Points taken along the offset outline have to be inside of a stroke
 * a little wider than twice the distance and outside of one a little narrower: they are at the distance.
 * And they have to be on the right side: outside of the fill for a grown shape, inside for a shrunk one.
 *
 * Run all e2e tests:
 *   /bin/bash xx e2e
 *
 * Run only this file (headed locally, headless when CI=true or HEADLESS=true):
 *   ./node_modules/.bin/playwright test offset.e2e.ts
 *
 * Run single test from this file by title:
 *   ./node_modules/.bin/playwright test offset.e2e.ts -g "star"
 *
 * Debug with inspector:
 *   ./node_modules/.bin/playwright test offset.e2e.ts --debug
 */
import { test, expect } from "@playwright/test";
import type { Page } from "@playwright/test";

import { openPage } from "./e2e.helpers.ts";

type Measured = { points: number; tooNear: number; tooFar: number; inside: number; subpaths: number };

/**
 * Takes points along the result and asks the original shape about each of them.
 */
async function measure(page: Page, distance: number): Promise<Measured> {
  return page.getByTestId("of-canvas").evaluate((host, d) => {
    const shadow = host.shadowRoot as ShadowRoot;

    const a = shadow.querySelector('[id="a"]') as SVGPathElement;

    const r = shadow.querySelector('[id="r"]') as SVGPathElement;

    const length = r.getTotalLength();

    const count = 400;

    const slack = 0.15;

    let tooNear = 0;

    let tooFar = 0;

    let inside = 0;

    const samples: DOMPoint[] = [];

    for (let index = 0; index < count; index += 1) {
      samples.push(r.getPointAtLength((length * index) / count));
    }

    // nearer than the distance: inside of a stroke which is a little narrower
    a.setAttribute("stroke-width", String(2 * (d - slack)));

    for (const point of samples) {
      if (a.isPointInStroke(point)) {
        tooNear += 1;
      }
    }

    // further than the distance: outside of a stroke which is a little wider
    a.setAttribute("stroke-width", String(2 * (d + slack)));

    for (const point of samples) {
      if (!a.isPointInStroke(point)) {
        tooFar += 1;
      }
    }

    a.setAttribute("stroke-width", "0.8");

    for (const point of samples) {
      if (a.isPointInFill(point)) {
        inside += 1;
      }
    }

    return { points: count, tooNear, tooFar, inside, subpaths: (r.getAttribute("d") || "").split("M").length - 1 };
  }, distance);
}

async function run(page: Page, sample: string, button: string, distance: string): Promise<void> {
  await page.getByTestId(`of-sample-${sample}`).click();

  await page.getByTestId("of-distance").fill(distance);

  await page.getByTestId(`of-${button}`).click();
}

test.describe("offset.e2e.ts", () => {
  for (const sample of ["ell", "star", "blob"]) {
    test(`${sample}: every point of the grown outline is at the distance, outside of the shape`, async ({ page }) => {
      await openPage(page, "/offset.html");

      await run(page, sample, "grow", "5");

      await expect(page.getByTestId("of-message")).toHaveText("grown by 5");

      const result = await measure(page, 5);

      expect(result.tooNear, "points nearer than the distance").toBe(0);

      expect(result.tooFar, "points further than the distance").toBe(0);

      expect(result.inside).toBe(0);

      // O1: one outline, no loops left over
      expect(result.subpaths).toBe(1);
    });

    test(`${sample}: every point of the shrunk outline is at the distance, inside of the shape`, async ({ page }) => {
      await openPage(page, "/offset.html");

      await run(page, sample, "shrink", "4");

      const result = await measure(page, 4);

      expect(result.tooNear).toBe(0);

      expect(result.tooFar).toBe(0);

      expect(result.inside).toBe(result.points);
    });
  }

  test("O2: shrunk by more than half of its width nothing is left; an open line encloses nothing", async ({ page }) => {
    await openPage(page, "/offset.html");

    // the arms of the L are 30 wide; in its inner corner there is room for a little more than half of that
    await run(page, "ell", "shrink", "20");

    await expect(page.getByTestId("of-message")).toHaveText("shrunk by 20: nothing is left");

    await expect(page.getByTestId("of-source")).toHaveText("(no result)");

    await run(page, "line", "grow", "5");

    await expect(page.getByTestId("of-message")).toHaveText("this shape encloses nothing: there is nothing to grow");
  });

  test("O3: a ring grown keeps a smaller hole, grown enough it has none; shrunk its hole is bigger", async ({ page }) => {
    await openPage(page, "/offset.html");

    // the hole is 30 x 30
    await run(page, "ring", "grow", "5");

    expect((await measure(page, 5)).subpaths).toBe(2);

    const holeAt = async (x: number, y: number): Promise<boolean> =>
      page.getByTestId("of-canvas").evaluate((host, point) => !((host.shadowRoot as ShadowRoot).querySelector('[id="r"]') as SVGPathElement).isPointInFill(new DOMPoint(point.x, point.y)), { x, y });

    // 7 from the edge of the hole: still hole. 3 from it: filled now
    expect(await holeAt(57, 50)).toBe(true);

    expect(await holeAt(53, 50)).toBe(false);

    await run(page, "ring", "grow", "16");

    expect((await measure(page, 16)).subpaths).toBe(1);

    await run(page, "ring", "shrink", "5");

    // 3 outside of the old hole: part of the hole now
    expect(await holeAt(47, 50)).toBe(true);

    expect(await holeAt(42, 50)).toBe(false);
  });

  test("the outline of a stroke is the stroke: its edge is half of the width from the line, on both sides and around the ends", async ({ page }) => {
    await openPage(page, "/offset.html");

    await run(page, "line", "stroke", "6");

    await expect(page.getByTestId("of-message")).toHaveText("outline of a stroke 6 wide");

    const result = await measure(page, 3);

    expect(result.tooNear).toBe(0);

    expect(result.tooFar).toBe(0);

    expect(result.subpaths).toBe(1);

    // around a closed shape it is a ring: an outer and an inner outline
    await run(page, "ell", "stroke", "6");

    const ring = await measure(page, 3);

    expect(ring.subpaths).toBe(2);

    expect(ring.tooNear).toBe(0);

    expect(ring.tooFar).toBe(0);
  });
});
