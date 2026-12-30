/**
 * E2E of pen.html - case study of pen.lib.ts: paths drawn with the real mouse, compared with the expected "d".
 *   - triangle by three clicks and a click on the first anchor; S curve by two drags; alt breaks the pair
 *   - one finished path is one step of history, with the paint of a new object from the config
 *   - N1 a trembling click stays a corner
 *   - N2 closing with a drag keeps the first handle
 *   - N3 inside of a rotated and scaled group every anchor lands under its click (0.5px)
 *   - N4 Esc leaves nothing, Enter keeps the open path, a single anchor is not kept, leaving the tool keeps
 *   - N5 a double click adds one anchor
 *   - Backspace removes the last anchor, shift constrains to 45 degrees
 *
 * Run all e2e tests:
 *   /bin/bash xx e2e
 *
 * Run only this file (headed locally, headless when CI=true or HEADLESS=true):
 *   ./node_modules/.bin/playwright test pen.e2e.ts
 *
 * Run single test from this file by title:
 *   ./node_modules/.bin/playwright test pen.e2e.ts -g "N3"
 *
 * Debug with inspector:
 *   ./node_modules/.bin/playwright test pen.e2e.ts --debug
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
  await page.getByTestId("pn-canvas").scrollIntoViewIfNeeded();

  return page.getByTestId("pn-artwork").evaluate(
    (host, [css, point]) => {
      const element = (host.shadowRoot as ShadowRoot).querySelector(css as string) as SVGGraphicsElement;

      const matrix = element.getScreenCTM() as DOMMatrix;

      const at = point as { x: number; y: number };

      return { x: at.x * matrix.a + at.y * matrix.c + matrix.e, y: at.x * matrix.b + at.y * matrix.d + matrix.f };
    },
    [selector, local] as [string, XY],
  );
}

async function click(page: Page, local: XY, selector = "svg"): Promise<XY> {
  const point = await screenOf(page, local, selector);

  await page.mouse.click(point.x, point.y);

  return point;
}

/**
 * Press at one point of the drawing, drag to another, release.
 */
async function drag(page: Page, from: XY, to: XY, options: { alt?: boolean; selector?: string } = {}): Promise<void> {
  const a = await screenOf(page, from, options.selector || "svg");

  const b = await screenOf(page, to, options.selector || "svg");

  await page.mouse.move(a.x, a.y);

  await page.mouse.down();

  await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 3 });

  if (options.alt) {
    await page.keyboard.down("Alt");
  }

  await page.mouse.move(b.x, b.y, { steps: 3 });

  await page.mouse.up();

  if (options.alt) {
    await page.keyboard.up("Alt");
  }
}

async function markCenter(page: Page, testId: string): Promise<XY> {
  let center: XY | null = null;

  await expect
    .poll(async () => {
      const box = await page.getByTestId(testId).boundingBox();

      center = box === null ? null : { x: box.x + box.width / 2, y: box.y + box.height / 2 };

      return center !== null;
    })
    .toBe(true);

  return center as unknown as XY;
}

