/**
 * E2E of bezier.html - case study of bezier.lib.ts: editing anchors, handles and node types of a path
 * with the real mouse and keyboard. Checks the text of the path after every gesture, that marks end under
 * the cursor (also inside a rotated and scaled group), that the mark shape shows the node type,
 * and that adding an anchor does not change the shape.
 *
 * Run all e2e tests:
 *   /bin/bash xx e2e
 *
 * Run only this file (headed locally, headless when CI=true or HEADLESS=true):
 *   ./node_modules/.bin/playwright test bezier.e2e.ts
 *
 * Run single test from this file by title:
 *   ./node_modules/.bin/playwright test bezier.e2e.ts -g "symmetric"
 *
 * Debug with inspector:
 *   ./node_modules/.bin/playwright test bezier.e2e.ts --debug
 */
import { test, expect } from "@playwright/test";
import type { Page } from "@playwright/test";

import { openPage } from "./e2e.helpers.ts";

const WAVE = "M10 40 C10 20 30 20 40 40 S70 60 70 40";

type Point = { x: number; y: number };

async function center(page: Page, testId: string): Promise<Point> {
  return page.getByTestId(testId).evaluate((element) => {
    const rect = element.getBoundingClientRect();

    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  });
}

/**
 * Screen position of a local point of the path, calculated by the browser.
 */
async function toScreen(page: Page, local: Point): Promise<Point> {
  return page.getByTestId("bz-path").evaluate((element, point) => {
    const path = element as SVGPathElement;

    const result = new DOMPoint(point.x, point.y).matrixTransform(path.getScreenCTM() as DOMMatrix);

    return { x: result.x, y: result.y };
  }, local);
}

async function open(page: Page): Promise<void> {
  await openPage(page, "/bezier.html");

  await page.getByTestId("bz-canvas").scrollIntoViewIfNeeded();
}

async function drag(page: Page, from: Point, dx: number, dy: number, modifier?: "Alt" | "Shift"): Promise<Point> {
  await page.mouse.move(from.x, from.y);

  if (modifier) {
    await page.keyboard.down(modifier);
  }

  await page.mouse.down();

  await page.mouse.move(from.x + dx / 2, from.y + dy / 2, { steps: 3 });

  await page.mouse.move(from.x + dx, from.y + dy, { steps: 3 });

  await page.mouse.up();

  if (modifier) {
    await page.keyboard.up(modifier);
  }

  return { x: from.x + dx, y: from.y + dy };
}

async function click(page: Page, testId: string, modifier?: "Alt" | "Shift"): Promise<void> {
  const point = await center(page, testId);

  if (modifier) {
    await page.keyboard.down(modifier);
  }

  await page.mouse.click(point.x, point.y);

  if (modifier) {
    await page.keyboard.up(modifier);
  }
}

