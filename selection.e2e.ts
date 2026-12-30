/**
 * E2E of selection.html - case study of selection.lib.ts.
 *   - click, shift + click, click on empty space; selecting never changes the file
 *   - L1 a click means the object of the current level, double click goes inside, a click outside goes out
 *   - L2 the outline of a rotated object is rotated with it (measured: angle, size and centre)
 *   - L3 the marquee selects whole objects of the level
 *   - L4 reordering swaps objects and leaves the rest of the file where it was
 *   - group and ungroup; L5 ungrouping keeps position and paint of the children (measured)
 *   - L6 a group with opacity is not dissolved; L7 an object which is gone is no longer selected
 *
 * Run all e2e tests:
 *   /bin/bash xx e2e
 *
 * Run only this file (headed locally, headless when CI=true or HEADLESS=true):
 *   ./node_modules/.bin/playwright test selection.e2e.ts
 *
 * Run single test from this file by title:
 *   ./node_modules/.bin/playwright test selection.e2e.ts -g "L5"
 *
 * Debug with inspector:
 *   ./node_modules/.bin/playwright test selection.e2e.ts --debug
 */
import { test, expect } from "@playwright/test";
import type { Page } from "@playwright/test";

import { openPage } from "./e2e.helpers.ts";

type XY = { x: number; y: number };

/**
 * A point given in the units of an element (its own coordinates), in the window.
 */
async function screenOf(page: Page, selector: string, local: XY): Promise<XY> {
  // a button of the gallery may have scrolled the drawing out of the window
  await page.getByTestId("sl-canvas").scrollIntoViewIfNeeded();

  return page.getByTestId("sl-artwork").evaluate(
    (host, [css, point]) => {
      const element = (host.shadowRoot as ShadowRoot).querySelector(css as string) as SVGGraphicsElement;

      const matrix = element.getScreenCTM() as DOMMatrix;

      const at = point as { x: number; y: number };

      return { x: at.x * matrix.a + at.y * matrix.c + matrix.e, y: at.x * matrix.b + at.y * matrix.d + matrix.f };
    },
    [selector, local] as [string, XY],
  );
}

// points of the drawing known to be painted by one object only
const onBack = { x: 20, y: 20 };

const onFront = { x: 90, y: 80 };

const onDot = { x: -12, y: -8 };

const onTick = { x: -5, y: 3 };

const onFar = { x: 40, y: 105 };

async function click(page: Page, selector: string, local: XY, modifiers: ("Shift")[] = []): Promise<void> {
  const point = await screenOf(page, selector, local);

  for (const key of modifiers) {
    await page.keyboard.down(key);
  }

  await page.mouse.click(point.x, point.y);

  for (const key of modifiers) {
    await page.keyboard.up(key);
  }
}

async function doubleClick(page: Page, selector: string, local: XY): Promise<void> {
  const point = await screenOf(page, selector, local);

  await page.mouse.dblclick(point.x, point.y);
}

async function drag(page: Page, from: XY, to: XY, shift = false): Promise<void> {
  const a = await screenOf(page, "svg", from);

  const b = await screenOf(page, "svg", to);

  await page.mouse.move(a.x, a.y);

  await page.mouse.down();

  await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 3 });

  await page.mouse.move(b.x, b.y, { steps: 3 });

  if (shift) {
    await page.keyboard.down("Shift");
  }

  await page.mouse.up();

  if (shift) {
    await page.keyboard.up("Shift");
  }
}

async function text(page: Page): Promise<string> {
  const value = await page.getByTestId("sl-text").textContent();

  return value || "";
}

/**
 * What the browser paints of an element: its box in the window and its colours.
 */
async function painted(page: Page, selector: string): Promise<{ left: number; top: number; width: number; height: number; fill: string; stroke: string }> {
  return page.getByTestId("sl-artwork").evaluate((host, css) => {
    const element = (host.shadowRoot as ShadowRoot).querySelector(css) as Element;

    const rect = element.getBoundingClientRect();

    const style = getComputedStyle(element);

    return { left: rect.left, top: rect.top, width: rect.width, height: rect.height, fill: style.fill, stroke: style.stroke };
  }, selector);
}

