/**
 * E2E of overlay.html - case study of overlay.lib.ts: the separate layer in screen pixels where editor
 * graphics live. Every error O1..O9 is MEASURED in fixed mode (has to be right) and in naive mode
 * (has to be wrong - "test of the tests"). Positions are checked against marker elements at the line ends.
 * Also proves that coords.lib.ts works for an artwork hosted in a shadow root (fixed mode hosts it there).
 *
 * Run all e2e tests:
 *   /bin/bash xx e2e
 *
 * Run only this file (headed locally, headless when CI=true or HEADLESS=true):
 *   ./node_modules/.bin/playwright test overlay.e2e.ts
 *
 * Run single test from this file by title:
 *   ./node_modules/.bin/playwright test overlay.e2e.ts -g "O7"
 *
 * Debug with inspector:
 *   ./node_modules/.bin/playwright test overlay.e2e.ts --debug
 */
import { test, expect } from "@playwright/test";
import type { Page } from "@playwright/test";

import { openPage } from "./e2e.helpers.ts";

const TOLERANCE = 0.5;

type Point = { x: number; y: number };

type Box = { x: number; y: number; width: number; height: number };

async function box(page: Page, testId: string): Promise<Box> {
  return page.getByTestId(testId).evaluate((element) => {
    const rect = element.getBoundingClientRect();

    return { x: rect.left, y: rect.top, width: rect.width, height: rect.height };
  });
}

async function center(page: Page, testId: string): Promise<Point> {
  const rect = await box(page, testId);

  return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
}

