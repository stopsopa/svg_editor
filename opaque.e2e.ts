/**
 * E2E of opaque.html - case study of opaque.lib.ts: elements the editor has no tool for.
 *   - Q1 image, use, complex text, switch and animation arrive character for character; an unknown element
 *     is removed by the sanitiser and reported
 *   - an opaque element gets a dashed box and the note, a known one does not
 *   - Q2 / Q3 moving and scaling change only the transform attribute of that one element
 *   - Q4 an existing transform is combined with the move (measured on screen)
 *   - Q5 an empty group is not caught by a marquee passing the origin
 *   - Q6 the animated element stands still
 *   - remove and undo give the identical text
 *   - chip "opaque" lists exactly the opaque elements, "select all shown" selects them, moving keeps their arrangement
 *
 * Run all e2e tests:
 *   /bin/bash xx e2e
 *
 * Run only this file (headed locally, headless when CI=true or HEADLESS=true):
 *   ./node_modules/.bin/playwright test opaque.e2e.ts
 *
 * Run single test from this file by title:
 *   ./node_modules/.bin/playwright test opaque.e2e.ts -g "Q4"
 *
 * Debug with inspector:
 *   ./node_modules/.bin/playwright test opaque.e2e.ts --debug
 */
import { test, expect } from "@playwright/test";
import type { Page } from "@playwright/test";

import { openPage } from "./e2e.helpers.ts";

type Rect = { left: number; top: number; width: number; height: number; cx: number; cy: number };

async function rectOf(page: Page, selector: string): Promise<Rect> {
  // the canvas is lower than the first screen of the page: every point has to be inside of the window
  await page.getByTestId("op-canvas").scrollIntoViewIfNeeded();

  return page.getByTestId("op-artwork").evaluate((host, css) => {
    const rect = ((host.shadowRoot as ShadowRoot).querySelector(css) as Element).getBoundingClientRect();

    return { left: rect.left, top: rect.top, width: rect.width, height: rect.height, cx: rect.left + rect.width / 2, cy: rect.top + rect.height / 2 };
  }, selector);
}

async function text(page: Page): Promise<string> {
  const value = await page.getByTestId("op-text").textContent();

  return value || "";
}

async function select(page: Page, id: string): Promise<void> {
  const rect = await rectOf(page, `#${id}`);

  await page.mouse.click(rect.cx, rect.cy);

  await expect(page.getByTestId("op-selected")).toHaveText(id);
}

async function dragBy(page: Page, from: { x: number; y: number }, dx: number, dy: number): Promise<void> {
  await page.mouse.move(from.x, from.y);

  await page.mouse.down();

  await page.mouse.move(from.x + dx / 2, from.y + dy / 2, { steps: 3 });

  await page.mouse.move(from.x + dx, from.y + dy, { steps: 3 });

  await page.mouse.up();
}

const closeTo = (actual: number, expected: number, tolerance = 0.5): void => {
  expect(Math.abs(actual - expected), `${actual} is not ${expected}`).toBeLessThanOrEqual(tolerance);
};

