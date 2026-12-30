/**
 * E2E of pathdata.html - case study of pathdata.lib.ts: path data which keeps every segment as written
 * and rewrites only what an edit touched. Checks with the real mouse that dragging a point changes exactly
 * the expected segments of the text, that every demo of a rule ends in the expected text, and that the page
 * reports invalid input without losing the drawing.
 *
 * Run all e2e tests:
 *   /bin/bash xx e2e
 *
 * Run only this file (headed locally, headless when CI=true or HEADLESS=true):
 *   ./node_modules/.bin/playwright test pathdata.e2e.ts
 *
 * Run single test from this file by title:
 *   ./node_modules/.bin/playwright test pathdata.e2e.ts -g "demo"
 *
 * Debug with inspector:
 *   ./node_modules/.bin/playwright test pathdata.e2e.ts --debug
 */
import { test, expect } from "@playwright/test";
import type { Page } from "@playwright/test";

import { openPage } from "./e2e.helpers.ts";

const TAB = "M10 10 h80 v30 a10 10 0 0 1 -10 10 H10 z";

type Point = { x: number; y: number };

async function center(page: Page, testId: string): Promise<Point> {
  return page.getByTestId(testId).evaluate((element) => {
    const rect = element.getBoundingClientRect();

    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  });
}

async function drag(page: Page, testId: string, dx: number, dy: number): Promise<Point> {
  // the mouse can only reach what is inside of the viewport
  await page.getByTestId("pd-canvas").scrollIntoViewIfNeeded();

  const start = await center(page, testId);

  await page.mouse.move(start.x, start.y);

  await page.mouse.down();

  await page.mouse.move(start.x + dx / 2, start.y + dy / 2, { steps: 3 });

  await page.mouse.move(start.x + dx, start.y + dy, { steps: 3 });

  await page.mouse.up();

  return { x: start.x + dx, y: start.y + dy };
}

async function changedSegments(page: Page): Promise<string[]> {
  return page.locator('[data-testid^="pd-seg-"].pd-changed').evaluateAll((elements) => elements.map((element) => element.getAttribute("data-testid") || ""));
}

