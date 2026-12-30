/**
 * E2E of viewport.html - case study of viewport.lib.ts: the frame a document declares versus the view
 * of the editor. Measures for every way a file declares its frame (V1..V8) that the drawn frame border
 * equals the frame as the browser draws it (the oracle: an invisible rect of the fixture covering exactly its frame), with the right source
 * in the label; that zoom keeps the point under the cursor; and the separation: every View control leaves
 * the source text untouched, every Document control changes exactly its attribute.
 *
 * Run all e2e tests:
 *   /bin/bash xx e2e
 *
 * Run only this file (headed locally, headless when CI=true or HEADLESS=true):
 *   ./node_modules/.bin/playwright test viewport.e2e.ts
 *
 * Run single test from this file by title:
 *   ./node_modules/.bin/playwright test viewport.e2e.ts -g "V3"
 *
 * Debug with inspector:
 *   ./node_modules/.bin/playwright test viewport.e2e.ts --debug
 */
import { test, expect } from "@playwright/test";
import type { Page } from "@playwright/test";

import { openPage } from "./e2e.helpers.ts";

const TOLERANCE = 0.5;

type Box = { x: number; y: number; width: number; height: number };

async function load(page: Page, id: string): Promise<void> {
  await page.getByTestId(`vp-load-${id}`).click();

  await expect(page.getByTestId("vp-canvas")).toHaveAttribute("data-fixture", id);

  // the mouse and the wheel can only reach what is inside of the viewport of the browser
  await page.getByTestId("vp-canvas").scrollIntoViewIfNeeded();

  await settle(page);
}

async function settle(page: Page): Promise<void> {
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}

async function frameBox(page: Page): Promise<Box> {
  return page.getByTestId("vp-frame").evaluate((element) => {
    const rect = element.getBoundingClientRect();

    return { x: rect.left, y: rect.top, width: rect.width, height: rect.height };
  });
}

/**
 * The oracle: every fixture has an invisible rect covering exactly its frame in its own coordinates.
 * Where that rect is on screen is calculated by the browser, not by the lib under test.
 */
async function rootBox(page: Page): Promise<Box> {
  return page.getByTestId("vp-artwork").evaluate((host) => {
    const rect = ((host.shadowRoot as ShadowRoot).querySelector("#marker") as Element).getBoundingClientRect();

    return { x: rect.left, y: rect.top, width: rect.width, height: rect.height };
  });
}

async function boxOf(page: Page, selector: string): Promise<Box> {
  return page.getByTestId("vp-artwork").evaluate((host, css) => {
    const rect = ((host.shadowRoot as ShadowRoot).querySelector(css) as Element).getBoundingClientRect();

    return { x: rect.left, y: rect.top, width: rect.width, height: rect.height };
  }, selector);
}

function expectSame(actual: Box, expected: Box): void {
  for (const key of ["x", "y", "width", "height"] as const) {
    expect(Math.abs(actual[key] - expected[key]), `${key}: ${actual[key]} vs ${expected[key]}`).toBeLessThanOrEqual(TOLERANCE);
  }
}

const declared: Record<string, { source: string; label: RegExp }> = {
  V1: { source: "viewBox", label: /^0 0 24 24 · from viewBox$/ },
  V2: { source: "size", label: /^120 × 80 · from width \/ height$/ },
  V3: { source: "size", label: /^300 × 100 · from width \/ height$/ },
  V4: { source: "viewBox", label: /^0 0 48 24 · from viewBox$/ },
  V5: { source: "size", label: /^96 × 48 · from width \/ height$/ },
  V7: { source: "viewBox", label: /^-50 -20 100 40 · from viewBox$/ },
  V8: { source: "viewBox", label: /^0 0 40 40 · from viewBox$/ },
};