test.describe("selection.e2e.ts", () => {
  test("click selects, shift + click adds and removes, empty space clears; the file never changes", async ({ page }) => {
    await openPage(page, "/selection.html");

    const before = await text(page);

    await expect(page.getByTestId("sl-selected")).toHaveText("nothing");

    await click(page, "#back", onBack);

    await expect(page.getByTestId("sl-selected")).toHaveText("back");

    await expect(page.getByTestId("sl-outline-0")).toHaveAttribute("data-id", "back");

    await click(page, "#front", onFront);

    await expect(page.getByTestId("sl-selected")).toHaveText("front");

    await click(page, "#far", onFar, ["Shift"]);

    await expect(page.getByTestId("sl-selected")).toHaveText("front, far");

    await expect(page.getByTestId("sl-outline-1")).toHaveAttribute("data-id", "far");

    await click(page, "#front", onFront, ["Shift"]);

    await expect(page.getByTestId("sl-selected")).toHaveText("far");

    // where the two squares overlap the one drawn on top is taken
    await click(page, "#front", { x: 50, y: 40 });

    await expect(page.getByTestId("sl-selected")).toHaveText("front");

    await click(page, "svg", { x: 190, y: 110 });

    await expect(page.getByTestId("sl-selected")).toHaveText("nothing");

    await expect(page.getByTestId("sl-outline-0")).toHaveCount(0);

    expect(await text(page)).toBe(before);

    await expect(page.getByTestId("sl-commits")).toHaveText("0");
  });

  test("L1: a click means the object of the level, double click goes inside, a click outside goes out", async ({ page }) => {
    await openPage(page, "/selection.html");

    // the tick is two groups deep: the click takes the badge
    await click(page, "#tick", onTick);

    await expect(page.getByTestId("sl-selected")).toHaveText("badge");

    await expect(page.getByTestId("sl-scope")).toHaveText("root");

    await doubleClick(page, "#tick", onTick);

    await expect(page.getByTestId("sl-scope")).toHaveText("badge");

    await expect(page.getByTestId("sl-selected")).toHaveText("mark");

    await expect(page.getByTestId("sl-order")).toHaveText("dot mark");

    // the entered group is marked on the canvas
    await expect(page.getByTestId("sl-level")).toHaveCount(1);

    // inside of the badge the circle is an object of its own
    await click(page, "#dot", onDot);

    await expect(page.getByTestId("sl-selected")).toHaveText("dot");

    // deeper
    await page.waitForTimeout(400);

    await doubleClick(page, "#tick", onTick);

    await expect(page.getByTestId("sl-scope")).toHaveText("mark");

    await expect(page.getByTestId("sl-selected")).toHaveText("tick");

    // a double click on something which is not a group opens it (in the editor: node tool)
    await page.waitForTimeout(400);

    await doubleClick(page, "#tick", onTick);

    await expect(page.getByTestId("sl-canvas")).toHaveAttribute("data-opened", "tick");

    // a click on a sibling one level up leaves one level
    await click(page, "#dot", onDot);

    await expect(page.getByTestId("sl-scope")).toHaveText("badge");

    await expect(page.getByTestId("sl-selected")).toHaveText("dot");

    // the button goes up and selects the group just left
    await page.getByTestId("sl-leave").click();

    await expect(page.getByTestId("sl-scope")).toHaveText("root");

    await expect(page.getByTestId("sl-selected")).toHaveText("badge");

    // a click on something at the root leaves all levels
    await doubleClick(page, "#dot", onDot);

    await expect(page.getByTestId("sl-scope")).toHaveText("badge");

    await click(page, "#back", onBack);

    await expect(page.getByTestId("sl-scope")).toHaveText("root");

    await expect(page.getByTestId("sl-selected")).toHaveText("back");
  });

  test("L2: the outline of a rotated object is rotated with it", async ({ page }) => {
    await openPage(page, "/selection.html");

    await doubleClick(page, "#dot", onDot);

    await expect(page.getByTestId("sl-selected")).toHaveText("dot");

    const outline = await page.getByTestId("sl-outline-0").evaluate((element) => {
      const box = (element.closest("svg") as Element).getBoundingClientRect();

      return (element.getAttribute("points") || "").split(" ").map((pair) => {
        const [x, y] = pair.split(",").map(Number);

        return { x: x + box.left, y: y + box.top };
      });
    });

    expect(outline.length).toBe(4);

    // the group is rotated by 20 degrees: so is the first edge of the box
    const angle = (Math.atan2(outline[1].y - outline[0].y, outline[1].x - outline[0].x) * 180) / Math.PI;

    expect(Math.abs(angle - 20)).toBeLessThanOrEqual(0.2);

    // radius 18, drawn 3 times bigger: a square of 108 pixels
    for (let index = 0; index < 4; index += 1) {
      const next = outline[(index + 1) % 4];

      expect(Math.abs(Math.hypot(next.x - outline[index].x, next.y - outline[index].y) - 108)).toBeLessThanOrEqual(0.5);
    }

    // its centre is the centre of the circle, measured by the browser on the circle itself
    const circle = await painted(page, "#dot");

    const centre = { x: (outline[0].x + outline[2].x) / 2, y: (outline[0].y + outline[2].y) / 2 };

    expect(Math.abs(centre.x - (circle.left + circle.width / 2))).toBeLessThanOrEqual(0.5);

    expect(Math.abs(centre.y - (circle.top + circle.height / 2))).toBeLessThanOrEqual(0.5);
  });

  test("L3: the marquee selects whole objects of the level it touches, shift adds", async ({ page }) => {
    await openPage(page, "/selection.html");

    // over a part of the badge only
    await drag(page, { x: 110, y: 100 }, { x: 135, y: 45 });

    await expect(page.getByTestId("sl-selected")).toHaveText("badge");

    await expect(page.getByTestId("sl-marquee")).toHaveCount(0);

    await drag(page, { x: 3, y: 3 }, { x: 105, y: 8 });

    await expect(page.getByTestId("sl-selected")).toHaveText("nothing");

    await drag(page, { x: 3, y: 3 }, { x: 105, y: 20 });

    await expect(page.getByTestId("sl-selected")).toHaveText("back");

    await drag(page, { x: 3, y: 3 }, { x: 105, y: 40 });

    await expect(page.getByTestId("sl-selected")).toHaveText("back, front");

    await drag(page, { x: 3, y: 118 }, { x: 30, y: 100 }, true);

    await expect(page.getByTestId("sl-selected")).toHaveText("back, front, far");

    await expect(page.getByTestId("sl-commits")).toHaveText("0");
  });

  test("L4: reordering swaps objects, the rest of the file stays where it was", async ({ page }) => {
    await openPage(page, "/selection.html");

    const before = await text(page);

    await expect(page.getByTestId("sl-order")).toHaveText("back front badge far");

    await click(page, "#back", onBack);

    await page.getByTestId("sl-forward").click();

    await expect(page.getByTestId("sl-order")).toHaveText("front back badge far");

    const back = '<rect id="back" x="10" y="10" width="60" height="60" fill="#8ab4f8"/>';

    const front = '<rect id="front" x="40" y="30" width="60" height="60" fill="#f28b82"/>';

    // only the two lines changed places: nothing else of the text moved
    expect(await text(page)).toBe(before.replace(back, "@").replace(front, back).replace("@", front));

    // where they overlap the blue one is on top now
    await click(page, "svg", { x: 190, y: 110 });

    await click(page, "#back", { x: 50, y: 40 });

    await expect(page.getByTestId("sl-selected")).toHaveText("back");

    await page.getByTestId("sl-forward").click();

    await page.getByTestId("sl-forward").click();

    await expect(page.getByTestId("sl-order")).toHaveText("front badge far back");

    await expect(page.getByTestId("sl-commits")).toHaveText("3");

    // already on top
    await page.getByTestId("sl-forward").click();

    await expect(page.getByTestId("sl-message")).toHaveText("already there");

    await expect(page.getByTestId("sl-commits")).toHaveText("3");

    await page.getByTestId("sl-backward").click();

    await page.getByTestId("sl-backward").click();

    await page.getByTestId("sl-backward").click();

    expect(await text(page)).toBe(before);
  });

  test("group wraps the selected objects where the topmost one was; ungroup gives them back", async ({ page }) => {
    await openPage(page, "/selection.html");

    await page.getByTestId("sl-group").click();

    await expect(page.getByTestId("sl-message")).toHaveText("nothing is selected");

    await click(page, "#back", onBack);

    await click(page, "#far", onFar, ["Shift"]);

    await page.getByTestId("sl-group").click();

    await expect(page.getByTestId("sl-selected")).toHaveText("<g>");

    await expect(page.getByTestId("sl-order")).toHaveText("front badge <g>");

    expect(await text(page)).toContain('<g><rect id="back" x="10" y="10" width="60" height="60" fill="#8ab4f8"/><ellipse id="far" cx="40" cy="105" rx="20" ry="8" fill="#fdd663"/></g>');

    // one click takes both now
    await click(page, "svg", { x: 190, y: 110 });

    await click(page, "#far", onFar);

    await expect(page.getByTestId("sl-selected")).toHaveText("<g>");

    await page.getByTestId("sl-ungroup").click();

    await expect(page.getByTestId("sl-selected")).toHaveText("back, far");

    await expect(page.getByTestId("sl-order")).toHaveText("front badge back far");

    expect(await text(page)).not.toContain("<g>");

    // objects of different groups cannot be grouped
    await doubleClick(page, "#dot", onDot);

    await click(page, "#back", onBack, ["Shift"]);

    await page.getByTestId("sl-group").click();

    await expect(page.getByTestId("sl-message")).toHaveText("the selected objects are not in the same group");
  });

  test("L5: ungrouping keeps position and paint of the children", async ({ page }) => {
    await openPage(page, "/selection.html");

    const dot = await painted(page, "#dot");

    const tick = await painted(page, "#tick");

    await click(page, "#dot", onDot);

    await expect(page.getByTestId("sl-selected")).toHaveText("badge");

    await page.getByTestId("sl-ungroup").click();

    await expect(page.getByTestId("sl-message")).toHaveText("-");

    await expect(page.getByTestId("sl-selected")).toHaveText("dot, mark");

    await expect(page.getByTestId("sl-order")).toHaveText("back front dot mark far");

    const after = await text(page);

    expect(after).not.toContain('id="badge"');

    expect(after).toContain('<circle id="dot" cx="0" cy="0" r="18" transform="translate(145,45) rotate(20)" fill="#81c995" stroke="#202124"/>');

    expect(after).toContain('<g id="mark" transform="translate(145,45) rotate(20)" fill="#81c995" stroke="#202124">');

    // nothing moved, nothing changed colour
    const dotAfter = await painted(page, "#dot");

    const tickAfter = await painted(page, "#tick");

    for (const [was, is] of [
      [dot, dotAfter],
      [tick, tickAfter],
    ]) {
      expect(Math.abs(is.left - was.left)).toBeLessThanOrEqual(0.01);

      expect(Math.abs(is.top - was.top)).toBeLessThanOrEqual(0.01);

      expect(Math.abs(is.width - was.width)).toBeLessThanOrEqual(0.01);

      expect(is.fill).toBe(was.fill);

      expect(is.stroke).toBe(was.stroke);
    }

    expect(dotAfter.fill).toBe("rgb(129, 201, 149)");

    expect(tickAfter.fill).toBe("none");
  });

  test("L6: a group with opacity is not dissolved, the reason is said", async ({ page }) => {
    await openPage(page, "/selection.html");

    await page.getByTestId("sl-opacity").click();

    const before = await text(page);

    expect(before).toContain('opacity="0.5"');

    await click(page, "#dot", onDot);

    await expect(page.getByTestId("sl-selected")).toHaveText("badge");

    await page.getByTestId("sl-ungroup").click();

    await expect(page.getByTestId("sl-message")).toContainText("the group has opacity");

    await expect(page.getByTestId("sl-selected")).toHaveText("badge");

    expect(await text(page)).toBe(before);

    await expect(page.getByTestId("sl-commits")).toHaveText("0");

    // something which is not a group
    await click(page, "#back", onBack);

    await page.getByTestId("sl-ungroup").click();

    await expect(page.getByTestId("sl-message")).toHaveText("select groups only");
  });

  test("L7: an object removed from the text is no longer selected; delete removes from the file", async ({ page }) => {
    await openPage(page, "/selection.html");

    await click(page, "#front", onFront);

    await click(page, "#far", onFar, ["Shift"]);

    await expect(page.getByTestId("sl-outline-1")).toHaveCount(1);

    await page.getByTestId("sl-drop").click();

    await expect(page.getByTestId("sl-selected")).toHaveText("far");

    await expect(page.getByTestId("sl-outline-0")).toHaveAttribute("data-id", "far");

    await expect(page.getByTestId("sl-outline-1")).toHaveCount(0);

    await page.getByTestId("sl-delete").click();

    await expect(page.getByTestId("sl-selected")).toHaveText("nothing");

    expect(await text(page)).not.toContain('id="far"');

    await expect(page.getByTestId("sl-order")).toHaveText("back badge");

    await expect(page.getByTestId("sl-commits")).toHaveText("1");

    // select all takes the objects of the level
    await page.getByTestId("sl-all").click();

    await expect(page.getByTestId("sl-selected")).toHaveText("back, badge");

    await page.getByTestId("sl-reset").click();

    await expect(page.getByTestId("sl-order")).toHaveText("back front badge far");

    await expect(page.getByTestId("sl-selected")).toHaveText("nothing");
  });
});
