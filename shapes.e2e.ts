/**
 * E2E of shapes.html - case study of shapes.lib.ts: shapes drawn with the real mouse and shapes converted to paths.
 *   - rect, ellipse and line by a drag, with the paint of a new object; one shape is one step
 *   - H1 a click or a trembling press creates nothing; H2 a drag up and to the left gives the same rect
 *   - shift (square, 45 degree line), alt (from the centre), Esc while dragging
 *   - H3 inside of a rotated and scaled group the corners are under press and release (0.5px)
 *   - H4 the path made from a rounded rect has the same outline (length, box, inside / outside of sample points)
 *   - H5 id, class, paint, transform and the place in the drawing order are kept
 *   - H6 a size in percent is refused
 *
 * Run all e2e tests:
 *   /bin/bash xx e2e
 *
 * Run only this file (headed locally, headless when CI=true or HEADLESS=true):
 *   ./node_modules/.bin/playwright test shapes.e2e.ts
 *
 * Run single test from this file by title:
 *   ./node_modules/.bin/playwright test shapes.e2e.ts -g "H4"
 *
 * Debug with inspector:
 *   ./node_modules/.bin/playwright test shapes.e2e.ts --debug
 */
import { test, expect } from "@playwright/test";
import type { Page } from "@playwright/test";

import { openPage } from "./e2e.helpers.ts";

type XY = { x: number; y: number };

/**
 * A point given in the units of an element of the drawing, in the window.
 */
async function screenOf(page: Page, local: XY, selector = "svg"): Promise<XY> {
  // the canvas is lower than the first screen of the page: every point has to be inside of the window
  await page.getByTestId("sh-canvas").scrollIntoViewIfNeeded();

  return page.getByTestId("sh-artwork").evaluate(
    (host, [css, point]) => {
      const element = (host.shadowRoot as ShadowRoot).querySelector(css as string) as SVGGraphicsElement;

      const matrix = element.getScreenCTM() as DOMMatrix;

      const at = point as { x: number; y: number };

      return { x: at.x * matrix.a + at.y * matrix.c + matrix.e, y: at.x * matrix.b + at.y * matrix.d + matrix.f };
    },
    [selector, local] as [string, XY],
  );
}

async function dragScreen(page: Page, a: XY, b: XY, keys: string[] = []): Promise<void> {
  await page.mouse.move(a.x, a.y);

  await page.mouse.down();

  await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 3 });

  for (const key of keys) {
    await page.keyboard.down(key);
  }

  await page.mouse.move(b.x, b.y, { steps: 3 });

  await page.mouse.up();

  for (const key of keys) {
    await page.keyboard.up(key);
  }
}

async function drag(page: Page, from: XY, to: XY, keys: string[] = []): Promise<void> {
  const a = await screenOf(page, from);

  const b = await screenOf(page, to);

  await dragScreen(page, a, b, keys);
}

const PAINT = 'fill="none" stroke="currentColor" stroke-width="1"';

/**
 * What can be measured of the outline of an element: its length, its box, and for a grid of points of the
 * drawing whether each is inside of its fill.
 */
async function outline(page: Page, selector: string): Promise<{ length: number; box: number[]; inside: string }> {
  return page.getByTestId("sh-artwork").evaluate((host, css) => {
    const shadow = host.shadowRoot as ShadowRoot;

    const element = shadow.querySelector(css) as SVGGeometryElement;

    const root = shadow.querySelector("svg") as SVGSVGElement;

    const box = element.getBBox();

    let inside = "";

    for (let y = box.y - 2; y <= box.y + box.height + 2; y += 1) {
      for (let x = box.x - 2; x <= box.x + box.width + 2; x += 1) {
        const point = root.createSVGPoint();

        point.x = x;

        point.y = y;

        inside += element.isPointInFill(point) ? "1" : "0";
      }
    }

    return { length: element.getTotalLength(), box: [box.x, box.y, box.width, box.height], inside };
  }, selector);
}

