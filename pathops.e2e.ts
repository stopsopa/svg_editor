/**
 * E2E of pathops.html - case study of pathops.lib.ts, measured on what the browser draws: lengths and
 * points along a path are asked from the path element itself.
 *   - P1 / P2 a reversed path (curves, an arc) is the same line: same length, the point at distance s
 *     from one end is the point at distance s from the other end of the reversed one
 *   - P3 a flattened path stays within the tolerance of the original and is made of lines only
 *   - P4 a simplified path has fewer anchors and stays near the original
 *   - P5 break apart turns the hole of a ring into a shape on top; combine brings the hole back
 *   - P6 join makes one closed shape of pieces which touch and leaves the piece which is apart
 *   - open and close
 *
 * Run all e2e tests:
 *   /bin/bash xx e2e
 *
 * Run only this file (headed locally, headless when CI=true or HEADLESS=true):
 *   ./node_modules/.bin/playwright test pathops.e2e.ts
 *
 * Run single test from this file by title:
 *   ./node_modules/.bin/playwright test pathops.e2e.ts -g "P3"
 *
 * Debug with inspector:
 *   ./node_modules/.bin/playwright test pathops.e2e.ts --debug
 */
import { test, expect } from "@playwright/test";
import type { Page } from "@playwright/test";

import { openPage } from "./e2e.helpers.ts";

type XY = { x: number; y: number };

const source = async (page: Page): Promise<string> => {
  const value = await page.getByTestId("po-source").textContent();

  return value || "";
};

/**
 * Length of a path of the drawing and points on it at given parts of its length (0..1).
 */
async function measure(page: Page, id: string, parts: number[]): Promise<{ length: number; points: XY[] }> {
  return page.getByTestId("po-canvas").evaluate(
    (host, [css, list]) => {
      const path = (host.shadowRoot as ShadowRoot).querySelector(css as string) as SVGPathElement;

      const length = path.getTotalLength();

      return {
        length,
        points: (list as number[]).map((part) => {
          const point = path.getPointAtLength(length * part);

          return { x: point.x, y: point.y };
        }),
      };
    },
    [`#${id}`, parts] as [string, number[]],
  );
}

/**
 * Is a point of the drawing inside of the fill of a path?
 */
async function inside(page: Page, id: string, point: XY): Promise<boolean> {
  return page.getByTestId("po-canvas").evaluate(
    (host, [css, at]) => {
      const shadow = host.shadowRoot as ShadowRoot;

      const path = shadow.querySelector(css as string) as SVGPathElement;

      const probe = (shadow.querySelector("svg") as SVGSVGElement).createSVGPoint();

      probe.x = (at as { x: number; y: number }).x;

      probe.y = (at as { x: number; y: number }).y;

      return path.isPointInFill(probe);
    },
    [`#${id}`, point] as [string, XY],
  );
}

const parts = [0, 0.1, 0.25, 0.4, 0.5, 0.6, 0.75, 0.9, 1];

const far = (a: XY, b: XY): number => Math.hypot(a.x - b.x, a.y - b.y);

