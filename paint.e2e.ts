/**
 * E2E of paint.html: gradients and patterns.
 *
 * Run only this file (add HEADLESS=true in front to run without a window):
 *   ./node_modules/.bin/playwright test paint.e2e.ts
 */
import { expect, test } from "@playwright/test";
import {
  centreOf,
  colorAt,
  drag,
  galleryTests,
  gap,
  inside,
  openTool,
  smoke,
  whereIs,
  dragNumber,
} from "./e2e.helpers.ts";

test("smoke", ({ page }) => smoke(page, "paint"));

test("a gradient of one shape is made, changed and cleaned up without touching the other shape", async ({ page }) => {
  const { at, el, click, file, canvas } = await openTool(page, "paint");
  const circle = await at("b", 60, 29);
  const before = await colorAt(page, circle);
  await click(await at("a", 25, 29));
  await expect(page.getByTestId("stop-fill")).toHaveCount(2);
  await page.getByTestId("add-stop-fill").click();
  await expect(page.getByTestId("stop-fill")).toHaveCount(3);
  await expect(el("a")).toHaveAttribute("fill", "url(#sky-2)");
  await page.getByTestId("angle-fill").fill("90");
  const gradient = canvas.locator(".area #sky-2");
  await expect(gradient).toHaveAttribute("y2", "1");
  await page.keyboard.press("Escape");
  expect(await colorAt(page, circle)).toBe(before);
  await page.getByTestId("kind-fill").selectOption("plain");
  await expect(gradient).toHaveCount(0);
  await expect(canvas.locator(".area #sky")).toHaveCount(1);
  await page.getByTestId("kind-fill").selectOption("radialGradient");
  expect(await file()).toContain("<radialGradient");
  await page.getByTestId("undo").click();
  expect(await file()).not.toContain("<radialGradient");
});

test("opacity of a color and scale of a pattern are dragged inside of their limits", async ({ page }) => {
  const { at, click, canvas } = await openTool(page, "paint");
  await click(await at("a", 25, 29));
  const stop = canvas.locator(".area #sky-2 stop").first();
  await dragNumber(page, "stop-opacity-fill-0", -150, false);
  await expect(stop).toHaveAttribute("stop-opacity", "0.7");
  await page.mouse.up();
  await dragNumber(page, "stop-opacity-fill-0", 300);
  await expect(page.getByTestId("stop-opacity-fill-0")).toHaveValue("1");
  await page.getByTestId("kind-fill").selectOption("dots");
  await dragNumber(page, "pattern-scale-fill", -900);
  await expect(page.getByTestId("pattern-scale-fill")).toHaveValue("0.01");
  await expect(canvas.locator(".area #dots")).toHaveAttribute("patternTransform", "scale(0.01)");
});

test("handles on the canvas: gradient follows the mouse, the other shape keeps its own", async ({ page }) => {
  const { at, click, canvas, el } = await openTool(page, "paint");
  await click(await at("a", 25, 29));
  // box of the square: 6 12 38 34
  const end = await at("a", 44, 12);
  expect(gap(await centreOf(canvas.getByTestId("gradient-fill-end")), end)).toBeLessThan(0.7);
  const to = await at("a", 25, 46);
  await drag(page, end, to);
  await expect(el("a")).toHaveAttribute("fill", "url(#sky-2)");
  await expect(el("b")).toHaveAttribute("fill", "url(#sky)");
  const gradient = canvas.locator(".area #sky-2");
  expect(Number(await gradient.getAttribute("x2"))).toBeCloseTo(0.5, 1);
  expect(Number(await gradient.getAttribute("y2"))).toBeCloseTo(1, 1);
  expect(gap(await centreOf(canvas.getByTestId("gradient-fill-end")), to)).toBeLessThan(0.7);
  await page.getByTestId("undo").click();
  await expect(el("a")).toHaveAttribute("fill", "url(#sky)");
});

