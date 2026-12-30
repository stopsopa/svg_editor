/**
 * E2E of intersect.html - case study of intersect.lib.ts. The crossings found are measured against the
 * browser: every mark has to lie on the line of both paths (asked from the path elements themselves),
 * and the number of marks has to be the number of crossings the picture has.
 *
 * Run all e2e tests:
 *   /bin/bash xx e2e
 *
 * Run only this file (headed locally, headless when CI=true or HEADLESS=true):
 *   ./node_modules/.bin/playwright test intersect.e2e.ts
 *
 * Run single test from this file by title:
 *   ./node_modules/.bin/playwright test intersect.e2e.ts -g "circles"
 *
 * Debug with inspector:
 *   ./node_modules/.bin/playwright test intersect.e2e.ts --debug
 */
import { test, expect } from "@playwright/test";
import type { Page } from "@playwright/test";

import { openPage } from "./e2e.helpers.ts";

/**
 * For every mark: is its centre on the stroke of each path of the drawing (the strokes are 1 wide)?
 */
async function marksOnPaths(page: Page): Promise<{ marks: number; onAll: number }> {
  return page.getByTestId("in-canvas").evaluate((host) => {
    const shadow = host.shadowRoot as ShadowRoot;

    const root = shadow.querySelector("svg") as SVGSVGElement;

    const paths = [...shadow.querySelectorAll("path")] as SVGPathElement[];

    const marks = [...shadow.querySelectorAll("circle")];

    let onAll = 0;

    for (const mark of marks) {
      const point = root.createSVGPoint();

      point.x = Number(mark.getAttribute("cx"));

      point.y = Number(mark.getAttribute("cy"));

      if (paths.every((path) => path.isPointInStroke(point))) {
        onAll += 1;
      }
    }

    return { marks: marks.length, onAll };
  });
}

// sample -> how many crossings the picture has (the wave starts and ends on the line and crosses it twice in between)
const expected: Record<string, number> = { circles: 2, corner: 1, touch: 1, side: 2, closing: 2, curves: 4, self: 1 };

test.describe("intersect.e2e.ts", () => {
  for (const [sample, count] of Object.entries(expected)) {
    test(`${sample}: ${count} ${count === 1 ? "crossing" : "crossings"}, each on the line of every path`, async ({ page }) => {
      await openPage(page, "/intersect.html");

      await page.getByTestId(`in-sample-${sample}`).click();

      await expect(page.getByTestId("in-canvas")).toHaveAttribute("data-sample", sample);

      await expect(page.getByTestId("in-count")).toHaveText(String(count));

      const measured = await marksOnPaths(page);

      expect(measured.marks).toBe(count);

      expect(measured.onAll).toBe(count);
    });
  }

  test("the circles cross where the mathematics says", async ({ page }) => {
    await openPage(page, "/intersect.html");

    // radius 30, centres 35 apart at y = 50: x = 77.5, y = 50 +- sqrt(900 - 17.5^2)
    const y = Math.sqrt(900 - 17.5 * 17.5);

    const points = ((await page.getByTestId("in-points").textContent()) || "").split("·").map((pair) => pair.split(",").map(Number));

    expect(points.length).toBe(2);

    for (const [px, py] of points) {
      expect(Math.abs(px - 77.5)).toBeLessThanOrEqual(0.1);

      expect(Math.abs(Math.abs(py - 50) - y)).toBeLessThanOrEqual(0.1);
    }
  });
});
