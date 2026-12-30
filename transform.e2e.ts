/**
 * E2E of transform.html: moving, scaling, rotating.
 *
 * Run only this file (add HEADLESS=true in front to run without a window):
 *   ./node_modules/.bin/playwright test transform.e2e.ts
 */
import { expect, test, type Page } from "@playwright/test";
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
  await expect(canvas.locator('[data-testid^="transform-"]')).toHaveCount(1);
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

/** every kind of an element, also those which can't be turned by numbers */
const EVERYTHING = `<defs><linearGradient id="gr"><stop stop-color="#d93025"/><stop offset="1" stop-color="#1a73e8"/></linearGradient><linearGradient id="user" gradientUnits="userSpaceOnUse" x1="60" x2="90"><stop stop-color="#188038"/><stop offset="1" stop-color="#fbbc04"/></linearGradient><clipPath id="cut"><circle cx="80" cy="52" r="6"/></clipPath></defs>
<path d="M12 12h10a5 3 20 0 1 6 8v4q-6 6 -10 0t-6 -4z" fill="#fbbc04" stroke="#202124"/>
<polygon points="34,10 46,12 40,22" fill="#188038"/><polyline points="50 10 56 20 62 12" fill="none" stroke="#1a73e8" stroke-width="2"/>
<line x1="68" y1="10" x2="86" y2="20" stroke="#d93025" stroke-width="3" stroke-linecap="round"/>
<rect x="12" y="30" width="16" height="8" rx="3" ry="1.5" fill="#1a73e8" stroke="#202124"/>
<rect x="34" y="28" width="14" height="8" fill="#9334e6" transform="rotate(25 41 32)"/>
<ellipse cx="60" cy="32" rx="8" ry="4" fill="#e8710a"/><circle cx="78" cy="32" r="5" fill="none" stroke="#202124" stroke-width="2"/>
<g transform="translate(2 1)"><rect x="10" y="44" width="10" height="6" fill="#129eaf"/><g transform="scale(1.5)"><path d="M16 30h6v5z" fill="#202124"/></g></g>
<rect x="38" y="44" width="16" height="8" fill="url(#gr)"/><path d="M60 42h12v10z" fill="url(#user)"/>
<rect x="72" y="44" width="16" height="12" fill="#d93025" clip-path="url(#cut)"/><text x="40" y="62" font-size="7" font-family="sans-serif">Abc</text>`;

const wrap = (markup: string): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-20 -30 140 130">${markup}</svg>`;

const load = (page: Page, text: string): Promise<void> =>
  page.evaluate((svg) => (window as any).editor.replace(svg), text);

/** Picture without anything of the editor */
async function picture(page: Page): Promise<Buffer> {
  await page.evaluate(() => (window as any).editor.selection.clear());
  await page.mouse.move(5, 5);
  await page.waitForTimeout(60);
  return page.getByTestId("canvas").screenshot();
}