test.describe("opaque.e2e.ts", () => {
  test("Q1: what the editor has no tool for arrives as it is; what is unsafe is removed and reported", async ({ page }) => {
    await openPage(page, "/opaque.html");

    const arrived = await text(page);

    for (const piece of [
      '<image id="photo" x="60" y="10" width="30" height="20" preserveAspectRatio="none" href="data:image/png;base64,',
      '<use id="stamp" href="#star" x="110" y="10" width="20" height="20" transform="rotate(10 120 20)"/>',
      '<text id="label" x="10" y="62" font-size="12" font-family="sans-serif">Hel<tspan dy="-4" fill="#d93025">lo</tspan></text>',
      '<switch id="choice"><rect x="60" y="50" width="24" height="14" fill="#81c995"/></switch>',
      '<animate attributeName="x" values="110;160;110" dur="1s" repeatCount="indefinite"/>',
      '<symbol id="star" viewBox="0 0 10 10">',
    ]) {
      expect(arrived, piece).toContain(piece);
    }

    // an element which is not svg at all
    expect(arrived).not.toContain("blob");

    await expect(page.getByTestId("op-removed")).toContainText("removed <blob>");
  });

  test("an opaque element gets a dashed box and the note; a known one a plain box", async ({ page }) => {
    await openPage(page, "/opaque.html");

    await select(page, "photo");

    await expect(page.getByTestId("op-class")).toHaveText("opaque");

    await expect(page.getByTestId("op-sel-outline-0")).toHaveAttribute("data-sealed", "true");

    await expect(page.getByTestId("op-about")).toContainText("No editing tools for <image>");

    await select(page, "plain");

    await expect(page.getByTestId("op-class")).toHaveText("known");

    await expect(page.getByTestId("op-sel-outline-0")).toHaveAttribute("data-sealed", "false");

    await expect(page.getByTestId("op-about")).toHaveText("-");

    // the other kinds are selected by a click like anything else
    for (const id of ["stamp", "label", "choice"]) {
      await select(page, id);

      await expect(page.getByTestId("op-class")).toHaveText("opaque");
    }

    // in Layers they carry the badge, the known ones do not
    await expect(page.getByTestId("op-opaque-photo")).toHaveCount(1);

    await expect(page.getByTestId("op-opaque-choice")).toHaveCount(1);

    await expect(page.getByTestId("op-opaque-plain")).toHaveCount(0);
  });

  test("Q2 and Q3: moving and scaling change only the transform attribute of that element", async ({ page }) => {
    await openPage(page, "/opaque.html");

    const initial = await text(page);

    for (const id of ["photo", "label", "choice"]) {
      const before = await rectOf(page, `#${id}`);

      await dragBy(page, { x: before.cx, y: before.cy }, 30, 15);

      const after = await rectOf(page, `#${id}`);

      closeTo(after.cx, before.cx + 30);

      closeTo(after.cy, before.cy + 15);
    }

    const moved = await text(page);

    // take the three new attributes away: the file is the one which arrived
    expect(moved.replace(/ transform="translate\(10,5\)"/g, "")).toBe(initial);

    expect(moved.split(' transform="translate(10,5)"').length - 1).toBe(3);

    expect(moved).toContain('<switch id="choice" transform="translate(10,5)"><rect x="60" y="50" width="24" height="14" fill="#81c995"/></switch>');

    // scaling by a handle: still nothing but the transform
    await select(page, "photo");

    const handle = await page.getByTestId("op-box-handle-se").boundingBox();

    if (handle === null) {
      throw new Error("no handle");
    }

    await dragBy(page, { x: handle.x + handle.width / 2, y: handle.y + handle.height / 2 }, 45, 30);

    const scaled = await text(page);

    expect(scaled).toMatch(/<image id="photo" x="60" y="10" width="30" height="20" preserveAspectRatio="none" href="[^"]+" transform="translate\([-\d.]+,[-\d.]+\) scale\(1\.5\) translate\(10,5\)"\/>/);

    closeTo((await rectOf(page, "#photo")).width, 135, 1);
  });

  test("Q4: the transform an element already had is combined with the move", async ({ page }) => {
    await openPage(page, "/opaque.html");

    const before = await rectOf(page, "#stamp");

    await dragBy(page, { x: before.cx, y: before.cy }, -24, 33);

    const after = await rectOf(page, "#stamp");

    closeTo(after.cx, before.cx - 24);

    closeTo(after.cy, before.cy + 33);

    // still rotated: its upright box has the size it had
    closeTo(after.width, before.width);

    closeTo(after.height, before.height);

    expect(await text(page)).toContain('<use id="stamp" href="#star" x="110" y="10" width="20" height="20" transform="translate(-8,11) rotate(10 120 20)"/>');
  });

  test("Q5: an empty group is not caught by a marquee which passes its place", async ({ page }) => {
    await openPage(page, "/opaque.html");

    const canvas = await rectOf(page, "svg");

    // from outside of the drawing over its origin, where the box of the empty group would be
    await dragBy(page, { x: canvas.left + 2, y: canvas.top + 2 }, 20, 20);

    await expect(page.getByTestId("op-selected")).toHaveText("nothing");

    // it still exists and can be picked in Layers
    await page.getByTestId("op-row-hollow").click();

    await expect(page.getByTestId("op-selected")).toHaveText("hollow");
  });

  test("Q6: the animated element stands still on the canvas, the animation stays in the file", async ({ page }) => {
    await openPage(page, "/opaque.html");

    const first = await rectOf(page, "#pulse");

    await page.waitForTimeout(350);

    const second = await rectOf(page, "#pulse");

    expect(second.left).toBe(first.left);

    await select(page, "pulse");

    // known: it is a rect, the animation inside of it is only carried along
    await expect(page.getByTestId("op-class")).toHaveText("known");

    await page.waitForTimeout(350);

    closeTo((await rectOf(page, "#pulse")).left, first.left, 0.01);

    expect(await text(page)).toContain('<animate attributeName="x" values="110;160;110" dur="1s" repeatCount="indefinite"/>');
  });

  test("remove takes the whole element out; undo brings back the identical text", async ({ page }) => {
    await openPage(page, "/opaque.html");

    const initial = await text(page);

    await select(page, "choice");

    await page.getByTestId("op-remove").click();

    expect(await text(page)).not.toContain("switch");

    await expect(page.getByTestId("op-commits")).toHaveText("1");

    await page.getByTestId("op-undo").click();

    expect(await text(page)).toBe(initial);
  });

  test("chip opaque lists exactly the opaque elements; select all shown; moved together they keep their arrangement", async ({ page }) => {
    await openPage(page, "/opaque.html");

    const initial = await text(page);

    await page.getByTestId("op-chip-opaque").click();

    const listed = await page
      .getByTestId("op-rows")
      .locator(".tree-row")
      .evaluateAll((rows) => rows.map((row) => (row.querySelector(".tree-label") as Element).textContent));

    expect(listed).toEqual(["photo", "stamp", "choice"]);

    await expect(page.getByTestId("op-select-shown")).toHaveText("select all shown (3)");

    const before = [await rectOf(page, "#photo"), await rectOf(page, "#stamp"), await rectOf(page, "#choice")];

    await page.getByTestId("op-select-shown").click();

    await expect(page.getByTestId("op-selected")).toHaveText("photo, stamp, choice");

    await page.getByTestId("op-nudge").click();

    const after = [await rectOf(page, "#photo"), await rectOf(page, "#stamp"), await rectOf(page, "#choice")];

    // each went 10 units = 30 pixels to the right: distances between them are what they were
    for (const [index, rect] of after.entries()) {
      closeTo(rect.left, before[index].left + 30);

      closeTo(rect.top, before[index].top);
    }

    // one step, and only transforms of those three were written
    await expect(page.getByTestId("op-commits")).toHaveText("1");

    const moved = await text(page);

    expect(moved.replace(/ transform="translate\(10,0\)"/g, "").replace('transform="translate(10,0) rotate(10 120 20)"', 'transform="rotate(10 120 20)"')).toBe(initial);

    // the other chips
    await page.getByTestId("op-chip-text").click();

    await expect(page.getByTestId("op-row-label")).toBeVisible();

    await expect(page.getByTestId("op-select-shown")).toHaveText("select all shown (1)");

    await page.getByTestId("op-chip-all").click();

    await expect(page.getByTestId("op-select-shown")).toHaveCount(0);

    await expect(page.getByTestId("op-row-plain")).toBeVisible();
  });
});
