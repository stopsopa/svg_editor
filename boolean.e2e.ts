/**
 * E2E of boolean.html - case study of boolean.lib.ts, measured against the browser: for a grid of points
 * the two original shapes are asked whether the point is inside of their fill (with their fill rule and
 * their transform, as the browser applies them), and the result is asked the same. The result has to
 * answer what the operation says for those two answers.
 * Points on the very outline of a shape are left out: there the answer depends on rounding.
 *
 * Run all e2e tests:
 *   /bin/bash xx e2e
 *
 * Run only this file (headed locally, headless when CI=true or HEADLESS=true):
 *   ./node_modules/.bin/playwright test boolean.e2e.ts
 *
 * Run single test from this file by title:
 *   ./node_modules/.bin/playwright test boolean.e2e.ts -g "ring"
 *
 * Debug with inspector:
 *   ./node_modules/.bin/playwright test boolean.e2e.ts --debug
 */
import { test, expect } from "@playwright/test";
import type { Page } from "@playwright/test";

import { openPage } from "./e2e.helpers.ts";

type Sampled = { a: boolean; b: boolean; r: boolean; edge: boolean }[];

/**
 * For a grid of points of the drawing: inside of a, of b, of the result, and near an outline of a or b.
 * The transform of each element is respected: the point is given to it in its own coordinates.
 */
async function sample(page: Page): Promise<Sampled> {
  return page.getByTestId("bo-canvas").evaluate((host) => {
    const shadow = host.shadowRoot as ShadowRoot;

    const root = shadow.querySelector("svg") as SVGSVGElement;

    const a = shadow.querySelector('[id="a"]') as SVGPathElement;

    const b = shadow.querySelector('[id="b"]') as SVGPathElement;

    const r = shadow.querySelector('[id="r"]') as SVGPathElement | null;

    // the same point of the drawing, in the coordinates of an element
    const local = (element: SVGGraphicsElement, x: number, y: number): DOMPoint => {
      const toRoot = (root.getScreenCTM() as DOMMatrix).inverse().multiply(element.getScreenCTM() as DOMMatrix);

      return new DOMPoint(x, y).matrixTransform(toRoot.inverse());
    };

    const result = [];

    // a wide stroke to ask "is this point near the outline"
    for (const element of [a, b]) {
      element.setAttribute("stroke-width", "1.2");
    }

    for (let y = 2.3; y < 100; y += 3.1) {
      for (let x = 2.3; x < 150; x += 3.1) {
        result.push({
          a: a.isPointInFill(local(a, x, y)),
          b: b.isPointInFill(local(b, x, y)),
          r: r !== null && r.isPointInFill(local(r, x, y)),
          edge: a.isPointInStroke(local(a, x, y)) || b.isPointInStroke(local(b, x, y)),
        });
      }
    }

    for (const element of [a, b]) {
      element.setAttribute("stroke-width", "0.6");
    }

    return result;
  });
}

const rules: Record<string, (a: boolean, b: boolean) => boolean> = {
  union: (a, b) => a || b,
  intersection: (a, b) => a && b,
  difference: (a, b) => a && !b,
  exclusion: (a, b) => a !== b,
};

test.describe("boolean.e2e.ts", () => {
  for (const name of ["squares", "circles", "ring", "turned"]) {
    for (const [operation, rule] of Object.entries(rules)) {
      test(`${name}: ${operation} covers exactly the points the rule says`, async ({ page }) => {
        await openPage(page, "/boolean.html");

        await page.getByTestId(`bo-sample-${name}`).click();

        await page.getByTestId(`bo-op-${operation}`).click();

        await expect(page.getByTestId("bo-message")).toHaveText(operation);

        const points = (await sample(page)).filter((point) => !point.edge);

        // the grid really tests something: points of every kind
        expect(points.filter((point) => point.a && point.b).length).toBeGreaterThan(10);

        expect(points.filter((point) => point.a !== point.b).length).toBeGreaterThan(10);

        expect(points.filter((point) => !point.a && !point.b).length).toBeGreaterThan(10);

        const wrong = points.filter((point) => point.r !== rule(point.a, point.b));

        expect(wrong.length, `${wrong.length} of ${points.length} points`).toBe(0);
      });
    }
  }

  test("B1: the hole of the ring stays a hole in a union with a bar which does not cover it", async ({ page }) => {
    await openPage(page, "/boolean.html");

    await page.getByTestId("bo-sample-ring").click();

    await page.getByTestId("bo-op-union").click();

    // above and below the bar, inside of the hole of the ring: not covered
    const inside = await page.getByTestId("bo-canvas").evaluate((host) => {
      const r = (host.shadowRoot as ShadowRoot).querySelector('[id="r"]') as SVGPathElement;

      return [new DOMPoint(60, 38), new DOMPoint(60, 62), new DOMPoint(60, 50), new DOMPoint(30, 25)].map((point) => r.isPointInFill(point));
    });

    expect(inside).toEqual([false, false, true, true]);

    // the result has holes of its own: more than one subpath
    expect((await page.getByTestId("bo-source").textContent()) || "").toMatch(/Z M/);
  });

  test("B4: squares sharing an edge are one outline as a union and nothing as an intersection", async ({ page }) => {
    await openPage(page, "/boolean.html");

    await page.getByTestId("bo-sample-edge").click();

    await page.getByTestId("bo-op-union").click();

    const union = (await page.getByTestId("bo-source").textContent()) || "";

    expect(union).not.toMatch(/Z M/);

    // a rectangle: four corners (the two ends of the shared edge are not corners any more)
    expect(union.split("L").length).toBe(4);

    await page.getByTestId("bo-op-intersection").click();

    await expect(page.getByTestId("bo-message")).toHaveText("intersection: nothing would be left");
  });

  test("B3 and B6: difference keeps the bottom shape; one which is covered completely leaves nothing", async ({ page }) => {
    await openPage(page, "/boolean.html");

    await page.getByTestId("bo-sample-covered").click();

    await page.getByTestId("bo-op-difference").click();

    await expect(page.getByTestId("bo-message")).toHaveText("difference: nothing would be left");

    await expect(page.getByTestId("bo-source")).toHaveText("(no result)");

    // the union is the big square alone
    await page.getByTestId("bo-op-union").click();

    await expect(page.getByTestId("bo-source")).toHaveText("M30 15 L120 15 L120 85 L30 85 Z");
  });
});