test("everything selected is turned and flipped at once: the same picture as with one transform", async ({ page }) => {
  const { canvas, file } = await openTool(page, "transform");
  await load(page, wrap(EVERYTHING));
  const untouched = await file();
  // middle of the selection in units of the document, the reference is turned around the same place
  const middle = await page.evaluate(() => {
    const { editor } = window as any;
    editor.selection.selectAll();
    const root = editor.doc.root() as SVGSVGElement;
    const [x0, y0, x1, y1] = [...root.children]
      .filter((e) => e instanceof SVGGraphicsElement && e.localName !== "defs")
      .map((e) => {
        const element = e as SVGGraphicsElement;
        const { x, y, width, height } = element.getBBox();
        const m = (root.getScreenCTM() as DOMMatrix).inverse().multiply(element.getScreenCTM() as DOMMatrix);
        const points = [[x, y], [x + width, y], [x, y + height], [x + width, y + height]].map(([a, b]) => new DOMPoint(a, b).matrixTransform(m)); // prettier-ignore
        const [xs, ys] = [points.map((p) => p.x), points.map((p) => p.y)];
        return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
      })
      .reduce((a, b) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])]);
    return { x: (x0 + x1) / 2, y: (y0 + y1) / 2 };
  });

  const knob = await centreOf(canvas.getByTestId("transform-rotate"));
  await page.mouse.move(knob.x, knob.y);
  await page.mouse.down();
  await page.keyboard.down("Shift");
  await page.mouse.move(knob.x + 60, knob.y + 10, { steps: 3 });
  await page.mouse.move(knob.x + 90, knob.y + 40, { steps: 3 });
  const angle = parseFloat((await canvas.getByTestId("turning-angle").textContent()) as string);
  expect(angle % 15).toBe(0);
  expect(angle).toBeGreaterThan(0);
  await page.mouse.up();
  await page.keyboard.up("Shift");
  await expect(canvas.getByTestId("turning")).toHaveCount(0);

  const turned = await file();
  // paths, polygons and lines have new points, a rotate() is only where there is no other way
  for (const name of ["polygon", "polyline", "line", "circle"]) {
    expect(turned, name).not.toMatch(new RegExp(`<${name} [^>]*transform`));
  }
  expect(turned).toMatch(/<path d="M[^>]* fill="#fbbc04" stroke="#202124"\/>/);
  expect(turned).toMatch(/<ellipse [^>]*transform="rotate\([\d.]+ [\d.-]+ [\d.-]+\)"/);
  const picked = await picture(page);
  const reference = (transform: string) => load(page, wrap(`${EVERYTHING.slice(0, EVERYTHING.indexOf("</defs>") + 7)}<g transform="${transform}">${EVERYTHING.slice(EVERYTHING.indexOf("</defs>") + 7)}</g>`)); // prettier-ignore
  await reference(`rotate(${angle} ${middle.x} ${middle.y})`);
  expect(await differentPixels(page, picked, await picture(page), 4)).toBeLessThan(60);

  for (const [action, scale] of [
    ["flipX", "-1 1"],
    ["flipY", "1 -1"],
  ]) {
    await load(page, wrap(EVERYTHING));
    await page.evaluate(() => (window as any).editor.selection.selectAll());
    await page.getByTestId(`action-${action}`).click();
    const flipped = await picture(page);
    await reference(`translate(${middle.x} ${middle.y}) scale(${scale}) translate(${-middle.x} ${-middle.y})`);
    expect(await differentPixels(page, flipped, await picture(page), 4), action).toBeLessThan(60);
  }

  await load(page, wrap(EVERYTHING));
  await page.evaluate(() => (window as any).editor.selection.selectAll());
  await page.getByTestId("action-flipX").click();
  await page.getByTestId("undo").click();
  expect(await file()).toBe(untouched);
});

test("rectangle turned by 90 degrees has no transform, turned back to 0 loses its rotate", async ({ page }) => {
  const { canvas, el } = await openTool(page, "transform");
  await load(page, wrap(`<rect id="r" x="20" y="20" width="30" height="10" fill="#1a73e8"/>`));
  const turn = async (x: number, y: number) => {
    await page.evaluate(() => {
      const { editor } = window as any;
      editor.selection.set([editor.doc.root().querySelector("#r")]);
    });
    const middle = await centreOf(el("r"));
    await drag(page, await centreOf(canvas.getByTestId("transform-rotate")), { x: middle.x + x, y: middle.y + y }, [
      "Shift",
    ]);
  };
  await turn(200, 2);
  await expect(el("r")).not.toHaveAttribute("transform");
  expect(await el("r").evaluate((e) => ["x", "y", "width", "height"].map((n) => Number(e.getAttribute(n))))).toEqual([
    30, 10, 10, 30,
  ]);
  await turn(150, -148);
  await expect(el("r")).toHaveAttribute("transform", "rotate(45 35 25)");
  await turn(0, -200);
  await expect(el("r")).not.toHaveAttribute("transform");
});

test("path and polygon are scaled by their points, thickness of the line stays", async ({ page }) => {
  const { canvas, el } = await openTool(page, "transform");
  await load(
    page,
    wrap(
      `<path id="p" d="M10 10h20v10z" stroke="#202124" stroke-width="2"/><polygon id="q" points="10,30 30,30 30,40"/>`,
    ),
  );
  await page.evaluate(() => (window as any).editor.selection.selectAll());
  const from = await centreOf(canvas.getByTestId("transform-se"));
  const units = await el("p").evaluate((e: SVGGraphicsElement) => e.getScreenCTM()?.a || 1);
  await drag(page, from, { x: from.x + 20 * units, y: from.y + 30 * units });
  await expect(canvas.locator(".area [transform]")).toHaveCount(0);
  await expect(el("p")).toHaveAttribute("stroke-width", "2");
  const box = await canvas.locator(".area > svg").evaluate((e) => (e as unknown as SVGSVGElement).getBBox().width);
  expect(box).toBeCloseTo(40, 0);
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