test.describe("pathops.e2e.ts", () => {
  for (const sample of ["wave", "tab"]) {
    test(`P1 / P2: the reversed ${sample} is the same line walked from its other end`, async ({ page }) => {
      await openPage(page, "/pathops.html");

      await page.getByTestId(`po-sample-${sample}`).click();

      const before = await measure(page, "p0", parts);

      await page.getByTestId("po-reverse").click();

      const after = await measure(page, "p0", parts);

      expect(Math.abs(after.length - before.length)).toBeLessThanOrEqual(0.01);

      // the point at a part of the length from the start was at the same part from the end
      for (const [index, point] of after.points.entries()) {
        expect(far(point, before.points[parts.length - 1 - index]), `part ${parts[index]}`).toBeLessThanOrEqual(0.05);
      }

      // it really starts at the other end now
      expect(far(after.points[0], before.points[0])).toBeGreaterThan(10);

      // twice: back where it started
      await page.getByTestId("po-reverse").click();

      const twice = await measure(page, "p0", parts);

      for (const [index, point] of twice.points.entries()) {
        expect(far(point, before.points[index])).toBeLessThanOrEqual(0.05);
      }
    });
  }

  test("P3: a flattened path is lines only and stays within the tolerance of the curve", async ({ page }) => {
    await openPage(page, "/pathops.html");

    const many = Array.from({ length: 101 }, (_item, index) => index / 100);

    const curve = await measure(page, "p0", many);

    for (const tolerance of ["2", "0.2"]) {
      await page.getByTestId("po-sample-wave").click();

      await page.getByTestId("po-tolerance").fill(tolerance);

      await page.getByTestId("po-flatten").click();

      expect(await source(page)).toMatch(/^M[-\d. ]+( L[-\d. ]+)+$/);

      const flat = await measure(page, "p0", many);

      // the same ends
      expect(far(flat.points[0], curve.points[0])).toBeLessThanOrEqual(0.01);

      expect(far(flat.points[100], curve.points[100])).toBeLessThanOrEqual(0.01);

      // every sampled point of the flat line is near some sampled point of the curve
      for (const point of flat.points) {
        const nearest = Math.min(...curve.points.map((other) => far(point, other)));

        // the samples of the curve are about 1.4 apart: half of that on top of the tolerance
        expect(nearest).toBeLessThanOrEqual(Number(tolerance) + 0.8);
      }

      // never longer than the curve, and close to its length
      expect(flat.length).toBeLessThanOrEqual(curve.length + 0.01);

      expect(curve.length - flat.length).toBeLessThanOrEqual(Number(tolerance) * 6);
    }

    // the finer one has more points
    const fine = Number(await page.getByTestId("po-anchors").textContent());

    await page.getByTestId("po-sample-wave").click();

    await page.getByTestId("po-tolerance").fill("2");

    await page.getByTestId("po-flatten").click();

    expect(Number(await page.getByTestId("po-anchors").textContent())).toBeLessThan(fine);
  });

  test("P4: a simplified path has fewer anchors, keeps its ends and stays near the original", async ({ page }) => {
    await openPage(page, "/pathops.html");

    const many = Array.from({ length: 101 }, (_item, index) => index / 100);

    const curve = await measure(page, "p0", many);

    await page.getByTestId("po-tolerance").fill("0.2");

    await page.getByTestId("po-flatten").click();

    const flat = Number(await page.getByTestId("po-anchors").textContent());

    await page.getByTestId("po-tolerance").fill("1.5");

    await page.getByTestId("po-simplify").click();

    const simple = Number(await page.getByTestId("po-anchors").textContent());

    expect(simple).toBeLessThan(flat / 2);

    expect(simple).toBeGreaterThanOrEqual(5);

    await expect(page.getByTestId("po-message")).toHaveText(`simplified within 1.5: ${flat} anchors before, ${simple} after`);

    const after = await measure(page, "p0", many);

    expect(far(after.points[0], curve.points[0])).toBeLessThanOrEqual(0.01);

    expect(far(after.points[100], curve.points[100])).toBeLessThanOrEqual(0.01);

    for (const point of after.points) {
      expect(Math.min(...curve.points.map((other) => far(point, other)))).toBeLessThanOrEqual(1.5 + 0.2 + 0.8);
    }
  });

  test("P5: break apart turns the hole of a ring into a shape on top; combine brings the hole back", async ({ page }) => {
    await openPage(page, "/pathops.html");

    await page.getByTestId("po-sample-ring").click();

    const inHole = { x: 60, y: 50 };

    const inRing = { x: 30, y: 50 };

    expect(await inside(page, "p0", inHole)).toBe(false);

    expect(await inside(page, "p0", inRing)).toBe(true);

    await page.getByTestId("po-break").click();

    await expect(page.getByTestId("po-count")).toHaveText("2");

    await expect(page.getByTestId("po-message")).toContainText("a subpath which was a hole is a shape of its own now");

    expect(await source(page)).toBe("M20 15 L100 15 L100 85 L20 85 Z\nM45 35 L45 65 L75 65 L75 35 Z");

    // the outer one alone has no hole; the inner one is painted there
    expect(await inside(page, "p0", inHole)).toBe(true);

    expect(await inside(page, "p1", inHole)).toBe(true);

    await page.getByTestId("po-combine").click();

    await expect(page.getByTestId("po-count")).toHaveText("1");

    expect(await inside(page, "p0", inHole)).toBe(false);

    expect(await inside(page, "p0", inRing)).toBe(true);
  });

  test("P6: join makes one closed shape of the pieces which touch and leaves the one which is apart", async ({ page }) => {
    await openPage(page, "/pathops.html");

    await page.getByTestId("po-sample-pieces").click();

    // open pieces enclose nothing the fill could not also reach: measured by the stroke instead
    const before = await measure(page, "p0", [0]);

    await page.getByTestId("po-join").click();

    await expect(page.getByTestId("po-message")).toHaveText("3 joins made");

    const joined = await source(page);

    // one closed triangle, and the piece which was apart, untouched
    expect(joined).toMatch(/^M100 20 L130 60 M[-\d. ]+( L[-\d. ]+){3} Z$/);

    // nothing was added to the drawing: the same length of line (the triangle was already all there)
    const after = await measure(page, "p0", [0]);

    expect(Math.abs(after.length - before.length)).toBeLessThanOrEqual(0.05);

    await page.getByTestId("po-join").click();

    await expect(page.getByTestId("po-message")).toHaveText("no ends lie on each other: nothing was joined");

    expect(await source(page)).toBe(joined);
  });

  test("open and close: the closing line of a closed path stays as a line", async ({ page }) => {
    await openPage(page, "/pathops.html");

    await page.getByTestId("po-sample-tab").click();

    const open = await measure(page, "p0", [1]);

    await page.getByTestId("po-close").click();

    expect(await source(page)).toMatch(/ Z$/);

    const closed = await measure(page, "p0", [1]);

    // the closing line from the end back to the start: 45 long
    expect(Math.abs(closed.length - open.length - 45)).toBeLessThanOrEqual(0.05);

    await page.getByTestId("po-open").click();

    expect(await source(page)).toMatch(/L20 20$/);

    // drawn the same, only not closed any more
    expect(Math.abs((await measure(page, "p0", [1])).length - closed.length)).toBeLessThanOrEqual(0.05);
  });
});