test.describe("shapes.e2e.ts", () => {
  test("rect, ellipse and line by a drag: paint of a new object, each is one step", async ({ page }) => {
    await openPage(page, "/shapes.html");

    await drag(page, { x: 20, y: 10 }, { x: 60, y: 40 });

    await expect(page.getByTestId("sh-last")).toHaveText(`<rect ${PAINT} x="20" y="10" width="40" height="30"/>`);

    await expect(page.getByTestId("sh-commits")).toHaveText("1");

    await page.getByTestId("sh-kind-ellipse").click();

    await drag(page, { x: 70, y: 10 }, { x: 110, y: 30 });

    await expect(page.getByTestId("sh-last")).toHaveText(`<ellipse ${PAINT} cx="90" cy="20" rx="20" ry="10"/>`);

    await page.getByTestId("sh-kind-line").click();

    await drag(page, { x: 20, y: 60 }, { x: 60, y: 50 });

    await expect(page.getByTestId("sh-last")).toHaveText(`<line ${PAINT} x1="20" y1="60" x2="60" y2="50"/>`);

    await expect(page.getByTestId("sh-commits")).toHaveText("3");

    // new shapes are appended: drawn on top
    const text = (await page.getByTestId("sh-text").textContent()) || "";

    expect(text).toMatch(/id="wide"[\s\S]*<rect fill="none"[\s\S]*<ellipse fill="none"[\s\S]*<line fill="none"/);
  });

  test("H1: a click or a trembling press creates nothing", async ({ page }) => {
    await openPage(page, "/shapes.html");

    const before = await page.getByTestId("sh-text").textContent();

    const point = await screenOf(page, { x: 30, y: 30 });

    await page.mouse.click(point.x, point.y);

    await page.mouse.move(point.x, point.y);

    await page.mouse.down();

    await page.mouse.move(point.x + 2, point.y + 1);

    await page.mouse.up();

    expect(await page.getByTestId("sh-text").textContent()).toBe(before);

    await expect(page.getByTestId("sh-commits")).toHaveText("0");
  });

  test("H2: a drag up and to the left gives the same rect as down and to the right", async ({ page }) => {
    await openPage(page, "/shapes.html");

    await drag(page, { x: 60, y: 40 }, { x: 20, y: 10 });

    await expect(page.getByTestId("sh-last")).toHaveText(`<rect ${PAINT} x="20" y="10" width="40" height="30"/>`);

    // it is really drawn: a rect with a negative size would have no box
    const drawn = await outline(page, "svg > rect:last-of-type");

    expect(drawn.box).toEqual([20, 10, 40, 30]);
  });

  test("shift: a square and a line in 45 degree steps; alt: from the centre; Esc: nothing", async ({ page }) => {
    await openPage(page, "/shapes.html");

    await drag(page, { x: 20, y: 10 }, { x: 60, y: 25 }, ["Shift"]);

    await expect(page.getByTestId("sh-last")).toHaveText(`<rect ${PAINT} x="20" y="10" width="40" height="40"/>`);

    await page.getByTestId("sh-kind-ellipse").click();

    await drag(page, { x: 90, y: 30 }, { x: 105, y: 40 }, ["Alt"]);

    await expect(page.getByTestId("sh-last")).toHaveText(`<ellipse ${PAINT} cx="90" cy="30" rx="15" ry="10"/>`);

    await page.getByTestId("sh-kind-line").click();

    await drag(page, { x: 20, y: 60 }, { x: 70, y: 63 }, ["Shift"]);

    await expect(page.getByTestId("sh-last")).toHaveText(new RegExp(`<line ${PAINT} x1="20" y1="60" x2="\\d+(\\.\\d+)?" y2="60"/>`));

    // Esc in the middle of a drag
    await expect(page.getByTestId("sh-commits")).toHaveText("3");

    const before = await page.getByTestId("sh-text").textContent();

    const a = await screenOf(page, { x: 20, y: 10 });

    await page.getByTestId("sh-canvas").focus();

    await page.mouse.move(a.x, a.y);

    await page.mouse.down();

    await page.mouse.move(a.x + 60, a.y + 40, { steps: 3 });

    await page.keyboard.press("Escape");

    await page.mouse.up();

    expect(await page.getByTestId("sh-text").textContent()).toBe(before);

    await expect(page.getByTestId("sh-commits")).toHaveText("3");
  });

  test("H3: inside of a rotated and scaled group the corners are under press and release", async ({ page }) => {
    await openPage(page, "/shapes.html");

    await page.getByTestId("sh-into-group").click();

    const base = await screenOf(page, { x: 0, y: 0 }, "#tilted");

    const press = { x: base.x + 17, y: base.y + 23 };

    const release = { x: base.x + 83, y: base.y + 71 };

    await dragScreen(page, press, release);

    await expect(page.getByTestId("sh-commits")).toHaveText("1");

    const corners = await page.getByTestId("sh-artwork").evaluate((host) => {
      const rect = (host.shadowRoot as ShadowRoot).querySelector("#tilted > rect:last-of-type") as SVGRectElement;

      const matrix = rect.getScreenCTM() as DOMMatrix;

      const box = rect.getBBox();

      return [
        { x: box.x, y: box.y },
        { x: box.x + box.width, y: box.y + box.height },
      ].map((point) => ({ x: point.x * matrix.a + point.y * matrix.c + matrix.e, y: point.x * matrix.b + point.y * matrix.d + matrix.f }));
    });

    // the drag is not along the axes of the group: press and release are two opposite corners
    expect(Math.hypot(corners[0].x - press.x, corners[0].y - press.y)).toBeLessThanOrEqual(0.5);

    expect(Math.hypot(corners[1].x - release.x, corners[1].y - release.y)).toBeLessThanOrEqual(0.5);
  });

  test("H4 and H5: a rounded rect becomes a path with the same outline, keeping id, class, paint, transform and its place", async ({ page }) => {
    await openPage(page, "/shapes.html");

    const before = await outline(page, "#card");

    const boxBefore = await page.getByTestId("sh-artwork").evaluate((host) => JSON.stringify(((host.shadowRoot as ShadowRoot).querySelector("#card") as Element).getBoundingClientRect()));

    await page.getByTestId("sh-convert-card").click();

    await expect(page.getByTestId("sh-last")).toHaveText(
      '<path id="card" class="note" d="M18 75 H52 A8 8 0 0 1 60 83 V97 A8 8 0 0 1 52 105 H18 A8 8 0 0 1 10 97 V83 A8 8 0 0 1 18 75 Z" fill="#8ab4f8" stroke="#202124" transform="rotate(-5 35 90)"/>',
    );

    const after = await outline(page, "#card");

    // the browser measures the length of a shape and of a path with arcs by different approximations:
    // the length is only a rough check, the box and the grid of points below are the exact ones
    expect(Math.abs(after.length - before.length) / before.length).toBeLessThanOrEqual(0.01);

    expect(after.box).toEqual(before.box);

    // every sampled point is on the same side of the outline as before
    expect(after.inside).toBe(before.inside);

    expect(after.inside).toContain("1");

    expect(after.inside).toContain("0");

    // on screen it did not move either (the transform is kept)
    const boxAfter = await page.getByTestId("sh-artwork").evaluate((host) => JSON.stringify(((host.shadowRoot as ShadowRoot).querySelector("#card") as Element).getBoundingClientRect()));

    expect(boxAfter).toBe(boxBefore);

    // still between the same neighbours
    const text = (await page.getByTestId("sh-text").textContent()) || "";

    expect(text).toMatch(/<\/g>\s*<path id="card"[^>]*\/>\s*<ellipse id="egg"/);

    await expect(page.getByTestId("sh-commits")).toHaveText("1");
  });

  test("H4: ellipse and polygon keep their outline", async ({ page }) => {
    await openPage(page, "/shapes.html");

    const egg = await outline(page, "#egg");

    await page.getByTestId("sh-convert-egg").click();

    await expect(page.getByTestId("sh-last")).toHaveText('<path id="egg" d="M108 95 A18 12 0 0 1 90 107 A18 12 0 0 1 72 95 A18 12 0 0 1 90 83 A18 12 0 0 1 108 95 Z" fill="#fdd663"/>');

    const eggAfter = await outline(page, "#egg");

    expect(Math.abs(eggAfter.length - egg.length) / egg.length).toBeLessThanOrEqual(0.01);

    expect(eggAfter.box).toEqual(egg.box);

    expect(eggAfter.inside).toBe(egg.inside);

    const tri = await outline(page, "#tri");

    await page.getByTestId("sh-convert-tri").click();

    await expect(page.getByTestId("sh-last")).toHaveText('<path id="tri" d="M115 108 L145 108 L130 82 Z" fill="#81c995"/>');

    const triAfter = await outline(page, "#tri");

    expect(Math.abs(triAfter.length - tri.length)).toBeLessThanOrEqual(0.01);

    expect(triAfter.inside).toBe(tri.inside);
  });

  test("H6: a width in percent is not guessed: refused with the reason, nothing changes", async ({ page }) => {
    await openPage(page, "/shapes.html");

    const before = await page.getByTestId("sh-text").textContent();

    await page.getByTestId("sh-convert-wide").click();

    await expect(page.getByTestId("sh-message")).toHaveText('width="15%" is not a plain number of units');

    expect(await page.getByTestId("sh-text").textContent()).toBe(before);

    await expect(page.getByTestId("sh-commits")).toHaveText("0");
  });
});