test.describe("viewport.e2e.ts: frame", () => {
  for (const [id, expected] of Object.entries(declared)) {
    test(`${id}: border is the box of the root, label names the source`, async ({ page }) => {
      await openPage(page, "/viewport.html");

      await load(page, id);

      await expect(page.getByTestId("vp-frame")).toHaveAttribute("data-source", expected.source);

      await expect(page.getByTestId("vp-label")).toHaveText(expected.label);

      expectSame(await frameBox(page), await rootBox(page));

      // and it stays so after zooming and panning
      await page.getByTestId("vp-zoom-in").click();

      await page.getByTestId("vp-canvas").hover();

      await page.mouse.wheel(37, -21);

      await settle(page);

      expectSame(await frameBox(page), await rootBox(page));
    });
  }

  test("V3: the drawing is letterboxed inside the declared box, as a browser draws it", async ({ page }) => {
    await openPage(page, "/viewport.html");

    await load(page, "V3");

    const frame = await frameBox(page);

    const circle = await boxOf(page, "circle");

    // box is 3 : 1, the circle of the square viewBox is centred in it
    expect(Math.abs(frame.width / frame.height - 3)).toBeLessThanOrEqual(0.01);

    expect(Math.abs(circle.x + circle.width / 2 - (frame.x + frame.width / 2))).toBeLessThanOrEqual(TOLERANCE);

    expect(circle.height).toBeLessThanOrEqual(frame.height);
  });

  test("V6: nothing declared, dashed border around what is drawn", async ({ page }) => {
    await openPage(page, "/viewport.html");

    await load(page, "V6");

    await expect(page.getByTestId("vp-frame")).toHaveAttribute("data-source", "content");

    await expect(page.getByTestId("vp-label")).toHaveText(/estimated from content, the svg declares no frame$/);

    await expect(page.getByTestId("vp-frame")).not.toHaveCSS("stroke-dasharray", "none");

    const rect = await boxOf(page, "rect:not(#marker)");

    const circle = await boxOf(page, "circle");

    const union = {
      x: Math.min(rect.x, circle.x),
      y: Math.min(rect.y, circle.y),
      width: Math.max(rect.x + rect.width, circle.x + circle.width) - Math.min(rect.x, circle.x),
      height: Math.max(rect.y + rect.height, circle.y + circle.height) - Math.min(rect.y, circle.y),
    };

    expectSame(await frameBox(page), union);
  });

  test("fit shows the whole frame centred in the canvas", async ({ page }) => {
    await openPage(page, "/viewport.html");

    for (const id of ["V1", "V3", "V7"]) {
      await load(page, id);

      const frame = await frameBox(page);

      const canvas = (await page.getByTestId("vp-canvas").boundingBox()) as Box;

      expect(frame.x).toBeGreaterThanOrEqual(canvas.x);

      expect(frame.x + frame.width).toBeLessThanOrEqual(canvas.x + canvas.width);

      expect(frame.y + frame.height).toBeLessThanOrEqual(canvas.y + canvas.height);

      expect(Math.abs(frame.x + frame.width / 2 - (canvas.x + canvas.width / 2)), `${id} centred`).toBeLessThanOrEqual(1.5);
    }
  });
});

test.describe("viewport.e2e.ts: view", () => {
  test("zoom with ctrl + wheel keeps the point under the cursor", async ({ page }) => {
    await openPage(page, "/viewport.html");

    await load(page, "V1");

    const before = await boxOf(page, "circle");

    const at = { x: before.x + before.width / 2, y: before.y + before.height / 2 };

    await page.mouse.move(at.x, at.y);

    await page.keyboard.down("Control");

    await page.mouse.wheel(0, -120);

    await page.keyboard.up("Control");

    await settle(page);

    const after = await boxOf(page, "circle");

    expect(after.width).toBeGreaterThan(before.width * 1.5);

    expect(Math.abs(after.x + after.width / 2 - at.x)).toBeLessThanOrEqual(TOLERANCE);

    expect(Math.abs(after.y + after.height / 2 - at.y)).toBeLessThanOrEqual(TOLERANCE);

    // the page itself did not zoom or scroll
    expect(await page.evaluate(() => window.visualViewport?.scale)).toBe(1);
  });

  test("wheel pans by screen pixels", async ({ page }) => {
    await openPage(page, "/viewport.html");

    await load(page, "V1");

    const before = await boxOf(page, "circle");

    await page.getByTestId("vp-canvas").hover();

    const scroll = await page.evaluate(() => window.scrollY);

    await page.mouse.wheel(30, 45);

    await settle(page);

    const after = await boxOf(page, "circle");

    expect(Math.abs(before.x - after.x - 30)).toBeLessThanOrEqual(TOLERANCE);

    expect(Math.abs(before.y - after.y - 45)).toBeLessThanOrEqual(TOLERANCE);

    expect(await page.evaluate(() => window.scrollY)).toBe(scroll);
  });

  test("zoom is limited by config", async ({ page }) => {
    await openPage(page, "/viewport.html");

    await load(page, "V2");

    for (let i = 0; i < 40; i += 1) {
      await page.getByTestId("vp-zoom-in").click();
    }

    await expect(page.getByTestId("vp-canvas")).toHaveAttribute("data-zoom", "64");

    await expect(page.getByTestId("vp-zoom")).toHaveText("6400%");
  });

  test("V8: content outside of the frame is cut, the view option shows it", async ({ page }) => {
    await openPage(page, "/viewport.html");

    await load(page, "V8");

    const overflow = async (): Promise<string> =>
      page.getByTestId("vp-artwork").evaluate((host) => getComputedStyle((host.shadowRoot as ShadowRoot).querySelector("svg > svg > svg") as Element).overflow);

    expect(await overflow()).toBe("hidden");

    // measured against the canvas: checking the box may scroll the page
    const relative = async (): Promise<Box> => {
      // the overlay redraws in the next animation frame and replaces the outline: measure after it
      await settle(page);

      const frame = await frameBox(page);

      const canvas = (await page.getByTestId("vp-canvas").boundingBox()) as Box;

      return { x: frame.x - canvas.x, y: frame.y - canvas.y, width: frame.width, height: frame.height };
    };

    const before = await relative();

    await page.getByTestId("vp-outside").check();

    expect(await overflow()).toBe("visible");

    expectSame(await relative(), before);
  });
});

