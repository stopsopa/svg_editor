/**
 * E2E of coords.html - case study of coords.lib.ts: conversion between screen pixels and local coordinates
 * of an element. Everything is MEASURED in pixels against an independent oracle (a tiny marker element
 * at the line end, positioned by the layout of the browser, not by getScreenCTM which is the API under test):
 *   - fixtures: the same line under 12 kinds of transforms - dots sit on the line ends, a real mouse drag
 *     ends under the cursor, a click on a line end selects it
 *   - error gallery E1..E8: fixed mode is right, and the same assertions against the naive mode
 *     come out wrong by the expected amount ("test of the tests")
 *
 * Run all e2e tests:
 *   /bin/bash xx e2e
 *
 * Run only this file (headed locally, headless when CI=true or HEADLESS=true):
 *   ./node_modules/.bin/playwright test coords.e2e.ts
 *
 * Run single test from this file by title:
 *   ./node_modules/.bin/playwright test coords.e2e.ts -g "E2"
 *
 * Debug with inspector:
 *   ./node_modules/.bin/playwright test coords.e2e.ts --debug
 */
import { test, expect } from "@playwright/test";
import type { Page } from "@playwright/test";

import { openPage } from "./e2e.helpers.ts";

const TOLERANCE = 0.5;

const fixtures = [
  "fx-plain",
  "fx-translate",
  "fx-scale",
  "fx-uneven",
  "fx-rotate",
  "fx-skew",
  "fx-nested",
  "fx-own",
  "fx-viewbox",
  "fx-aspect",
  "fx-origin",
  "fx-zoom",
];

type Point = { x: number; y: number };

async function center(page: Page, testId: string): Promise<Point> {
  return page.getByTestId(testId).evaluate((element) => {
    const rect = element.getBoundingClientRect();

    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  });
}