test("handles of a radial gradient in units of the document, inside of a rotated group", async ({ page }) => {
  const { at, canvas, el } = await openTool(page, "paint");
  await page.evaluate(() => {
    const { editor } = window as any;
    editor.replace(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 60"><defs><radialGradient id="r" gradientUnits="userSpaceOnUse" cx="20" cy="10" r="8" gradientTransform="translate(2 1)"><stop stop-color="red"/><stop offset="1"/></radialGradient></defs><g transform="translate(30 10) rotate(20)"><rect id="x" width="40" height="24" fill="url(#r)"/></g></svg>',
    );
    editor.selection.set([editor.doc.root().querySelector("#x")]);
  });
  const centre = await at("x", 22, 11);
  expect(gap(await centreOf(canvas.getByTestId("gradient-fill-centre")), centre)).toBeLessThan(0.7);
  const to = await at("x", 12, 15);
  await drag(page, centre, to);
  expect(gap(await centreOf(canvas.getByTestId("gradient-fill-centre")), to)).toBeLessThan(0.7);
  await drag(page, await centreOf(canvas.getByTestId("gradient-fill-radius")), await at("x", 12, 19));
  expect(Number(await canvas.locator(".area #r").getAttribute("r"))).toBeCloseTo(4, 1);
  await expect(el("x")).toHaveAttribute("fill", "url(#r)");
});

test("pattern: made from the current color, turned, scaled, recolored for one shape, cleaned up", async ({ page }) => {
  const { at, el, click, file, canvas } = await openTool(page, "paint");
  await click(await at("a", 25, 29));
  await page.getByTestId("kind-fill").selectOption("stripes");
  await expect(el("a")).toHaveAttribute("fill", "url(#stripes)");
  await expect(page.getByTestId("pattern-text-fill")).toHaveCount(2);
  await expect(page.getByTestId("pattern-text-fill").first()).toHaveValue("#1a73e8");
  // the tile is 5: stripes 5 - 7.5, 10 - 12.5 ... are painted, places between them are white
  await page.keyboard.press("Escape");
  await page.evaluate(() => (window as any).editor.selection.clear());
  await page.mouse.move(5, 5);
  expect(await colorAt(page, await at("a", 21.2, 29))).toBe("26,115,232");
  expect(await colorAt(page, await at("a", 23.8, 29))).toBe("255,255,255");

  await page.evaluate(() => {
    const { editor } = window as any;
    editor.doc.root().querySelector("#b").setAttribute("fill", "url(#stripes)");
    editor.changed(true);
  });
  await click(await at("a", 25, 29));
  await page.getByTestId("pattern-angle-fill").fill("90");
  await expect(el("a")).toHaveAttribute("fill", "url(#stripes-2)");
  await expect(canvas.locator(".area #stripes")).not.toHaveAttribute("patternTransform", /rotate/);
  await expect(canvas.locator(".area #stripes-2")).toHaveAttribute("patternTransform", /^rotate\(90\)scale\(/);
  await page.getByTestId("pattern-scale-fill").fill("2");
  await page.getByTestId("pattern-scale-fill").press("Enter");
  await expect(canvas.locator(".area #stripes-2")).toHaveAttribute("patternTransform", "rotate(90)scale(2)");
  await page.getByTestId("pattern-text-fill").nth(1).fill("none");
  await page.getByTestId("pattern-text-fill").nth(1).press("Enter");
  await expect(canvas.locator(".area #stripes-2 rect").first()).toHaveAttribute("fill", "none");
  await page.getByTestId("kind-fill").selectOption("linearGradient");
  await expect(canvas.locator(".area #stripes-2")).toHaveCount(0);
  await expect(page.getByTestId("stop-fill")).toHaveCount(2);
  await page.getByTestId("undo").click();
  expect(await file()).toContain('id="stripes-2"');
});

test("pattern of somebody else: moved and slanted tile keeps its place, names inside stay unique", async ({ page }) => {
  const { canvas, el } = await openTool(page, "paint");
  await page.evaluate(() => {
    const { editor } = window as any;
    editor.replace(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 60"><defs><pattern id="p" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="translate(3 1) skewX(20)"><path id="in" d="M0 0h3v3h-3z" style="fill: red"/></pattern></defs><rect id="x" width="40" height="24" fill="url(#p)"/><rect id="y" y="30" width="40" height="24" fill="url(#p)"/></svg>',
    );
    editor.selection.set([editor.doc.root().querySelector("#x")]);
  });
  await page.getByTestId("pattern-scale-fill").fill("2");
  await page.getByTestId("pattern-scale-fill").press("Enter");
  await expect(el("x")).toHaveAttribute("fill", "url(#p-2)");
  await expect(canvas.locator(".area #in")).toHaveCount(1);
  const numbers = ((await canvas.locator(".area #p-2").getAttribute("patternTransform")) as string)
    .match(/-?[\d.]+/g)
    ?.map(Number);
  [2, 0, 2 * Math.tan(Math.PI / 9), 2, 6, 2].forEach((n, i) => expect(numbers?.[i]).toBeCloseTo(n, 2));
  await page.getByTestId("pattern-text-fill").fill("#00ff00");
  await page.getByTestId("pattern-text-fill").press("Enter");
  await expect(canvas.locator(".area #p-2 path")).toHaveAttribute("style", /#00ff00|rgb\(0, 255, 0\)/);
  await expect(canvas.locator(".area #p path")).toHaveAttribute("style", /red/);
});

galleryTests("paint", {
  D1: {
    title: "circle is still blue",
    check: async (page, stage) => {
      const [r, , b] = (await colorAt(page, await whereIs(inside(stage, "#y"), 58, 30))).split(",").map(Number);
      const [squareRed, , squareBlue] = (await colorAt(page, await whereIs(inside(stage, "#x"), 10, 30)))
        .split(",")
        .map(Number);
      return b > r && squareRed > squareBlue;
    },
  },
  D3: {
    title: "the whole dot is painted",
    // centre of the tile 40 20 - 60 40, a bit to the left and up
    check: async (page, stage) => (await colorAt(page, await whereIs(inside(stage, "#x"), 47, 27))) === "26,115,232",
  },
  D2: { title: "gradient is gone", check: async (_, stage) => (await inside(stage, "linearGradient").count()) === 0 },
});
