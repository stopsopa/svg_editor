/**
 * E2E of transform.html: moving, scaling, rotating.
 *
 * Run only this file (add HEADLESS=true in front to run without a window):
 *   ./node_modules/.bin/playwright test transform.e2e.ts
 */
import { expect, test } from "@playwright/test";
import {
  centreOf,
  differentPixels,
  drag,
  galleryTests,
  gap,
  inside,
  openTool,
  smoke,
  colorAt,
  whereIs,
} from "./e2e.helpers.ts";

test("smoke", ({ page }) => smoke(page, "transform"));

test("moving changes numbers of the path, rotated rectangle keeps its rotation", async ({ page }) => {
  const { at, el, click } = await openTool(page, "transform");
  const from = await at("arrow", 20, 35);
  await drag(page, from, { x: from.x + 50, y: from.y - 30 });
  expect(await el("arrow").getAttribute("d")).toMatch(/^M[\d.]+ [\d.]+h24v-10l16 16l-16 16v-10h-24z$/);
  expect(gap(await at("arrow", 20, 35), from)).toBeLessThan(0.7); // numbers moved, not the units
  const middle = await at("turned", 76, 23);
  await drag(page, middle, { x: middle.x - 40, y: middle.y + 30 });
  await expect(el("turned")).toHaveAttribute("transform", "rotate(20 76 23)");
  expect(gap(await centreOf(el("turned")), { x: middle.x - 40, y: middle.y + 30 })).toBeLessThan(1);
  await click(await at("arrow", 2, 2));
});

test("arrows move by one unit whatever the zoom is", async ({ page }) => {
  const { at, el, click } = await openTool(page, "transform");
  await click(await at("arrow", 20, 35));
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Shift+ArrowUp");
  expect(await el("arrow").getAttribute("d")).toMatch(/^M11 20h24/);
});

test("apply transform: the attribute is gone, the picture is the same", async ({ page }) => {
  const { canvas, at, click, el } = await openTool(page, "transform");
  const before = await canvas.screenshot();
  await click(await at("turned", 76, 23));
  await page.getByTestId("action-applyTransform").click();
  await expect(el("turned")).not.toHaveAttribute("transform");
  await page.keyboard.press("Escape");
  await page.mouse.move(5, 5);
  await page.waitForTimeout(60);
  // edges are smoothed a bit differently, and the focus ring of the canvas is new
  expect(await differentPixels(page, before, await canvas.screenshot(), 4)).toBeLessThan(120);
});

test("a line is changed by moving its ends: no box, no transform, also inside of a rotated group", async ({ page }) => {
  const { canvas, el, at, file } = await openTool(page, "transform");
  await page.evaluate(() => {
    const { editor } = window as any;
    editor.replace(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 60"><g transform="translate(30 5) rotate(20)"><line id="l" x1="5" y1="5" x2="45" y2="10" stroke="red" stroke-width="4" stroke-linecap="round"/></g><rect id="r" x="2" y="40" width="9" height="9"/></svg>',
    );
    editor.selection.set([editor.doc.root().querySelector("#l")]);
  });
  await expect(canvas.locator('[data-testid^="transform-"]')).toHaveCount(0);
  await expect(canvas.locator('[data-testid^="line-end-"]')).toHaveCount(2);
  const before = await file();
  const end = await at("l", 45, 10);
  expect(gap(await centreOf(canvas.getByTestId("line-end-2")), end)).toBeLessThan(0.7);
  const to = await at("l", 30, 25);
  await drag(page, end, to);
  await expect(el("l")).not.toHaveAttribute("transform");
  await expect(el("l")).toHaveAttribute("x1", "5");
  await expect(el("l")).toHaveAttribute("y1", "5");
  expect(Number(await el("l").getAttribute("x2"))).toBeCloseTo(30, 0);
  expect(Number(await el("l").getAttribute("y2"))).toBeCloseTo(25, 0);
  expect(gap(await centreOf(canvas.getByTestId("line-end-2")), to)).toBeLessThan(0.7);
  await page.getByTestId("undo").click();
  expect(await file()).toBe(before);
  // shift: along 45 degrees of the screen, from the other end
  await page.evaluate(() => {
    const { editor } = window as any;
    editor.selection.set([editor.doc.root().querySelector("#l")]);
  });
  const start = await at("l", 5, 5);
  await drag(page, await at("l", 45, 10), { x: start.x + 120, y: start.y + 9 }, ["Shift"]);
  expect(Math.abs((await centreOf(canvas.getByTestId("line-end-2"))).y - start.y)).toBeLessThan(1);
  // several elements still have the box
  await page.evaluate(() => {
    const { editor } = window as any;
    editor.selection.set(["#l", "#r"].map((id) => editor.doc.root().querySelector(id)));
  });
  await expect(canvas.getByTestId("transform-se")).toHaveCount(1);
});