function dist(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/**
 * Samples of the drawn path: used to prove that a shape did not change.
 */
async function sample(page: Page): Promise<Point[]> {
  return page.getByTestId("bz-path").evaluate((element) => {
    const path = element as SVGPathElement;

    const total = path.getTotalLength();

    return [0, 0.1, 0.25, 0.4, 0.5, 0.6, 0.75, 0.9, 1].map((part) => {
      const point = path.getPointAtLength(total * part);

      return { x: point.x, y: point.y };
    });
  });
}

test.describe("bezier.e2e.ts", () => {
  test("loads the wave: three anchors, the mark shape shows the estimated node type", async ({ page }) => {
    await open(page);

    await expect(page.getByTestId("header-title")).toHaveText("Bezier");

    await expect(page.getByTestId("bz-d")).toHaveText(WAVE);

    await expect(page.getByTestId("bz-count")).toHaveText("3");

    await expect(page.getByTestId("bz-anchor-0-0")).toHaveAttribute("data-shape", "square");

    await expect(page.getByTestId("bz-anchor-0-1")).toHaveAttribute("data-shape", "diamond");

    await expect(page.getByTestId("bz-anchor-0-2")).toHaveAttribute("data-shape", "square");

    // marks sit on the points of the path
    expect(dist(await center(page, "bz-anchor-0-1"), await toScreen(page, { x: 40, y: 40 }))).toBeLessThanOrEqual(0.5);

    expect(dist(await center(page, "bz-out-0-1"), await toScreen(page, { x: 50, y: 60 }))).toBeLessThanOrEqual(0.5);
  });

  test("dragging an anchor moves it with its handles and ends under the cursor", async ({ page }) => {
    await open(page);

    // 4px per unit: 8px, 20px = 2, 5 units
    const cursor = await drag(page, await center(page, "bz-anchor-0-1"), 8, 20);

    await expect(page.getByTestId("bz-d")).toHaveText("M10 40 C10 20 32 25 42 45 S70 60 70 40");

    expect(dist(await center(page, "bz-anchor-0-1"), cursor)).toBeLessThanOrEqual(0.5);

    await expect(page.getByTestId("bz-selected")).toHaveText("0:1");
  });

  test("symmetric: dragging one handle mirrors the other, S keeps its text", async ({ page }) => {
    await open(page);

    await drag(page, await center(page, "bz-out-0-1"), 20, -40);

    await expect(page.getByTestId("bz-d")).toHaveText("M10 40 C10 20 25 30 40 40 S70 60 70 40");

    await expect(page.getByTestId("bz-anchor-0-1")).toHaveAttribute("data-shape", "diamond");
  });

  test("alt + drag moves one handle alone and the anchor becomes a corner", async ({ page }) => {
    await open(page);

    await drag(page, await center(page, "bz-out-0-1"), 20, -40, "Alt");

    await expect(page.getByTestId("bz-d")).toHaveText("M10 40 C10 20 30 20 40 40 C55 50 70 60 70 40");

    await expect(page.getByTestId("bz-anchor-0-1")).toHaveAttribute("data-shape", "square");

    await expect(page.getByTestId("bz-log-2")).toHaveAttribute("data-rule", "expanded");
  });

  test("keys 1 2 3 switch the node type, the mark shape follows", async ({ page }) => {
    await open(page);

    await click(page, "bz-anchor-0-1");

    await expect(page.getByTestId("bz-type")).toHaveText("symmetric");

    await page.keyboard.press("3");

    await expect(page.getByTestId("bz-anchor-0-1")).toHaveAttribute("data-shape", "square");

    await expect(page.getByTestId("bz-type")).toHaveText("corner");

    // corner: nothing moved
    await expect(page.getByTestId("bz-d")).toHaveText(WAVE);

    // as a corner the other handle stays when one is dragged
    await drag(page, await center(page, "bz-out-0-1"), 20, -40);

    await expect(page.getByTestId("bz-d")).toHaveText("M10 40 C10 20 30 20 40 40 C55 50 70 60 70 40");

    await click(page, "bz-anchor-0-1");

    await page.keyboard.press("2");

    await expect(page.getByTestId("bz-anchor-0-1")).toHaveAttribute("data-shape", "circle");

    await page.keyboard.press("1");

    await expect(page.getByTestId("bz-anchor-0-1")).toHaveAttribute("data-shape", "diamond");

    await expect(page.getByTestId("bz-type")).toHaveText("symmetric");
  });

  test("buttons switch the type too", async ({ page }) => {
    await open(page);

    await click(page, "bz-anchor-0-1");

    await page.getByTestId("bz-type-corner").click();

    await expect(page.getByTestId("bz-anchor-0-1")).toHaveAttribute("data-shape", "square");

    await expect(page.getByTestId("bz-type-corner")).not.toHaveClass(/secondary/);
  });

  test("double click an anchor: curved becomes sharp and back", async ({ page }) => {
    await open(page);

    const anchor = await center(page, "bz-anchor-0-1");

    await page.mouse.dblclick(anchor.x, anchor.y);

    // the second curve can still be written as S: the handle it borrows is now the anchor itself
    await expect(page.getByTestId("bz-d")).toHaveText("M10 40 C10 20 40 40 40 40 S70 60 70 40");

    await expect(page.getByTestId("bz-in-0-1")).toHaveCount(0);

    await expect(page.getByTestId("bz-out-0-1")).toHaveCount(0);

    await page.mouse.dblclick(anchor.x, anchor.y);

    await expect(page.getByTestId("bz-in-0-1")).toHaveCount(1);

    await expect(page.getByTestId("bz-anchor-0-1")).toHaveAttribute("data-shape", "diamond");
  });

  test("double click a segment adds an anchor and the shape does not change", async ({ page }) => {
    await open(page);

    const before = await sample(page);

    // middle of the first curve: 21.25, 25
    const onCurve = await toScreen(page, { x: 21.25, y: 25 });

    await page.mouse.dblclick(onCurve.x, onCurve.y);

    await expect(page.getByTestId("bz-count")).toHaveText("4");

    const after = await sample(page);

    for (const [index, point] of before.entries()) {
      expect(dist(point, after[index]), `sample ${index}`).toBeLessThanOrEqual(0.05);
    }

    // split exactly in the middle of the curve: both new handles are equally long, so it is estimated symmetric
    await expect(page.getByTestId("bz-anchor-0-1")).toHaveAttribute("data-shape", "diamond");
  });

  test("dragging a segment adds an anchor which follows the cursor", async ({ page }) => {
    await open(page);

    const cursor = await drag(page, await toScreen(page, { x: 21.25, y: 25 }), 12, -16);

    await expect(page.getByTestId("bz-count")).toHaveText("4");

    expect(dist(await center(page, "bz-anchor-0-1"), cursor)).toBeLessThanOrEqual(0.5);
  });

  test("a plain click on a segment adds nothing", async ({ page }) => {
    await open(page);

    const onCurve = await toScreen(page, { x: 21.25, y: 25 });

    await page.mouse.click(onCurve.x, onCurve.y);

    await expect(page.getByTestId("bz-count")).toHaveText("3");

    await expect(page.getByTestId("bz-d")).toHaveText(WAVE);
  });

  test("delete key removes the selected anchor, alt + click removes too", async ({ page }) => {
    await open(page);

    await click(page, "bz-anchor-0-1");

    await page.keyboard.press("Delete");

    await expect(page.getByTestId("bz-d")).toHaveText("M10 40 C10 20 70 60 70 40");

    await expect(page.getByTestId("bz-count")).toHaveText("2");

    await click(page, "bz-anchor-0-1", "Alt");

    await expect(page.getByTestId("bz-count")).toHaveText("1");

    await expect(page.getByTestId("bz-d")).toHaveText("M10 40");
  });

  test("delete key removes the selected handle", async ({ page }) => {
    await open(page);

    await click(page, "bz-in-0-1");

    await expect(page.getByTestId("bz-selected")).toHaveText("handle in of 0:1");

    await page.keyboard.press("Backspace");

    await expect(page.getByTestId("bz-in-0-1")).toHaveCount(0);

    await expect(page.getByTestId("bz-anchor-0-1")).toHaveAttribute("data-shape", "square");

    await expect(page.getByTestId("bz-d")).toHaveText("M10 40 C10 20 40 40 40 40 C50 60 70 60 70 40");
  });

  test("alt + drag from an anchor pulls a missing handle out", async ({ page }) => {
    await open(page);

    await page.getByTestId("bz-input").fill("M10 40 L40 40 L70 40");

    await page.getByTestId("bz-input").blur();

    await expect(page.getByTestId("bz-out-0-1")).toHaveCount(0);

    await drag(page, await center(page, "bz-anchor-0-1"), 20, -40, "Alt");

    await expect(page.getByTestId("bz-out-0-1")).toHaveCount(1);

    await expect(page.getByTestId("bz-d")).toHaveText("M10 40 L40 40 C45 30 70 40 70 40");
  });

  test("arrows nudge the selected anchor, shift by ten", async ({ page }) => {
    await open(page);

    await click(page, "bz-anchor-0-0");

    await page.keyboard.press("ArrowRight");

    await expect(page.getByTestId("bz-d")).toHaveText("M11 40 C11 20 30 20 40 40 S70 60 70 40");

    await page.keyboard.press("Shift+ArrowDown");

    await expect(page.getByTestId("bz-d")).toHaveText("M11 50 C11 30 30 20 40 40 S70 60 70 40");
  });

  test("shift + click selects several anchors, they move together", async ({ page }) => {
    await open(page);

    await click(page, "bz-anchor-0-0");

    await click(page, "bz-anchor-0-2", "Shift");

    await expect(page.getByTestId("bz-selected")).toHaveText("0:0, 0:2");

    await page.keyboard.press("ArrowUp");

    await expect(page.getByTestId("bz-d")).toHaveText("M10 39 C10 19 30 20 40 40 S70 59 70 39");
  });

  test("shift + drag of a handle snaps its line to 45 degrees on screen", async ({ page }) => {
    await open(page);

    await click(page, "bz-anchor-0-1");

    await page.keyboard.press("3");

    await drag(page, await center(page, "bz-out-0-1"), 37, -11, "Shift");

    const anchor = await center(page, "bz-anchor-0-1");

    const handle = await center(page, "bz-out-0-1");

    const angle = (Math.atan2(handle.y - anchor.y, handle.x - anchor.x) * 180) / Math.PI;

    expect(Math.abs(angle / 45 - Math.round(angle / 45)) * 45).toBeLessThanOrEqual(1);
  });

  test("inside a rotated and scaled group marks sit on the path and a drag ends under the cursor", async ({ page }) => {
    await open(page);

    await page.getByTestId("bz-sample-tilted").click();

    await expect(page.getByTestId("bz-canvas")).toHaveAttribute("data-sample", "tilted");

    expect(dist(await center(page, "bz-anchor-0-0"), await toScreen(page, { x: 10, y: 10 }))).toBeLessThanOrEqual(0.5);

    const cursor = await drag(page, await center(page, "bz-anchor-0-2"), 31, 17);

    expect(dist(await center(page, "bz-anchor-0-2"), cursor)).toBeLessThanOrEqual(0.5);

    const handle = await drag(page, await center(page, "bz-out-0-0"), -15, 22);

    expect(dist(await center(page, "bz-out-0-0"), handle)).toBeLessThanOrEqual(0.5);
  });

  test("arcs stay arcs: the anchor next to one cannot be made symmetric, moving it keeps the arc", async ({ page }) => {
    await open(page);

    await page.getByTestId("bz-sample-tab").click();

    await expect(page.getByTestId("bz-count")).toHaveText("5");

    await click(page, "bz-anchor-0-2");

    await page.keyboard.press("1");

    await expect(page.getByTestId("bz-anchor-0-2")).toHaveAttribute("data-shape", "square");

    await expect(page.getByTestId("bz-d")).toHaveText("M10 10 h80 v30 a10 10 0 0 1 -10 10 H10 z");

    await drag(page, await center(page, "bz-anchor-0-1"), 20, 0);

    await expect(page.getByTestId("bz-d")).toHaveText("M10 10 h85 l-5 30 a10 10 0 0 1 -10 10 H10 z");
  });

  test("quadratic curve stays quadratic when an anchor moves", async ({ page }) => {
    await open(page);

    await page.getByTestId("bz-sample-quad").click();

    await click(page, "bz-anchor-0-0");

    await page.keyboard.press("ArrowUp");

    await expect(page.getByTestId("bz-d")).toContainText("Q");
  });

  test("invalid path data is reported and the drawing stays", async ({ page }) => {
    await open(page);

    await page.getByTestId("bz-input").fill("M10 10 Q");

    await expect(page.getByTestId("bz-error")).toContainText("expected a number");

    await expect(page.getByTestId("bz-path")).toHaveAttribute("d", WAVE);

    await page.getByTestId("bz-input").fill("M5 5 L60 60");

    await expect(page.getByTestId("bz-count")).toHaveText("2");
  });

  test("click on empty canvas clears the selection", async ({ page }) => {
    await open(page);

    await click(page, "bz-anchor-0-1");

    await expect(page.getByTestId("bz-selected")).toHaveText("0:1");

    const canvas = await page.getByTestId("bz-canvas").boundingBox();

    await page.mouse.click((canvas as { x: number }).x + 600, (canvas as { y: number }).y + 330);

    await expect(page.getByTestId("bz-selected")).toHaveText("none");
  });
});
