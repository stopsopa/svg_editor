/**
 * E2E of transform.html - case study of transform.lib.ts: objects moved, scaled, rotated and flipped with
 * the real mouse, measured by where the browser paints them afterwards.
 *   - X1 an object inside of a rotated and scaled group follows the mouse exactly
 *   - X2 an object with a transform of its own does not jump, the change is written in front
 *   - X3 nudges are added up, a move back removes the attribute
 *   - scale by a corner and by a side; X4 two objects scale as one box
 *   - X5 a handle dragged through the other side mirrors, nothing breaks
 *   - rotate by the round handle; Esc gives everything back; flip
 *   - X6 apply into coordinates keeps the picture and the stroke; what cannot be applied is refused
 *
 * Run all e2e tests:
 *   /bin/bash xx e2e
 *
 * Run only this file (headed locally, headless when CI=true or HEADLESS=true):
 *   ./node_modules/.bin/playwright test transform.e2e.ts
 *
 * Run single test from this file by title:
 *   ./node_modules/.bin/playwright test transform.e2e.ts -g "X4"
 *
 * Debug with inspector:
 *   ./node_modules/.bin/playwright test transform.e2e.ts --debug
 */
import { test, expect } from "@playwright/test";
import type { Page } from "@playwright/test";

import { openPage } from "./e2e.helpers.ts";

type XY = { x: number; y: number };

type Rect = { left: number; top: number; width: number; height: number; cx: number; cy: number };

/**
 * Where the browser paints an element: its upright box in the window.
 */