test("size of a rectangle and an oval goes to their own numbers, also when they are rotated", async ({ page }) => {
  const { canvas, el, file } = await openTool(page, "transform");
  await page.evaluate(() => {
    const { editor } = window as any;
    editor.replace(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 60"><rect id="r" x="20" y="20" width="30" height="12" rx="2" stroke="red" stroke-width="2" transform="rotate(30 35 26)"/><circle id="c" cx="75" cy="15" r="8" class="k"/><ellipse id="e" cx="75" cy="42" rx="12" ry="6"/></svg>',
    );
  });
  const select = (id: string) =>
    page.evaluate((name) => {
      const { editor } = window as any;
      editor.selection.set([editor.doc.root().querySelector(name)]);
    }, `#${id}`);
  const numbers = (id: string, names: string[]) =>
    el(id).evaluate((e, list) => list.map((name) => Number(e.getAttribute(name))), names);
  const pull = async (handle: string, dx: number, dy: number, keys: string[] = []) => {
    const from = await centreOf(canvas.getByTestId(`transform-${handle}`));
    await drag(page, from, { x: from.x + dx, y: from.y + dy }, keys);
  };
  const scale = await canvas
    .locator(".area > svg")
    .evaluate((e) => (e as unknown as SVGSVGElement).getScreenCTM()?.a || 1);
  const before = await file();

  // along the longer side, which is turned by 30 degrees: 10 units
  await select("r");
  const [cos, sin] = [Math.cos(Math.PI / 6) * 10 * scale, Math.sin(Math.PI / 6) * 10 * scale];
  const left = await whereIs(el("r"), 20, 26);
  await pull("e", cos, sin);
  const [x, y, width, height, rx] = await numbers("r", ["x", "y", "width", "height", "rx"]);
  expect(width).toBeCloseTo(40, 0);
  expect([x, y, height, rx]).toEqual([20, 20, 12, 2]);
  await expect(el("r")).toHaveAttribute("transform", "rotate(30 35 26)");
  expect(gap(await whereIs(el("r"), 20, 26), left)).toBeLessThan(0.1);
  await page.getByTestId("undo").click();
  expect(await file()).toBe(before);

  // through the opposite side: never a negative size
  await select("e");
  await pull("w", 40 * scale, 0);
  const [cx, erx, ery] = await numbers("e", ["cx", "rx", "ry"]);
  expect(cx).toBeCloseTo(95, 0);
  expect(erx).toBeCloseTo(8, 0);
  expect(ery).toBe(6);
  await expect(el("e")).not.toHaveAttribute("transform");

  // a circle stays a circle with shift, with other proportions it is an ellipse and is still selected
  await select("c");
  await pull("se", 4 * scale, 4 * scale, ["Shift"]);
  expect(await el("c").evaluate((e) => e.localName)).toBe("circle");
  expect((await numbers("c", ["r"]))[0]).toBeCloseTo(10, 0);
  const circle = await file();
  await pull("e", 6 * scale, 0);
  expect(await el("c").evaluate((e) => `${e.localName} ${e.getAttribute("class")} ${e.hasAttribute("r")}`)).toBe(
    "ellipse k false",
  );
  const [crx, cry] = await numbers("c", ["rx", "ry"]);
  expect(crx).toBeCloseTo(13, 0);
  expect(cry).toBeCloseTo(10, 0);
  await expect(canvas.getByTestId("transform-se")).toHaveCount(1);
  await page.getByTestId("undo").click();
  expect(await file()).toBe(circle);
});

galleryTests("transform", {
  M1: {
    title: "still rotated",
    check: async (_, stage) => /rotate\(30/.test((await inside(stage, "#x").getAttribute("transform")) as string),
  },
  M2: {
    title: "the middle stays in place",
    check: async (_, stage) => {
      const expected = await stage.locator(".area > svg").evaluate((svg) => {
        const { a, d, e, f } = (svg as SVGSVGElement).getScreenCTM() as DOMMatrix;
        return { x: a * 48 + e, y: d * 29 + f };
      });
      return gap(await centreOf(inside(stage, "#x")), expected) < 1;
    },
  },
  M3: {
    title: "steps are equal",
    check: async (_, stage) => {
      const n = ((await inside(stage, "#x").getAttribute("d")) as string).match(/[\d.]+/g)?.map(Number) as number[];
      const steps = [2, 4, 6, 8].map((i) => n[i] - n[i - 2]);
      return Math.max(...steps) - Math.min(...steps) < 0.01;
    },
  },
  M4: {
    title: "thickness is the same",
    // near the edge of the line, above its left end: 8 thick reaches 4 up, squashed one 16
    check: async (page, stage) => (await colorAt(page, await whereIs(inside(stage, "#page"), 20, 5))) !== "26,115,232",
  },
});