test.describe("viewport.e2e.ts: document versus view", () => {
  test("no View control changes the source text or is heard as a document change", async ({ page }) => {
    await openPage(page, "/viewport.html");

    await load(page, "V8");

    const source = await page.getByTestId("vp-source").textContent();

    const changes = await page.getByTestId("vp-changes").textContent();

    await page.getByTestId("vp-zoom-in").click();

    await page.getByTestId("vp-zoom-out").click();

    await page.getByTestId("vp-zoom-out").click();

    await page.getByTestId("vp-fit").click();

    await page.getByTestId("vp-outside").check();

    await page.getByTestId("vp-background").selectOption("dark");

    await page.getByTestId("vp-canvas").hover();

    await page.mouse.wheel(20, 20);

    await page.keyboard.down("Control");

    await page.mouse.wheel(0, 60);

    await page.keyboard.up("Control");

    await settle(page);

    await expect(page.getByTestId("vp-canvas")).toHaveAttribute("data-background", "dark");

    expect(await page.getByTestId("vp-source").textContent()).toBe(source);

    expect(await page.getByTestId("vp-changes").textContent()).toBe(changes);

    // nothing of the view leaked into the document as an attribute or a style
    expect(source).not.toMatch(/style=|overflow|data-/);
  });

  test("Document controls change exactly their attribute and the frame follows", async ({ page }) => {
    await openPage(page, "/viewport.html");

    await load(page, "V1");

    const changes = Number(await page.getByTestId("vp-changes").textContent());

    await page.getByTestId("vp-viewbox").fill("0 0 48 24");

    await page.getByTestId("vp-viewbox").blur();

    await expect(page.getByTestId("vp-label")).toHaveText("0 0 48 24 · from viewBox");

    await expect(page.getByTestId("vp-source")).toContainText('viewBox="0 0 48 24"');

    await expect(page.getByTestId("vp-changes")).toHaveText(String(changes + 1));

    await settle(page);

    // the frame is twice as wide as it is high now
    const widened = await frameBox(page);

    expect(Math.abs(widened.width / widened.height - 2)).toBeLessThanOrEqual(0.01);

    await page.getByTestId("vp-width").fill("200");

    await page.getByTestId("vp-width").blur();

    await page.getByTestId("vp-height").fill("50");

    await page.getByTestId("vp-height").blur();

    await expect(page.getByTestId("vp-label")).toHaveText("200 × 50 · from width / height");

    await expect(page.getByTestId("vp-source")).toContainText('width="200"');

    // removing a value removes the attribute
    await page.getByTestId("vp-width").fill("");

    await page.getByTestId("vp-width").blur();

    expect(await page.getByTestId("vp-source").textContent()).not.toMatch(/<svg[^>]* width=/);

    await expect(page.getByTestId("vp-label")).toHaveText(/from viewBox$/);
  });

  test("fit frame to content writes a viewBox around what is drawn", async ({ page }) => {
    await openPage(page, "/viewport.html");

    await load(page, "V6");

    await page.getByTestId("vp-fit-frame").click();

    await expect(page.getByTestId("vp-source")).toContainText('viewBox="30 20 105 65"');

    await expect(page.getByTestId("vp-frame")).toHaveAttribute("data-source", "viewBox");

    await settle(page);

    const rect = await boxOf(page, "rect");

    const circle = await boxOf(page, "circle");

    const frame = await frameBox(page);

    expect(Math.abs(frame.x - rect.x)).toBeLessThanOrEqual(TOLERANCE);

    expect(Math.abs(frame.y - rect.y)).toBeLessThanOrEqual(TOLERANCE);

    expect(Math.abs(frame.x + frame.width - (circle.x + circle.width))).toBeLessThanOrEqual(TOLERANCE);

    expect(Math.abs(frame.y + frame.height - (circle.y + circle.height))).toBeLessThanOrEqual(TOLERANCE);
  });
});