async function rectOf(page: Page, selector: string): Promise<Rect> {
  // the canvas is lower than the first screen of the page: every point has to be inside of the window
  await page.getByTestId("tf-canvas").scrollIntoViewIfNeeded();

  return page.getByTestId("tf-artwork").evaluate((host, css) => {
    const rect = ((host.shadowRoot as ShadowRoot).querySelector(css) as Element).getBoundingClientRect();

    return { left: rect.left, top: rect.top, width: rect.width, height: rect.height, cx: rect.left + rect.width / 2, cy: rect.top + rect.height / 2 };
  }, selector);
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

async function dragFrom(page: Page, from: XY, by: XY, keys: string[] = []): Promise<void> {
  await page.mouse.move(from.x, from.y);

  await page.mouse.down();

  await page.mouse.move(from.x + by.x / 2, from.y + by.y / 2, { steps: 3 });

  for (const key of keys) {
    await page.keyboard.down(key);
  }

  await page.mouse.move(from.x + by.x, from.y + by.y, { steps: 3 });

  await page.mouse.up();

  for (const key of keys) {
    await page.keyboard.up(key);
  }
}

async function select(page: Page, id: string, shift = false): Promise<void> {
  const rect = await rectOf(page, `#${id}`);

  if (shift) {
    await page.keyboard.down("Shift");
  }

  await page.mouse.click(rect.cx, rect.cy);

  if (shift) {
    await page.keyboard.up("Shift");
  }
}

async function text(page: Page): Promise<string> {
  const value = await page.getByTestId("tf-text").textContent();

  return value || "";
}

const closeTo = (actual: number, expected: number, tolerance = 0.5): void => {
  expect(Math.abs(actual - expected), `${actual} is not ${expected}`).toBeLessThanOrEqual(tolerance);
};

test.describe("transform.e2e.ts", () => {
  test("X1: an object inside of a rotated and scaled group follows the mouse; only its transform changes", async ({ page }) => {
    await openPage(page, "/transform.html");

    const initial = await text(page);

    const before = await rectOf(page, "#inner");

    // go inside of the group first: at the root a click on the square means the whole group
    await page.mouse.dblclick(before.cx, before.cy);

    await expect(page.getByTestId("tf-selected")).toHaveText("inner");

    await page.waitForTimeout(400);

    await dragFrom(page, { x: before.cx, y: before.cy }, { x: 41, y: 27 });

    const after = await rectOf(page, "#inner");

    closeTo(after.cx, before.cx + 41);

    closeTo(after.cy, before.cy + 27);

    closeTo(after.width, before.width);

    await expect(page.getByTestId("tf-selected")).toHaveText("inner");

    await expect(page.getByTestId("tf-commits")).toHaveText("1");

    // nothing but one attribute of that one element was written
    const changed = await text(page);

    expect(changed.replace(/ transform="translate\([^"]+\)"\/>/, "/>")).toBe(initial);

    expect(changed).toMatch(/<rect id="inner" x="0" y="0" width="20" height="20" fill="#fdd663" transform="translate\([-\d.]+,[-\d.]+\)"\/>/);
  });

  test("X2: an object with a transform of its own does not jump, the change is written in front", async ({ page }) => {
    await openPage(page, "/transform.html");

    const before = await rectOf(page, "#turned");

    await dragFrom(page, { x: before.cx, y: before.cy }, { x: 60, y: -30 });

    const after = await rectOf(page, "#turned");

    closeTo(after.cx, before.cx + 60);

    closeTo(after.cy, before.cy - 30);

    closeTo(after.width, before.width);

    closeTo(after.height, before.height);

    await expect(page.getByTestId("tf-transform")).toHaveText("translate(20,-10) rotate(20 35 70)");
  });

  test("dragging an object which is not selected selects and moves it", async ({ page }) => {
    await openPage(page, "/transform.html");

    await select(page, "plain");

    const before = await rectOf(page, "#second");

    await dragFrom(page, { x: before.cx, y: before.cy }, { x: 30, y: 30 });

    await expect(page.getByTestId("tf-selected")).toHaveText("second");

    await expect(page.getByTestId("tf-transform")).toHaveText("translate(10,10)");

    // the one which was selected before did not move
    expect(await text(page)).toContain('<rect id="plain" x="10" y="10" width="30" height="20" fill="#8ab4f8"/>');
  });

  test("a click does not move; shift keeps a drag to one axis; Esc in the middle gives everything back", async ({ page }) => {
    await openPage(page, "/transform.html");

    const initial = await text(page);

    await select(page, "plain");

    await expect(page.getByTestId("tf-selected")).toHaveText("plain");

    expect(await text(page)).toBe(initial);

    const before = await rectOf(page, "#plain");

    await dragFrom(page, { x: before.cx, y: before.cy }, { x: 45, y: 12 }, ["Shift"]);

    const after = await rectOf(page, "#plain");

    closeTo(after.cx, before.cx + 45);

    closeTo(after.cy, before.cy);

    await expect(page.getByTestId("tf-transform")).toHaveText("translate(15,0)");

    await expect(page.getByTestId("tf-commits")).toHaveText("1");

    // Esc
    const moved = await text(page);

    await page.getByTestId("tf-canvas").focus();

    await page.mouse.move(after.cx, after.cy);

    await page.mouse.down();

    await page.mouse.move(after.cx + 50, after.cy + 50, { steps: 4 });

    await page.keyboard.press("Escape");

    await page.mouse.move(after.cx + 80, after.cy + 80, { steps: 2 });

    await page.mouse.up();

    expect(await text(page)).toBe(moved);

    closeTo((await rectOf(page, "#plain")).cx, after.cx);

    await expect(page.getByTestId("tf-commits")).toHaveText("1");
  });

  test("X3: nudges are added up; a move back removes the attribute", async ({ page }) => {
    await openPage(page, "/transform.html");

    const initial = await text(page);

    await select(page, "plain");

    const before = await rectOf(page, "#plain");

    for (let index = 0; index < 3; index += 1) {
      await page.keyboard.press("ArrowRight");
    }

    await expect(page.getByTestId("tf-transform")).toHaveText("translate(3,0)");

    // 3 units of the drawing are 9 pixels here
    closeTo((await rectOf(page, "#plain")).left, before.left + 9);

    await page.keyboard.press("Shift+ArrowDown");

    await expect(page.getByTestId("tf-transform")).toHaveText("translate(3,10)");

    await page.keyboard.press("Shift+ArrowUp");

    for (let index = 0; index < 3; index += 1) {
      await page.keyboard.press("ArrowLeft");
    }

    await expect(page.getByTestId("tf-transform")).toHaveText("(none)");

    expect(await text(page)).toBe(initial);

    // every press is a step
    await expect(page.getByTestId("tf-commits")).toHaveText("8");

    // the object with a transform: the nudge is merged into nothing it has, it goes in front
    await select(page, "turned");

    await page.keyboard.press("ArrowRight");

    await page.keyboard.press("ArrowRight");

    await expect(page.getByTestId("tf-transform")).toHaveText("translate(2,0) rotate(20 35 70)");
  });

  test("scale: a corner handle keeps the opposite corner, a side handle changes one direction", async ({ page }) => {
    await openPage(page, "/transform.html");

    await select(page, "plain");

    const before = await rectOf(page, "#plain");

    // the box is 90 x 60 pixels: dragging the corner by its own size doubles it
    await dragFrom(page, await markCenter(page, "tf-handle-se"), { x: 90, y: 60 });

    const doubled = await rectOf(page, "#plain");

    closeTo(doubled.left, before.left);

    closeTo(doubled.top, before.top);

    closeTo(doubled.width, 180);

    closeTo(doubled.height, 120);

    await expect(page.getByTestId("tf-transform")).toHaveText("translate(-10,-10) scale(2)");

    // the west side by 45 pixels to the left: wider, same height, the east side stays
    await dragFrom(page, await markCenter(page, "tf-handle-w"), { x: -45, y: 30 });

    const wider = await rectOf(page, "#plain");

    closeTo(wider.left, before.left - 45);

    closeTo(wider.left + wider.width, before.left + 180);

    closeTo(wider.height, 120);

    await expect(page.getByTestId("tf-commits")).toHaveText("2");
  });

  test("X4: two selected objects scale as one box, the distance between them scales too", async ({ page }) => {
    await openPage(page, "/transform.html");

    await select(page, "plain");

    await select(page, "second", true);

    await expect(page.getByTestId("tf-selected")).toHaveText("plain, second");

    const plain = await rectOf(page, "#plain");

    const second = await rectOf(page, "#second");

    const gap = second.left - (plain.left + plain.width);

    // the common box is 60 units = 180 pixels wide, 60 pixels high
    await dragFrom(page, await markCenter(page, "tf-handle-se"), { x: 180, y: 60 });

    const plainAfter = await rectOf(page, "#plain");

    const secondAfter = await rectOf(page, "#second");

    closeTo(plainAfter.left, plain.left);

    closeTo(plainAfter.width, plain.width * 2);

    closeTo(secondAfter.width, second.width * 2);

    closeTo(secondAfter.left - (plainAfter.left + plainAfter.width), gap * 2);

    // one gesture on two objects is one step
    await expect(page.getByTestId("tf-commits")).toHaveText("1");
  });

  test("X5: a handle dragged through the other side mirrors the object, nothing breaks", async ({ page }) => {
    await openPage(page, "/transform.html");

    await select(page, "plain");

    const before = await rectOf(page, "#plain");

    // east handle to 45 pixels left of the west side
    await dragFrom(page, await markCenter(page, "tf-handle-e"), { x: -135, y: 0 });

    const mirrored = await rectOf(page, "#plain");

    closeTo(mirrored.left, before.left - 45);

    closeTo(mirrored.width, 45);

    await expect(page.getByTestId("tf-transform")).toHaveText("translate(15,0) scale(-0.5,1)");

    // exactly onto the fixed side: still something to grab, still numbers
    await select(page, "second");

    const second = await rectOf(page, "#second");

    await dragFrom(page, await markCenter(page, "tf-handle-e"), { x: -second.width, y: 0 });

    const squashed = await rectOf(page, "#second");

    expect(squashed.width).toBeGreaterThan(0);

    expect(await text(page)).not.toMatch(/NaN|Infinity/);

    await expect(page.getByTestId("tf-handle-e")).toHaveCount(1);
  });

  test("rotate by the round handle, with shift in steps of 15 degrees", async ({ page }) => {
    await openPage(page, "/transform.html");

    await select(page, "plain");

    const before = await rectOf(page, "#plain");

    const handle = await markCenter(page, "tf-rotate");

    const radius = before.cy - handle.y;

    // a quarter turn clockwise: from above the centre to the right of it
    await dragFrom(page, handle, { x: radius, y: radius });

    const turned = await rectOf(page, "#plain");

    closeTo(turned.cx, before.cx);

    closeTo(turned.cy, before.cy);

    closeTo(turned.width, before.height);

    closeTo(turned.height, before.width);

    await expect(page.getByTestId("tf-transform")).toHaveText("rotate(90 25 20)");

    // with shift: a drag of some 20 degrees becomes 15
    await select(page, "second");

    const second = await rectOf(page, "#second");

    const turn = await markCenter(page, "tf-rotate");

    const reach = second.cy - turn.y;

    await dragFrom(page, turn, { x: reach * Math.tan((20 * Math.PI) / 180), y: 0 }, ["Shift"]);

    await expect(page.getByTestId("tf-transform")).toHaveText("rotate(15 60 20)");
  });

  test("flip mirrors the object where it stands", async ({ page }) => {
    await openPage(page, "/transform.html");

    await select(page, "turned");

    const before = await rectOf(page, "#turned");

    await page.getByTestId("tf-flip-h").click();

    const after = await rectOf(page, "#turned");

    // a mirror around its own middle: the same box on screen
    closeTo(after.left, before.left);

    closeTo(after.top, before.top);

    closeTo(after.width, before.width);

    await expect(page.getByTestId("tf-transform")).toHaveText("translate(70,0) scale(-1,1) rotate(20 35 70)");

    await page.getByTestId("tf-flip-h").click();

    // twice is the picture it was (the text keeps both mirrors)
    closeTo((await rectOf(page, "#turned")).left, before.left);

    await page.getByTestId("tf-flip-v").click();

    closeTo((await rectOf(page, "#turned")).top, before.top);

    await expect(page.getByTestId("tf-commits")).toHaveText("3");
  });

  test("X6: apply into coordinates keeps the picture and the stroke; what cannot be applied is refused", async ({ page }) => {
    await openPage(page, "/transform.html");

    // the path has no fill: it is clicked on its line
    await page.getByTestId("tf-canvas").scrollIntoViewIfNeeded();

    const onLine = await page.getByTestId("tf-artwork").evaluate((host) => {
      const path = (host.shadowRoot as ShadowRoot).querySelector("#shape") as SVGPathElement;

      const point = path.getPointAtLength(10);

      const matrix = path.getScreenCTM() as DOMMatrix;

      return { x: point.x * matrix.a + point.y * matrix.c + matrix.e, y: point.x * matrix.b + point.y * matrix.d + matrix.f };
    });

    await page.mouse.click(onLine.x, onLine.y);

    await expect(page.getByTestId("tf-selected")).toHaveText("shape");

    const before = await rectOf(page, "#shape");

    await page.getByTestId("tf-apply").click();

    await expect(page.getByTestId("tf-message")).toHaveText("-");

    expect(await text(page)).toContain('<path id="shape" d="M130 105 L175 105 L175 135 L160 150 Z" fill="none" stroke="#202124" stroke-width="3"/>');

    const after = await rectOf(page, "#shape");

    closeTo(after.left, before.left);

    closeTo(after.top, before.top);

    closeTo(after.width, before.width);

    closeTo(after.height, before.height);

    await expect(page.getByTestId("tf-commits")).toHaveText("1");

    const applied = await text(page);

    // nothing left to apply
    await page.getByTestId("tf-apply").click();

    await expect(page.getByTestId("tf-message")).toHaveText("it has no transform");

    // a shape which is not a path
    await select(page, "turned");

    await page.getByTestId("tf-apply").click();

    await expect(page.getByTestId("tf-message")).toHaveText("<rect> keeps its transform: convert it to a path first");

    expect(await text(page)).toBe(applied);

    await expect(page.getByTestId("tf-commits")).toHaveText("1");
  });
});