function dist(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

async function setMode(page: Page, id: string, mode: "fixed" | "naive"): Promise<void> {
  const stage = page.getByTestId(id);

  const current = await stage.getAttribute("data-mode");

  if (current !== mode) {
    await page.getByTestId(`${id}-mode`).click();
  }

  await expect(stage).toHaveAttribute("data-mode", mode);
}

async function show(page: Page, id: string): Promise<void> {
  await page.getByTestId(`${id}-canvas`).scrollIntoViewIfNeeded();
}

/**
 * Real mouse drag starting exactly at the given line end. Returns where the cursor ended.
 */
async function dragEnd(page: Page, id: string, index: number, dx: number, dy: number): Promise<Point> {
  const start = await center(page, `${id}-marker-${index}`);

  await page.mouse.move(start.x, start.y);

  await page.mouse.down();

  await page.mouse.move(start.x + dx / 2, start.y + dy / 2, { steps: 4 });

  await page.mouse.move(start.x + dx, start.y + dy, { steps: 4 });

  await page.mouse.up();

  return { x: start.x + dx, y: start.y + dy };
}

/**
 * Biggest distance between an anchor dot and the line end it belongs to.
 */
async function dotError(page: Page, id: string): Promise<number> {
  let worst = 0;

  for (const index of [0, 1]) {
    const dot = await center(page, `${id}-anchor-${index}`);

    const marker = await center(page, `${id}-marker-${index}`);

    worst = Math.max(worst, dist(dot, marker));
  }

  return worst;
}

function decimalsOf(d: string): number[] {
  return (d.match(/-?\d+(\.\d+)?/g) || []).map((token) => (token.includes(".") ? token.split(".")[1].length : 0));
}

test.describe("coords.e2e.ts: page", () => {
  test("loads without problems and links back to dashboard", async ({ page }) => {
    await openPage(page, "/coords.html");

    await expect(page.getByTestId("header-title")).toHaveText("Coordinates");

    for (const id of ["E1", "E2", "E3", "E4", "E5", "E6", "E7", "E8"]) {
      await expect(page.getByTestId(`card-${id}`)).toBeVisible();
    }

    await page.getByTestId("header-dashboard").click();

    await expect(page).toHaveURL(/dashboard\.html/);
  });
});

test.describe("coords.e2e.ts: fixtures, fixed mode", () => {
  for (const id of fixtures) {
    test(`${id}: dots on the line ends, drag ends under the cursor, click selects`, async ({ page }) => {
      await openPage(page, "/coords.html");

      await show(page, id);

      // E1
      expect(await dotError(page, id)).toBeLessThanOrEqual(TOLERANCE);

      // E4
      const first = await center(page, `${id}-marker-0`);

      await page.mouse.click(first.x, first.y);

      await expect(page.getByTestId(`${id}-selected`)).toHaveText("0");

      // E2 / E3
      const cursor = await dragEnd(page, id, 1, 37, -23);

      expect(dist(await center(page, `${id}-marker-1`), cursor)).toBeLessThanOrEqual(TOLERANCE);

      expect(await dotError(page, id)).toBeLessThanOrEqual(TOLERANCE);

      // the other end did not move
      expect(dist(await center(page, `${id}-marker-0`), first)).toBeLessThanOrEqual(0.01);

      // E7: nothing longer than max precision is written, no NaN
      const d = (await page.getByTestId(`${id}-d`).textContent()) || "";

      expect(d).not.toContain("NaN");

      expect(Math.max(...decimalsOf(d))).toBeLessThanOrEqual(3);
    });
  }

  test("dots stay on the line ends after page scroll and window resize (no drift)", async ({ page }) => {
    await openPage(page, "/coords.html");

    await show(page, "fx-nested");

    await page.evaluate(() => window.scrollBy(0, -57));

    expect(await dotError(page, "fx-nested")).toBeLessThanOrEqual(TOLERANCE);

    await page.setViewportSize({ width: 900, height: 700 });

    await show(page, "fx-nested");

    expect(await dotError(page, "fx-nested")).toBeLessThanOrEqual(TOLERANCE);
  });
});

test.describe("coords.e2e.ts: fixtures, naive mode has to be measurably wrong", () => {
  for (const id of fixtures.filter((name) => name !== "fx-plain")) {
    test(`${id}: dots are away from the line ends and a click on a line end selects nothing`, async ({ page }) => {
      await openPage(page, "/coords.html");

      await setMode(page, id, "naive");

      await show(page, id);

      expect(await dotError(page, id)).toBeGreaterThan(2);

      const second = await center(page, `${id}-marker-1`);

      await page.mouse.click(second.x, second.y);

      await expect(page.getByTestId(`${id}-selected`)).toHaveText("none");
    });
  }

  test("fx-plain: with no transform at all the naive way happens to be right", async ({ page }) => {
    await openPage(page, "/coords.html");

    await setMode(page, "fx-plain", "naive");

    await show(page, "fx-plain");

    expect(await dotError(page, "fx-plain")).toBeLessThanOrEqual(TOLERANCE);
  });
});

test.describe("coords.e2e.ts: error gallery", () => {
  test("E1: handles in the wrong place", async ({ page }) => {
    await openPage(page, "/coords.html");

    await show(page, "E1");

    expect(await dotError(page, "E1")).toBeLessThanOrEqual(TOLERANCE);

    await expect(page.getByTestId("E1-error")).toHaveText(/^0\.\d\d$/);

    await setMode(page, "E1", "naive");

    // dot of the second end is drawn at 50,10 while the end is at 200,70: hypot(150, 60) = 161.55
    const error = await dotError(page, "E1");

    expect(error).toBeGreaterThan(160);

    expect(error).toBeLessThan(163);
  });

  test("E2: drag by the wrong distance", async ({ page }) => {
    await openPage(page, "/coords.html");

    await show(page, "E2");

    const fixedCursor = await dragEnd(page, "E2", 1, 30, 0);

    expect(dist(await center(page, "E2-marker-1"), fixedCursor)).toBeLessThanOrEqual(TOLERANCE);

    await expect(page.getByTestId("E2-d")).toHaveText("M10 10 L65 10");

    await setMode(page, "E2", "naive");

    const naiveCursor = await dragEnd(page, "E2", 1, 30, 0);

    // scale(2): the point moved 60px while the cursor moved 30px
    const error = dist(await center(page, "E2-marker-1"), naiveCursor);

    expect(error).toBeGreaterThan(29);

    expect(error).toBeLessThan(31);

    await expect(page.getByTestId("E2-d")).toHaveText("M10 10 L80 10");
  });

  test("E3: drag in the wrong direction", async ({ page }) => {
    await openPage(page, "/coords.html");

    await show(page, "E3");

    const fixedCursor = await dragEnd(page, "E3", 1, 40, 0);

    expect(dist(await center(page, "E3-marker-1"), fixedCursor)).toBeLessThanOrEqual(TOLERANCE);

    await setMode(page, "E3", "naive");

    const before = await center(page, "E3-marker-1");

    const naiveCursor = await dragEnd(page, "E3", 1, 40, 0);

    const after = await center(page, "E3-marker-1");

    // rotate(90): dragged 40px right, the point went 40px down
    expect(Math.abs(after.x - before.x)).toBeLessThanOrEqual(TOLERANCE);

    expect(after.y - before.y).toBeGreaterThan(39);

    expect(dist(after, naiveCursor)).toBeGreaterThan(55);
  });

  test("E4: hit test never matches", async ({ page }) => {
    await openPage(page, "/coords.html");

    await show(page, "E4");

    const end = await center(page, "E4-marker-0");

    await page.mouse.click(end.x, end.y);

    await expect(page.getByTestId("E4-selected")).toHaveText("0");

    // tolerance is in screen pixels: 5px away still hits, 9px away does not
    await page.mouse.click(end.x + 5, end.y);

    await expect(page.getByTestId("E4-selected")).toHaveText("0");

    await page.mouse.click(end.x, end.y + 9);

    await expect(page.getByTestId("E4-selected")).toHaveText("none");

    await setMode(page, "E4", "naive");

    await page.mouse.click(end.x, end.y);

    await expect(page.getByTestId("E4-selected")).toHaveText("none");
  });

  test("E5: wrong snap angle", async ({ page }) => {
    await openPage(page, "/coords.html");

    await show(page, "E5");

    async function angle(): Promise<number> {
      const a = await center(page, "E5-marker-0");

      const b = await center(page, "E5-marker-1");

      return (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
    }

    function offGrid(value: number): number {
      return Math.abs(value / 45 - Math.round(value / 45)) * 45;
    }

    await page.keyboard.down("Shift");

    await dragEnd(page, "E5", 1, 30, 60);

    await page.keyboard.up("Shift");

    expect(offGrid(await angle())).toBeLessThanOrEqual(0.5);

    await setMode(page, "E5", "naive");

    await page.keyboard.down("Shift");

    await dragEnd(page, "E5", 1, 30, 60);

    await page.keyboard.up("Shift");

    expect(offGrid(await angle())).toBeGreaterThan(5);
  });

  test("E6: zero scale", async ({ page }) => {
    await openPage(page, "/coords.html");

    await show(page, "E6");

    await expect(page.getByTestId("E6-status")).toHaveText("not editable on canvas");

    await expect(page.getByTestId("E6-anchor-0")).toHaveCount(0);

    await page.getByTestId("E6-nudge").click();

    await expect(page.getByTestId("E6-d")).toHaveText("M10 10 L50 10");

    await expect(page.getByTestId("E6-path")).toHaveAttribute("d", "M10 10 L50 10");

    await setMode(page, "E6", "naive");

    await page.getByTestId("E6-nudge").click();

    await expect(page.getByTestId("E6-d")).toContainText("NaN");
  });

  test("E7: float noise", async ({ page }) => {
    await openPage(page, "/coords.html");

    await show(page, "E7");

    await page.getByTestId("E7-nudge").click();

    const fixed = (await page.getByTestId("E7-d").textContent()) || "";

    // scale(3): one unit is 3px, a tenth of a pixel needs 2 decimals
    expect(Math.max(...decimalsOf(fixed))).toBeLessThanOrEqual(2);

    expect(fixed).toBe("M10 10 L60.33 15.67");

    await setMode(page, "E7", "naive");

    await page.getByTestId("E7-nudge").click();

    const naive = (await page.getByTestId("E7-d").textContent()) || "";

    expect(Math.max(...decimalsOf(naive))).toBeGreaterThan(6);
  });

  test("E8: element not rendered", async ({ page }) => {
    await openPage(page, "/coords.html");

    await show(page, "E8");

    await expect(page.getByTestId("E8-status")).toHaveText("not editable on canvas");

    await expect(page.getByTestId("E8-anchor-0")).toHaveCount(0);

    await page.getByTestId("E8-nudge").click();

    await expect(page.getByTestId("E8-d")).toHaveText("M10 10 L50 10");

    await setMode(page, "E8", "naive");

    await expect(page.getByTestId("E8-status")).toHaveText("editable");
  });

  test("play replays the drag in naive and then in fixed mode", async ({ page }) => {
    await openPage(page, "/coords.html");

    await show(page, "E2");

    await page.getByTestId("E2-play").click();

    await expect(page.getByTestId("E2")).toHaveAttribute("data-mode", "naive");

    await expect(page.getByTestId("E2-d")).toHaveText("M10 10 L80 10");

    await expect(page.getByTestId("E2")).toHaveAttribute("data-mode", "fixed", { timeout: 10000 });

    await expect(page.getByTestId("E2-d")).toHaveText("M10 10 L65 10");
  });
});

test.describe("coords.e2e.ts: playground", () => {
  test("dots follow the line for any slider setting and a drag ends under the cursor", async ({ page }) => {
    await openPage(page, "/coords.html");

    const settings: Record<string, string>[] = [
      { tx: "60", ty: "90", sx: "3.2", sy: "0.6", rotate: "-35", skew: "25", zoom: "1.7" },
      { tx: "150", ty: "40", sx: "0.5", sy: "2.5", rotate: "120", skew: "-40", zoom: "0.6" },
    ];

    for (const setting of settings) {
      for (const [name, value] of Object.entries(setting)) {
        await page.getByTestId(`pg-${name}`).fill(value);
      }

      await show(page, "pg");

      expect(await dotError(page, "pg")).toBeLessThanOrEqual(TOLERANCE);

      const cursor = await dragEnd(page, "pg", 0, 21, 13);

      expect(dist(await center(page, "pg-marker-0"), cursor)).toBeLessThanOrEqual(TOLERANCE);
    }

    await expect(page.getByTestId("playground-matrix")).toContainText("local → screen matrix");
  });
});