test.describe("pen.e2e.ts", () => {
  test("three clicks and a click on the first anchor: a closed triangle, one step of history, paint from the config", async ({ page }) => {
    await openPage(page, "/pen.html");

    await click(page, { x: 20, y: 20 });

    await expect(page.getByTestId("pn-status")).toHaveText("drawing: 1 anchor");

    await click(page, { x: 60, y: 20 });

    await click(page, { x: 40, y: 50 });

    await expect(page.getByTestId("pn-d")).toHaveText("M20 20 L60 20 L40 50");

    // while drawing nothing is in history yet
    await expect(page.getByTestId("pn-commits")).toHaveText("0");

    await click(page, { x: 20, y: 20 });

    await expect(page.getByTestId("pn-status")).toHaveText("nothing is being drawn");

    await expect(page.getByTestId("pn-last")).toHaveText("M20 20 L60 20 L40 50 Z");

    await expect(page.getByTestId("pn-commits")).toHaveText("1");

    await expect(page.getByTestId("pn-count")).toHaveText("1");

    await expect(page.getByTestId("pn-text")).toContainText('<path fill="none" stroke="currentColor" stroke-width="1" stroke-linecap="round" stroke-linejoin="round" d="M20 20 L60 20 L40 50 Z"/>');

    // marks are gone with the end of the drawing
    await expect(page.getByTestId("pn-anchor-0")).toHaveCount(0);
  });

  test("two drags: an S curve with handles on both sides; alt moves one handle alone", async ({ page }) => {
    await openPage(page, "/pen.html");

    await drag(page, { x: 20, y: 60 }, { x: 40, y: 30 });

    await drag(page, { x: 100, y: 60 }, { x: 120, y: 90 });

    await expect(page.getByTestId("pn-d")).toHaveText("M20 60 C40 30 80 30 100 60");

    // handles of the placed anchors are shown
    await expect(page.getByTestId("pn-out-0")).toHaveCount(1);

    await expect(page.getByTestId("pn-in-1")).toHaveCount(1);

    // third anchor: alt in the middle of the drag leaves the incoming handle where it was
    await drag(page, { x: 150, y: 60 }, { x: 150, y: 80 }, { alt: true });

    await page.keyboard.press("Enter");

    const d = (await page.getByTestId("pn-last").textContent()) || "";

    // incoming handle of the last anchor is the mirror of the half way point of the drag, not of its end
    expect(d).toBe("M20 60 C40 30 80 30 100 60 C120 90 150 50 150 60");
  });

  test("N1: a click with a trembling hand stays a corner", async ({ page }) => {
    await openPage(page, "/pen.html");

    const first = await screenOf(page, { x: 20, y: 20 });

    await page.mouse.move(first.x, first.y);

    await page.mouse.down();

    await page.mouse.move(first.x + 2, first.y + 1);

    await page.mouse.up();

    await click(page, { x: 80, y: 20 });

    await expect(page.getByTestId("pn-d")).toHaveText("M20 20 L80 20");

    await expect(page.getByTestId("pn-out-0")).toHaveCount(0);
  });

  test("N2: closing with a drag shapes the closing curve and keeps the first handle", async ({ page }) => {
    await openPage(page, "/pen.html");

    await drag(page, { x: 20, y: 40 }, { x: 30, y: 20 });

    await click(page, { x: 80, y: 40 });

    await click(page, { x: 50, y: 90 });

    await drag(page, { x: 20, y: 40 }, { x: 26, y: 31 });

    await expect(page.getByTestId("pn-status")).toHaveText("nothing is being drawn");

    // out handle 30 20 from the very first drag is still there; the incoming one mirrors the closing drag
    await expect(page.getByTestId("pn-last")).toHaveText("M20 40 C30 20 80 40 80 40 L50 90 C50 90 14 49 20 40 Z");
  });

  test("N3: inside of a rotated and scaled group every anchor lands under its click", async ({ page }) => {
    await openPage(page, "/pen.html");

    await page.getByTestId("pn-into-group").click();

    // screen points chosen freely, not on round coordinates of the group
    const base = await screenOf(page, { x: 0, y: 0 }, "#tilted");

    const clicks = [
      { x: base.x + 13, y: base.y + 21 },
      { x: base.x + 71, y: base.y + 34 },
      { x: base.x + 40, y: base.y + 88 },
    ];

    for (const [index, point] of clicks.entries()) {
      await page.mouse.click(point.x, point.y);

      const mark = await markCenter(page, `pn-anchor-${index}`);

      expect(Math.hypot(mark.x - point.x, mark.y - point.y)).toBeLessThanOrEqual(0.5);
    }

    await page.keyboard.press("Enter");

    await expect(page.getByTestId("pn-count")).toHaveText("1");

    // the path really is inside of the group, and its points are where the clicks were
    const ends = await page.getByTestId("pn-artwork").evaluate((host) => {
      const path = (host.shadowRoot as ShadowRoot).querySelector("#tilted > path") as SVGPathElement;

      const matrix = path.getScreenCTM() as DOMMatrix;

      return [0, path.getTotalLength()].map((length) => {
        const point = path.getPointAtLength(length);

        return { x: point.x * matrix.a + point.y * matrix.c + matrix.e, y: point.x * matrix.b + point.y * matrix.d + matrix.f };
      });
    });

    expect(Math.hypot(ends[0].x - clicks[0].x, ends[0].y - clicks[0].y)).toBeLessThanOrEqual(0.5);

    expect(Math.hypot(ends[1].x - clicks[2].x, ends[1].y - clicks[2].y)).toBeLessThanOrEqual(0.5);
  });

  test("N4: Esc leaves nothing behind; Enter keeps the open path; one anchor is not a path; leaving keeps", async ({ page }) => {
    await openPage(page, "/pen.html");

    const before = await page.getByTestId("pn-text").textContent();

    await click(page, { x: 20, y: 20 });

    await click(page, { x: 60, y: 20 });

    // the growing path is visible in the drawing
    await expect(page.getByTestId("pn-count")).toHaveText("1");

    await page.keyboard.press("Escape");

    await expect(page.getByTestId("pn-count")).toHaveText("0");

    await expect(page.getByTestId("pn-commits")).toHaveText("0");

    expect(await page.getByTestId("pn-text").textContent()).toBe(before);

    await expect(page.getByTestId("pn-anchor-0")).toHaveCount(0);

    // a single anchor: nothing to keep
    await click(page, { x: 20, y: 20 });

    await page.keyboard.press("Enter");

    await expect(page.getByTestId("pn-count")).toHaveText("0");

    await expect(page.getByTestId("pn-commits")).toHaveText("0");

    // Enter keeps an open path
    await click(page, { x: 20, y: 20 });

    await click(page, { x: 60, y: 20 });

    await page.keyboard.press("Enter");

    await expect(page.getByTestId("pn-last")).toHaveText("M20 20 L60 20");

    await expect(page.getByTestId("pn-commits")).toHaveText("1");

    // leaving in the middle (here: choosing another place to draw) keeps what was drawn
    await click(page, { x: 20, y: 80 });

    await click(page, { x: 60, y: 80 });

    await page.getByTestId("pn-into-group").click();

    await expect(page.getByTestId("pn-last")).toHaveText("M20 80 L60 80");

    await expect(page.getByTestId("pn-commits")).toHaveText("2");

    await expect(page.getByTestId("pn-count")).toHaveText("2");
  });

  test("N5: a double click adds one anchor, not a segment of no length", async ({ page }) => {
    await openPage(page, "/pen.html");

    await click(page, { x: 20, y: 20 });

    const point = await screenOf(page, { x: 70, y: 20 });

    await page.mouse.dblclick(point.x, point.y);

    await expect(page.getByTestId("pn-d")).toHaveText("M20 20 L70 20");

    await expect(page.getByTestId("pn-canvas")).toHaveAttribute("data-anchors", "2");
  });

  test("Backspace removes the last anchor and drawing goes on; shift keeps to 45 degree steps", async ({ page }) => {
    await openPage(page, "/pen.html");

    await click(page, { x: 20, y: 20 });

    await click(page, { x: 60, y: 20 });

    await click(page, { x: 60, y: 70 });

    await page.keyboard.press("Backspace");

    await expect(page.getByTestId("pn-d")).toHaveText("M20 20 L60 20");

    await page.getByTestId("pn-back").click();

    await expect(page.getByTestId("pn-d")).toHaveText("M20 20");

    // shift: a click a little off the horizontal lands on it
    await page.getByTestId("pn-canvas").focus();

    await page.keyboard.down("Shift");

    await click(page, { x: 90, y: 24 });

    await page.keyboard.up("Shift");

    const d = (await page.getByTestId("pn-d").textContent()) || "";

    const numbers = d.split(/[ML ]+/).filter(Boolean).map(Number);

    expect(numbers[3]).toBe(20);

    expect(Math.abs(numbers[2] - 90)).toBeLessThanOrEqual(1);

    // the rubber band follows the pointer from the last anchor
    const hover = await screenOf(page, { x: 120, y: 60 });

    await page.mouse.move(hover.x, hover.y);

    await expect(page.getByTestId("pn-band")).toHaveCount(1);
  });
});