function dist(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

async function setMode(page: Page, id: string, mode: "fixed" | "naive"): Promise<void> {
  if ((await page.getByTestId(id).getAttribute("data-mode")) !== mode) {
    await page.getByTestId(`${id}-mode`).click();
  }

  await expect(page.getByTestId(id)).toHaveAttribute("data-mode", mode);
}

async function open(page: Page, id: string, mode: "fixed" | "naive"): Promise<void> {
  await openPage(page, "/overlay.html");

  await setMode(page, id, mode);

  await page.getByTestId(`${id}-canvas`).scrollIntoViewIfNeeded();
}

async function markError(page: Page, id: string): Promise<number> {
  let worst = 0;

  for (const index of [0, 1]) {
    worst = Math.max(worst, dist(await center(page, `${id}-anchor-${index}`), await center(page, `${id}-marker-${index}`)));
  }

  return worst;
}

async function zoom(page: Page, id: string, value: string): Promise<void> {
  await page.getByTestId(`${id}-zoom-${value}`).click();

  await expect(page.getByTestId(id)).toHaveAttribute("data-zoom", value);

  // overlay is redrawn in the next animation frame
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}

test.describe("overlay.e2e.ts", () => {
  test("page loads without problems, every card is there", async ({ page }) => {
    await openPage(page, "/overlay.html");

    await expect(page.getByTestId("header-title")).toHaveText("Overlay");

    for (const id of ["O1", "O2", "O3", "O4", "O5", "O6", "O7", "O8", "O9"]) {
      await expect(page.getByTestId(`card-${id}`)).toBeVisible();

      // marks sit on the line ends in every scene: coords work for artwork hosted in a shadow root
      expect(await markError(page, id), id).toBeLessThanOrEqual(TOLERANCE);
    }
  });

  test("O1: editor graphics leak into the file", async ({ page }) => {
    await open(page, "O1", "fixed");

    const before = await page.getByTestId("O1-path").evaluate((path) => new XMLSerializer().serializeToString((path as SVGPathElement).ownerSVGElement as SVGSVGElement));

    const end = await center(page, "O1-marker-1");

    await page.mouse.click(end.x, end.y);

    await expect(page.getByTestId("O1-selected")).toHaveText("1");

    const after = await page.getByTestId("O1-path").evaluate((path) => new XMLSerializer().serializeToString((path as SVGPathElement).ownerSVGElement as SVGSVGElement));

    expect(after).toBe(before);

    expect(after).not.toContain("data-editor");

    await expect(page.getByTestId("O1-leaked")).toHaveText("0");

    await setMode(page, "O1", "naive");

    await expect(page.getByTestId("O1-leaked")).toHaveText("2");
  });

  test("O2: a text edit wipes the handles", async ({ page }) => {
    await open(page, "O2", "fixed");

    await page.getByTestId("O2-textedit").click();

    await expect(page.getByTestId("O2-anchors")).toHaveText("2");

    expect(await markError(page, "O2")).toBeLessThanOrEqual(TOLERANCE);

    await setMode(page, "O2", "naive");

    await expect(page.getByTestId("O2-anchors")).toHaveText("2");

    await page.getByTestId("O2-textedit").click();

    await expect(page.getByTestId("O2-anchors")).toHaveText("0");
  });

  test("O3: handles change size with zoom", async ({ page }) => {
    await open(page, "O3", "fixed");

    for (const value of ["0.25", "1", "8"]) {
      await zoom(page, "O3", value);

      const mark = await box(page, "O3-anchor-1");

      expect(Math.abs(mark.width - 8), `width at ${value}`).toBeLessThanOrEqual(TOLERANCE);

      expect(Math.abs(mark.height - 8), `height at ${value}`).toBeLessThanOrEqual(TOLERANCE);

      expect(await markError(page, "O3")).toBeLessThanOrEqual(TOLERANCE);
    }

    await setMode(page, "O3", "naive");

    // scale(2) of the group times the zoom: 8 local units are 4px at 0.25x and 128px at 8x
    await zoom(page, "O3", "0.25");

    expect((await box(page, "O3-anchor-1")).width).toBeLessThan(5);

    await zoom(page, "O3", "8");

    expect((await box(page, "O3-anchor-1")).width).toBeGreaterThan(120);
  });

  test("O4: handles get deformed", async ({ page }) => {
    await open(page, "O4", "fixed");

    const fixed = await box(page, "O4-anchor-1");

    expect(Math.abs(fixed.width - fixed.height)).toBeLessThanOrEqual(0.1);

    await setMode(page, "O4", "naive");

    const naive = await box(page, "O4-anchor-1");

    expect(naive.width / naive.height).toBeGreaterThan(2.9);
  });

  test("O5: handles hidden", async ({ page }) => {
    await open(page, "O5", "fixed");

    await expect(page.getByTestId("O5-ontop")).toHaveText("yes");

    const end = await center(page, "O5-marker-1");

    await page.mouse.click(end.x, end.y);

    await expect(page.getByTestId("O5-selected")).toHaveText("1");

    await setMode(page, "O5", "naive");

    await expect(page.getByTestId("O5-ontop")).toHaveText("no");

    await page.mouse.click(end.x, end.y);

    await expect(page.getByTestId("O5-selected")).toHaveText("none");
  });

  test("O5: the covered end can be dragged out of the box and back, the line stays whole", async ({ page }) => {
    await open(page, "O5", "fixed");

    const start = await center(page, "O5-marker-1");

    const canvas = await box(page, "O5-canvas");

    // below the bottom edge of the box
    const outside = { x: start.x - 30, y: canvas.y + canvas.height + 40 };

    await page.mouse.move(start.x, start.y);

    await page.mouse.down();

    await page.mouse.move(outside.x, outside.y, { steps: 8 });

    await page.mouse.up();

    // the mark is where the end is, and it is still what the mouse hits there
    expect(dist(await center(page, "O5-anchor-1"), outside)).toBeLessThanOrEqual(TOLERANCE);

    const top = await page.evaluate((point) => {
      const element = document.elementFromPoint(point.x, point.y);

      return element === null ? null : element.getAttribute("data-testid");
    }, outside);

    expect(top).toBe("O5-anchor-1-hit");

    // nothing cuts the line: its drawn box reaches from the first end to the dragged one
    const line = await box(page, "O5-path");

    const first = await center(page, "O5-marker-0");

    expect(line.y + line.height).toBeGreaterThan(canvas.y + canvas.height - 1);

    expect(Math.abs(line.y - first.y)).toBeLessThanOrEqual(2);

    // and it can be brought back
    await page.mouse.move(outside.x, outside.y);

    await page.mouse.down();

    await page.mouse.move(start.x, start.y, { steps: 8 });

    await page.mouse.up();

    expect(dist(await center(page, "O5-marker-1"), start)).toBeLessThanOrEqual(TOLERANCE);
  });

  test("O6: styles of the user's svg repaint the editor", async ({ page }) => {
    await open(page, "O6", "fixed");

    await expect(page.getByTestId("O6-fill")).toHaveText("rgb(255, 255, 255)");

    await expect(page.getByTestId("O6-victim")).not.toHaveCSS("color", "rgb(255, 0, 0)");

    // the style sheet still works inside the artwork: the line of the user is painted by it
    await expect(page.getByTestId("O6-path")).toHaveCSS("fill", "rgb(255, 0, 0)");

    await setMode(page, "O6", "naive");

    await expect(page.getByTestId("O6-fill")).toHaveText("rgb(255, 0, 0)");

    await expect(page.getByTestId("O6-victim")).toHaveCSS("color", "rgb(255, 0, 0)");
  });

  test("O7: drag stops at the edge", async ({ page }) => {
    async function dragOutAndBack(): Promise<{ released: Point; marker: Point }> {
      const start = await center(page, "O7-marker-1");

      const canvas = await box(page, "O7-canvas");

      // a point outside of the canvas, to the right of it
      const outside = { x: canvas.x + canvas.width + 40, y: start.y + 10 };

      await page.mouse.move(start.x, start.y);

      await page.mouse.down();

      await page.mouse.move(outside.x, outside.y, { steps: 10 });

      await page.mouse.up();

      // back inside, with no button pressed
      await page.mouse.move(canvas.x + 60, canvas.y + 150, { steps: 6 });

      return { released: outside, marker: await center(page, "O7-marker-1") };
    }

    await open(page, "O7", "fixed");

    const fixed = await dragOutAndBack();

    expect(dist(fixed.marker, fixed.released)).toBeLessThanOrEqual(TOLERANCE);

    await setMode(page, "O7", "naive");

    const naive = await dragOutAndBack();

    // the editor never heard the release: the point followed the mouse back into the canvas
    expect(dist(naive.marker, naive.released)).toBeGreaterThan(50);
  });

  test("O8: hit area too small", async ({ page }) => {
    await open(page, "O8", "fixed");

    const end = await center(page, "O8-marker-0");

    await page.mouse.click(end.x + 5, end.y);

    await expect(page.getByTestId("O8-selected")).toHaveText("0");

    await page.mouse.click(end.x + 9, end.y);

    await expect(page.getByTestId("O8-selected")).toHaveText("none");

    await setMode(page, "O8", "naive");

    await page.mouse.click(end.x + 5, end.y);

    await expect(page.getByTestId("O8-selected")).toHaveText("none");

    await page.mouse.click(end.x + 2, end.y);

    await expect(page.getByTestId("O8-selected")).toHaveText("0");
  });

  test("O9: drift", async ({ page }) => {
    await open(page, "O9", "fixed");

    for (const value of ["2", "0.25", "1"]) {
      await zoom(page, "O9", value);

      expect(await markError(page, "O9"), `zoom ${value}`).toBeLessThanOrEqual(TOLERANCE);
    }

    // causes of movement which need no redraw: page scroll and window resize
    await page.evaluate(() => window.scrollBy(0, -40));

    expect(await markError(page, "O9")).toBeLessThanOrEqual(TOLERANCE);

    await page.setViewportSize({ width: 950, height: 650 });

    await page.getByTestId("O9-canvas").scrollIntoViewIfNeeded();

    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));

    expect(await markError(page, "O9")).toBeLessThanOrEqual(TOLERANCE);

    await setMode(page, "O9", "naive");

    await zoom(page, "O9", "2");

    expect(await markError(page, "O9")).toBeGreaterThan(50);
  });

  test("drag with the real mouse ends under the cursor, also after zoom", async ({ page }) => {
    await open(page, "O9", "fixed");

    await zoom(page, "O9", "2");

    const start = await center(page, "O9-marker-0");

    await page.mouse.move(start.x, start.y);

    await page.mouse.down();

    await page.mouse.move(start.x + 33, start.y + 21, { steps: 6 });

    await page.mouse.up();

    expect(dist(await center(page, "O9-marker-0"), { x: start.x + 33, y: start.y + 21 })).toBeLessThanOrEqual(TOLERANCE);

    expect(await markError(page, "O9")).toBeLessThanOrEqual(TOLERANCE);
  });
});
