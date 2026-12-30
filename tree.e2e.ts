/**
 * E2E of tree.html - case study of tree.lib.ts: the Layers panel.
 *   - rows mirror the document: order (top row = drawn on top), nesting, labels, Definitions apart
 *   - T1 a covered shape is selected through its row and gets its outline on the canvas
 *   - T2 the row of a group and the row of its child select different things; canvas and panel follow each other
 *   - T3 an empty group, a path without paint and a gradient can be selected
 *   - T4 dragging a row changes what is drawn on top (measured at a point where two shapes overlap) and the file
 *   - T5 renaming an id used by a gradient: every reference follows, the fill is still painted
 *   - T6 hide and lock change nothing in the file
 *   - a move into itself is refused; an element added through the text gets a row, collapsed groups stay collapsed
 *
 * Run all e2e tests:
 *   /bin/bash xx e2e
 *
 * Run only this file (headed locally, headless when CI=true or HEADLESS=true):
 *   ./node_modules/.bin/playwright test tree.e2e.ts
 *
 * Run single test from this file by title:
 *   ./node_modules/.bin/playwright test tree.e2e.ts -g "T5"
 *
 * Debug with inspector:
 *   ./node_modules/.bin/playwright test tree.e2e.ts --debug
 */
import { test, expect } from "@playwright/test";
import type { Page } from "@playwright/test";

import { openPage } from "./e2e.helpers.ts";

type XY = { x: number; y: number };

async function text(page: Page): Promise<string> {
  const value = await page.getByTestId("tr-text").textContent();

  return value || "";
}

/**
 * A point given in the units of the drawing, in the window.
 */
async function screenOf(page: Page, local: XY): Promise<XY> {
  return page.getByTestId("tr-artwork").evaluate((host, point) => {
    const matrix = ((host.shadowRoot as ShadowRoot).querySelector("svg") as SVGSVGElement).getScreenCTM() as DOMMatrix;

    return { x: point.x * matrix.a + matrix.e, y: point.y * matrix.d + matrix.f };
  }, local);
}

/**
 * Id of what the browser paints on top at a point of the drawing.
 */
async function topAt(page: Page, local: XY): Promise<string> {
  const point = await screenOf(page, local);

  return page.getByTestId("tr-artwork").evaluate((host, at) => {
    const hit = (host.shadowRoot as ShadowRoot).elementsFromPoint(at.x, at.y).find((element) => element.localName !== "svg" && element.closest("svg") !== null);

    return hit === undefined ? "" : hit.getAttribute("id") || hit.localName;
  }, point);
}

async function clickCanvas(page: Page, local: XY): Promise<void> {
  const point = await screenOf(page, local);

  await page.mouse.click(point.x, point.y);
}

async function rows(page: Page): Promise<string[]> {
  return page
    .getByTestId("tr-rows")
    .locator(".tree-row")
    .evaluateAll((items) => items.map((item) => `${"  ".repeat(Number(item.getAttribute("data-depth")))}${(item.querySelector(".tree-label") as Element).textContent}`));
}

/**
 * Drags a row onto another: part 0.1 = its upper edge, 0.9 = its lower edge, 0.5 = the middle.
 */
async function dragRow(page: Page, from: string, to: string, part: number): Promise<void> {
  const target = page.getByTestId(`tr-row-${to}`);

  const box = await target.boundingBox();

  if (box === null) {
    throw new Error(`row ${to} is not on the screen`);
  }

  await page.getByTestId(`tr-row-${from}`).dragTo(target, { targetPosition: { x: 60, y: box.height * part } });
}