test.describe("pathdata.e2e.ts", () => {
  test("page loads with the example of the plan, text equals the attribute", async ({ page }) => {
    await openPage(page, "/pathdata.html");

    await expect(page.getByTestId("header-title")).toHaveText("Path data");

    await expect(page.getByTestId("pd-d")).toHaveText(TAB);

    await expect(page.getByTestId("pd-path")).toHaveAttribute("d", TAB);

    await expect(page.getByTestId("pd-input")).toHaveValue(TAB);

    await expect(page.getByTestId("pd-keep-count")).toHaveText("0 of 6 segments rewritten");

    // the first segment, M10 10, is already written the way the naive rewrite writes it
    await expect(page.getByTestId("pd-naive-count")).toHaveText("5 of 6 segments rewritten");
  });

  test("dragging a corner with the mouse rewrites only the two segments around it", async ({ page }) => {
    await openPage(page, "/pathdata.html");

    // the drawing is 480px wide for 120 units: 4px per unit, so 20px = 5 units
    const cursor = await drag(page, "pd-to-1", 20, 0);

    await expect(page.getByTestId("pd-d")).toHaveText("M10 10 h85 l-5 30 a10 10 0 0 1 -10 10 H10 z");

    await expect(page.getByTestId("pd-path")).toHaveAttribute("d", "M10 10 h85 l-5 30 a10 10 0 0 1 -10 10 H10 z");

    expect(await changedSegments(page)).toEqual(["pd-seg-1", "pd-seg-2"]);

    // the mark ended under the cursor
    const mark = await center(page, "pd-to-1");

    expect(Math.hypot(mark.x - cursor.x, mark.y - cursor.y)).toBeLessThanOrEqual(0.5);

    await expect(page.getByTestId("pd-log-1")).toContainText("kept h");

    await expect(page.getByTestId("pd-log-2")).toContainText("upgraded v → l");

    await expect(page.getByTestId("pd-keep-count")).toHaveText("2 of 6 segments rewritten");

    await expect(page.getByTestId("pd-naive-count")).toHaveText("5 of 6 segments rewritten");

    await expect(page.getByTestId("pd-naive")).toHaveText("M10 10 L95 10 L90 40 A10 10 0 0 1 80 50 L10 50 Z");
  });

  test("a second drag keeps what the first one left untouched", async ({ page }) => {
    await openPage(page, "/pathdata.html");

    await drag(page, "pd-to-1", 20, 0);

    await drag(page, "pd-to-4", 0, 8);

    // the arc text is still exactly as it was written
    await expect(page.getByTestId("pd-seg-3")).toHaveText(" a10 10 0 0 1 -10 10");

    await expect(page.getByTestId("pd-d")).toHaveText("M10 10 h85 l-5 30 a10 10 0 0 1 -10 10 L10 52 z");
  });

  const expected: Record<string, { d: string; changed: string[] }> = {
    locality: { d: "M10 10 h85 l-5 30 a10 10 0 0 1 -10 10 H10 z", changed: ["pd-seg-1", "pd-seg-2"] },
    keeptype: { d: "M10 10 h80 v35 a10 10 0 0 1 -10 5 H10 z", changed: ["pd-seg-2", "pd-seg-3"] },
    upgrade: { d: "M10 10 L50 15 V40 H10 Z", changed: ["pd-seg-1"] },
    expand: { d: "M10 40 C10 20 34 26 40 40 C50 60 70 60 70 40", changed: ["pd-seg-1", "pd-seg-2"] },
    arc: { d: "M10 10 h80 v30 a10 10 0 0 1 -14 14 L10 50 z", changed: ["pd-seg-3", "pd-seg-4"] },
    start: { d: "M14 16 l36 -6 l0 30 z", changed: ["pd-seg-0", "pd-seg-1"] },
  };

  for (const [id, result] of Object.entries(expected)) {
    test(`demo of rule "${id}" replays a drag and ends in the expected text`, async ({ page }) => {
      await openPage(page, "/pathdata.html");

      await page.getByTestId(`pd-demo-${id}`).click();

      await expect(page.getByTestId("pd-demos")).toHaveAttribute("data-played", id, { timeout: 10000 });

      await expect(page.getByTestId("pd-d")).toHaveText(result.d);

      await expect(page.getByTestId("pd-path")).toHaveAttribute("d", result.d);

      expect(await changedSegments(page)).toEqual(result.changed);
    });
  }

  test("control points of curves can be dragged, S is expanded", async ({ page }) => {
    await openPage(page, "/pathdata.html");

    await page.getByTestId("pd-input").fill("M10 40 C10 20 30 20 40 40 S70 60 70 40");

    await expect(page.getByTestId("pd-c2-1-hit")).toHaveCount(1);

    await page.getByTestId("pd-input").blur();

    await drag(page, "pd-c2-1", 16, 24);

    await expect(page.getByTestId("pd-d")).toHaveText("M10 40 C10 20 34 26 40 40 C50 60 70 60 70 40");

    await expect(page.getByTestId("pd-log-2")).toHaveAttribute("data-rule", "expanded");
  });

  test("invalid path data is reported and the last good drawing stays", async ({ page }) => {
    await openPage(page, "/pathdata.html");

    await page.getByTestId("pd-input").fill("M10 10 X");

    await expect(page.getByTestId("pd-error")).toContainText("unexpected >X< at position 7");

    await expect(page.getByTestId("pd-path")).toHaveAttribute("d", TAB);

    await page.getByTestId("pd-input").fill("M5 5 L60 60");

    await expect(page.getByTestId("pd-error")).toHaveText("");

    await expect(page.getByTestId("pd-path")).toHaveAttribute("d", "M5 5 L60 60");
  });

  test("hovering a segment of the text highlights it", async ({ page }) => {
    await openPage(page, "/pathdata.html");

    await page.getByTestId("pd-seg-3").hover();

    await expect(page.getByTestId("pd-seg-3")).toHaveClass(/pd-hovered/);

    await expect(page.getByTestId("pd-seg-1")).not.toHaveClass(/pd-hovered/);
  });
});