test.describe("tree.e2e.ts", () => {
  test("rows mirror the document: top row is drawn on top, groups are nested, definitions are apart", async ({ page }) => {
    await openPage(page, "/tree.html");

    expect(await rows(page)).toEqual(["path · 2 anchors", "empty", "pair", "  right", "  left", "cover", "covered"]);

    // an empty group has nothing to open
    await expect(page.getByTestId("tr-toggle-empty")).toBeDisabled();

    await expect(page.getByTestId("tr-definitions")).toContainText("Definitions (1)");

    await page.getByTestId("tr-definitions").locator("summary").click();

    await expect(page.getByTestId("tr-row-sky")).toBeVisible();

    await expect(page.getByTestId("tr-row-sky")).toHaveAttribute("data-tag", "linearGradient");

    // collapse and expand
    await page.getByTestId("tr-toggle-pair").click();

    expect(await rows(page)).toEqual(["path · 2 anchors", "empty", "pair", "cover", "covered"]);

    await page.getByTestId("tr-toggle-pair").click();

    expect(await rows(page)).toContain("  left");
  });

  test("T1: a covered shape is selected through its row and outlined on the canvas", async ({ page }) => {
    await openPage(page, "/tree.html");

    // on the canvas the click lands on the cover
    await clickCanvas(page, { x: 40, y: 40 });

    await expect(page.getByTestId("tr-selected")).toHaveText("cover");

    await expect(page.getByTestId("tr-row-cover")).toHaveAttribute("data-selected", "true");

    await page.getByTestId("tr-row-covered").click();

    await expect(page.getByTestId("tr-selected")).toHaveText("covered");

    await expect(page.getByTestId("tr-outline-0")).toHaveAttribute("data-id", "covered");

    await expect(page.getByTestId("tr-row-cover")).toHaveAttribute("data-selected", "false");

    await expect(page.getByTestId("tr-commits")).toHaveText("0");
  });

  test("T2: group and child are separate rows; canvas and panel follow each other; shift adds", async ({ page }) => {
    await openPage(page, "/tree.html");

    await clickCanvas(page, { x: 95, y: 40 });

    await expect(page.getByTestId("tr-selected")).toHaveText("pair");

    await expect(page.getByTestId("tr-row-pair")).toHaveAttribute("data-selected", "true");

    await page.getByTestId("tr-row-left").click();

    await expect(page.getByTestId("tr-selected")).toHaveText("left");

    // the canvas now works inside of the group: a click on the other circle takes that circle
    await clickCanvas(page, { x: 130, y: 40 });

    await expect(page.getByTestId("tr-selected")).toHaveText("right");

    await expect(page.getByTestId("tr-row-right")).toHaveAttribute("data-selected", "true");

    await page.getByTestId("tr-row-left").click({ modifiers: ["Shift"] });

    await expect(page.getByTestId("tr-selected")).toHaveText("right, left");

    await page.getByTestId("tr-row-pair").click();

    await expect(page.getByTestId("tr-selected")).toHaveText("pair");

    // everything in the group at once
    await page.getByTestId("tr-children-pair").click();

    await expect(page.getByTestId("tr-selected")).toHaveText("left, right");

    // the row under the mouse is marked on the canvas
    await page.getByTestId("tr-row-cover").hover();

    await expect(page.getByTestId("tr-hover")).toHaveCount(1);
  });

  test("T3: an empty group, a path without paint and a gradient can be selected", async ({ page }) => {
    await openPage(page, "/tree.html");

    // nothing is painted there
    expect(await topAt(page, { x: 120, y: 80 })).toBe("");

    await page.getByTestId("tr-row-empty").click();

    await expect(page.getByTestId("tr-selected")).toHaveText("empty");

    await page.getByTestId("tr-row-5").click();

    await expect(page.getByTestId("tr-selected")).toHaveText("<path>");

    await expect(page.getByTestId("tr-outline-0")).toHaveCount(1);

    await page.getByTestId("tr-definitions").locator("summary").click();

    await page.getByTestId("tr-row-sky").click();

    await expect(page.getByTestId("tr-selected")).toHaveText("sky");
  });

  test("T4: dragging a row changes what is drawn on top and the order in the file", async ({ page }) => {
    await openPage(page, "/tree.html");

    const before = await text(page);

    // where the circles overlap the right one is on top
    expect(await topAt(page, { x: 110, y: 40 })).toBe("right");

    await dragRow(page, "left", "right", 0.1);

    expect(await topAt(page, { x: 110, y: 40 })).toBe("left");

    expect(await rows(page)).toEqual(["path · 2 anchors", "empty", "pair", "  left", "  right", "cover", "covered"]);

    expect(await text(page)).toMatch(/id="right"[\s\S]*id="left"/);

    await expect(page.getByTestId("tr-commits")).toHaveText("1");

    // out of the group, to the very bottom of the drawing
    await dragRow(page, "left", "covered", 0.9);

    expect(await rows(page)).toEqual(["path · 2 anchors", "empty", "pair", "  right", "cover", "covered", "left"]);

    expect(await text(page)).toMatch(/<\/defs>\s*<circle id="left"/);

    // and into a group, by dropping on its middle
    await dragRow(page, "left", "empty", 0.5);

    expect(await text(page)).toContain('<g id="empty"><circle id="left" cx="100" cy="40" r="15" fill="#81c995"/></g>');

    expect(await text(page)).not.toBe(before);

    await expect(page.getByTestId("tr-commits")).toHaveText("3");
  });

  test("a move into itself is refused with the reason, nothing changes", async ({ page }) => {
    await openPage(page, "/tree.html");

    const before = await text(page);

    await dragRow(page, "pair", "left", 0.1);

    await expect(page.getByTestId("tr-message")).toHaveText("an element cannot be moved into itself");

    expect(await text(page)).toBe(before);

    await expect(page.getByTestId("tr-commits")).toHaveText("0");
  });

  test("T5: renaming an id: every reference follows, the fill is still painted", async ({ page }) => {
    await openPage(page, "/tree.html");

    const painted = (): Promise<string> =>
      page.getByTestId("tr-artwork").evaluate((host) => {
        const shadow = host.shadowRoot as ShadowRoot;

        const fill = getComputedStyle(shadow.querySelector("#cover") as Element).fill;

        const id = (/#([^")]+)/.exec(fill) || ["", ""])[1];

        // a fill pointing to nothing would name an id which no gradient has
        return `${id}:${shadow.querySelector(`linearGradient[id="${id}"]`) !== null}`;
      });

    expect(await painted()).toBe("sky:true");

    await page.getByTestId("tr-definitions").locator("summary").click();

    await page.getByTestId("tr-label-sky").dblclick();

    await page.getByTestId("tr-rename").fill("ocean");

    await page.getByTestId("tr-rename").press("Enter");

    await expect(page.getByTestId("tr-row-ocean")).toBeVisible();

    const after = await text(page);

    expect(after).toContain('<linearGradient id="ocean">');

    expect(after).toContain('fill="url(#ocean)"');

    expect(after).not.toContain("sky");

    expect(await painted()).toBe("ocean:true");

    await expect(page.getByTestId("tr-commits")).toHaveText("1");

    // a name which is taken, and one which is not a name
    await page.getByTestId("tr-label-cover").dblclick();

    await page.getByTestId("tr-rename").fill("covered");

    await page.getByTestId("tr-rename").press("Enter");

    await expect(page.getByTestId("tr-message")).toHaveText('the id "covered" is already used');

    await page.getByTestId("tr-label-cover").dblclick();

    await page.getByTestId("tr-rename").fill("2 big");

    await page.getByTestId("tr-rename").press("Enter");

    await expect(page.getByTestId("tr-message")).toContainText("an id starts with a letter");

    expect(await text(page)).toBe(after);

    await expect(page.getByTestId("tr-commits")).toHaveText("1");
  });

  test("T6: hide and lock are for working only: the file does not change", async ({ page }) => {
    await openPage(page, "/tree.html");

    const before = await text(page);

    expect(await topAt(page, { x: 40, y: 40 })).toBe("cover");

    await page.getByTestId("tr-eye-cover").click();

    await expect(page.getByTestId("tr-row-cover")).toHaveAttribute("data-hidden", "true");

    // the covered square is reachable now
    expect(await topAt(page, { x: 40, y: 40 })).toBe("covered");

    await clickCanvas(page, { x: 40, y: 40 });

    await expect(page.getByTestId("tr-selected")).toHaveText("covered");

    // locked: the canvas does not take it
    await page.getByTestId("tr-lock-covered").click();

    await expect(page.getByTestId("tr-selected")).toHaveText("nothing");

    await clickCanvas(page, { x: 40, y: 40 });

    await expect(page.getByTestId("tr-selected")).toHaveText("nothing");

    expect(await text(page)).toBe(before);

    await expect(page.getByTestId("tr-commits")).toHaveText("0");

    // hiding survives a reorder: it follows the element, not the position
    await dragRow(page, "cover", "covered", 0.9);

    await expect(page.getByTestId("tr-row-cover")).toHaveAttribute("data-hidden", "true");

    expect(await topAt(page, { x: 15, y: 15 })).toBe("");

    await page.getByTestId("tr-eye-cover").click();

    await page.getByTestId("tr-lock-covered").click();

    expect(await topAt(page, { x: 15, y: 15 })).toBe("cover");

    expect(await text(page)).not.toContain("display");
  });

  test("an element added through the text gets a row; collapsed groups stay collapsed", async ({ page }) => {
    await openPage(page, "/tree.html");

    await page.getByTestId("tr-toggle-pair").click();

    await page.getByTestId("tr-row-covered").click();

    await page.getByTestId("tr-add").click();

    expect(await rows(page)).toEqual(["added", "path · 2 anchors", "empty", "pair", "cover", "covered"]);

    await expect(page.getByTestId("tr-row-covered")).toHaveAttribute("data-selected", "true");
  });
});
