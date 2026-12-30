/**
 * E2E of bezier.html: real mouse and keyboard on a path, positions measured with an independent oracle.
 *
 * Run only this file (add HEADLESS=true in front to run without a window):
 *   ./node_modules/.bin/playwright test bezier.e2e.ts
 * One test by title:
 *   ./node_modules/.bin/playwright test bezier.e2e.ts -g "alt"
 */
import { expect, test, type Page } from "@playwright/test";
import { centreOf, drag, expectNoProblems, gap, openPage, smoke, whereIs } from "./e2e.helpers.ts";

test("smoke", ({ page }) => smoke(page, "bezier"));

async function open(page: Page, example = "wave") {
  await openPage(page, "/bezier.html");
  await page.getByTestId(`example-${example}`).click();
  const stage = page.getByTestId("playground");
  const path = stage.getByTestId("path");
  return {
    stage,
    path,
    d: async () => (await path.getAttribute("d")) as string,
    anchor: (index: number) => stage.getByTestId(`anchor-0-${index}`),
    handle: (index: number, side: "in" | "out") => stage.getByTestId(`handle-0-${index}-${side}`),
    at: (x: number, y: number) => whereIs(path, x, y),
  };
}

const WAVE = "M20 100 C20 40 80 40 100 100 S180 160 200 100 L260 60";

test("dragging an anchor moves it with its handles, S stays S", async ({ page }) => {
  const { d, at, anchor } = await open(page);
  await drag(page, await at(100, 100), await at(110, 90));
  expect(await d()).toBe("M20 100 C20 40 90 30 110 90 S180 160 200 100 L260 60");
  expect(gap(await centreOf(anchor(1)), await at(110, 90))).toBeLessThan(0.7);
  expectNoProblems(page);
});

test("the point does not jump when grabbed off the centre", async ({ page }) => {
  const { d, at } = await open(page);
  const from = await at(100, 100);
  const to = await at(110, 90);
  await drag(page, { x: from.x + 4, y: from.y - 3 }, { x: to.x + 4, y: to.y - 3 });
  expect(await d()).toBe("M20 100 C20 40 90 30 110 90 S180 160 200 100 L260 60");
});

test("editing inside of a transformed group follows the mouse, untouched commands stay", async ({ page }) => {
  const { d, at, anchor } = await open(page, "in-a-group");
  expect(await d()).toBe("M5 5 q20 -10 40 0 t40 0 v30 H5 z");
  const from = await at(85, 35);
  const to = { x: from.x + 40, y: from.y - 25 };
  await drag(page, from, to);
  expect(gap(await centreOf(anchor(3)), to)).toBeLessThan(0.7);
  expect(await d()).toMatch(/^M5 5 q20 -10 40 0 t40 0 l[-\d. ]+ L5 35 z$/);
});

test("symmetric handle mirrors the other one", async ({ page }) => {
  const { at, handle, anchor } = await open(page);
  await expect(anchor(1)).toHaveAttribute("data-type", "symmetric");
  await anchor(1).click();
  await drag(page, await at(80, 40), await at(60, 100));
  expect(gap(await centreOf(handle(1, "out")), await at(140, 100))).toBeLessThan(0.7);
});

test("types: keys 1 2 3 and buttons", async ({ page }) => {
  const { d, anchor, handle, at } = await open(page);
  await anchor(1).click();
  await page.keyboard.press("3");
  await expect(anchor(1)).toHaveAttribute("data-type", "corner");
  expect(await d()).toBe(WAVE);
  // corner: the other handle stays
  await drag(page, await centreOf(handle(1, "in")), await at(60, 100));
  expect(gap(await centreOf(handle(1, "out")), await at(120, 160))).toBeLessThan(0.7);
  await page.getByTestId("type-smooth").click();
  await expect(anchor(1)).toHaveAttribute("data-type", "smooth");
  // the moved handle was selected, so it stays and the other one is aligned to it
  expect(gap(await centreOf(handle(1, "in")), await at(60, 100))).toBeLessThan(0.7);
  const other = await centreOf(handle(1, "out"));
  expect(Math.abs(other.y - (await at(0, 100)).y)).toBeLessThan(0.7);
  await page.keyboard.press("1");
  expect(gap(await centreOf(handle(1, "out")), await at(140, 100))).toBeLessThan(0.7);
  await expect(page.getByTestId("info")).toHaveText("symmetric · 2 handles");
});

test("chosen type survives further editing", async ({ page }) => {
  const { anchor, at } = await open(page);
  await anchor(1).click();
  await page.keyboard.press("3"); // corner with handles still in one line
  await drag(page, await at(260, 60), await at(270, 70));
  await expect(anchor(1)).toHaveAttribute("data-type", "corner");
});

test("double click: sharp and curved again", async ({ page }) => {
  const { d, anchor } = await open(page);
  await anchor(1).dblclick();
  expect(await d()).toBe("M20 100 C20 40 100 100 100 100 S180 160 200 100 L260 60");
  await expect(anchor(1)).toHaveAttribute("data-type", "corner");
  await anchor(1).dblclick();
  await expect(anchor(1)).toHaveAttribute("data-type", "symmetric");
});

test("dragging the line adds an anchor under the mouse", async ({ page }) => {
  const { stage, at, anchor } = await open(page);
  const to = await at(240, 120);
  await drag(page, await at(230, 80), to);
  await expect(stage.locator('[data-hit="anchor"]')).toHaveCount(5);
  expect(gap(await centreOf(anchor(3)), to)).toBeLessThan(1);
});

test("double click on the line adds an anchor and keeps the shape", async ({ page }) => {
  const { stage, path } = await open(page);
  const length = () => path.evaluate((p: SVGPathElement) => p.getTotalLength());
  const before = await length();
  const spot = await path.evaluate((p: SVGPathElement) => {
    const { x, y } = p.getPointAtLength(60);
    return { x, y };
  });
  const at = await whereIs(path, spot.x, spot.y);
  await page.mouse.dblclick(at.x, at.y);
  await expect(stage.locator('[data-hit="anchor"]')).toHaveCount(5);
  expect(Math.abs((await length()) - before)).toBeLessThan(0.3);
});

test("deleting: key, alt + click, handle", async ({ page }) => {
  const { d, anchor, handle } = await open(page);
  await anchor(1).click();
  await handle(1, "in").click();
  await page.keyboard.press("Delete");
  expect(await d()).toMatch(/^M20 100 C20 40 100 100 100 100 [SC]/);
  await anchor(3).click();
  await page.keyboard.press("Backspace");
  expect(await d()).not.toContain("L260");
  await anchor(0).click({ modifiers: ["Alt"] });
  expect(await d()).toMatch(/^M100 100 /);
  expectNoProblems(page);
});

test("alt + drag: one handle alone, missing handle pulled out", async ({ page }) => {
  const { anchor, handle, at } = await open(page);
  await anchor(1).click();
  await page.keyboard.down("Alt");
  await drag(page, await at(80, 40), await at(60, 100));
  await page.keyboard.up("Alt");
  await expect(anchor(1)).toHaveAttribute("data-type", "corner");
  expect(gap(await centreOf(handle(1, "out")), await at(120, 160))).toBeLessThan(0.7);
  await page.keyboard.down("Alt");
  await drag(page, await at(200, 100), await at(230, 130));
  await page.keyboard.up("Alt");
  expect(gap(await centreOf(handle(2, "out")), await at(230, 130))).toBeLessThan(0.7);
});

test("shift + click selects more, arrows move all, shift + arrows further", async ({ page }) => {
  const { d, anchor } = await open(page);
  await anchor(2).click();
  await anchor(3).click({ modifiers: ["Shift"] });
  await expect(page.getByTestId("info")).toHaveText("2 points · mixed".replace("mixed", "corner"));
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Shift+ArrowDown");
  expect(await d()).toBe("M20 100 C20 40 80 40 100 100 S181 170 201 110 L261 70");
});

test("shift + drag snaps to 45 degrees", async ({ page }) => {
  const { path, at } = await open(page);
  await drag(page, await at(260, 60), await at(290, 65), ["Shift"]);
  const n = ((await path.getAttribute("d")) as string).match(/L([\d.]+) ([\d.]+)/) as string[];
  expect(Number(n[2])).toBeCloseTo(60, 0);
});

test("keys don't work without focus on the canvas", async ({ page }) => {
  const { d, anchor } = await open(page);
  await anchor(1).click();
  await page.getByTestId("header-dashboard").focus();
  await page.keyboard.press("Delete");
  expect(await d()).toBe(WAVE);
});

test("arc: dragged end stays an arc, conversion gives handles", async ({ page }) => {
  const { d, at, anchor } = await open(page, "tab");
  await drag(page, await at(170, 150), await at(160, 150));
  expect(await d()).toBe("M40 40 h160 v80 a30 30 0 0 1 -40 30 H40 z");
  await anchor(3).click();
  await page.getByTestId("arc").click();
  expect(await d()).not.toMatch(/a/i);
  await page.getByTestId("close").click();
  expect(await d()).not.toMatch(/z/i);
});

test("reference lists every function of the lib", async ({ page }) => {
  await openPage(page, "/bezier.html");
  await page.getByTestId("reference").click();
  await expect(page.getByTestId("vocabulary")).toBeVisible();
  await page.getByTestId("tab-api").click();
  const names = await page.getByTestId("api").locator("td:first-child").allTextContents();
  const exported = await page.evaluate(() => (window as any).exportedByLib);
  expect(names.sort()).toEqual(exported.sort());
});

for (const mode of ["naive", "fixed"] as const) {
  const works = mode === "fixed";

  const card = async (page: Page, id: string) => {
    await openPage(page, "/bezier.html");
    await page.getByTestId(`${mode}-${id}`).click();
    const stage = page.getByTestId(`stage-${id}`);
    await stage.scrollIntoViewIfNeeded();
    return stage;
  };

  test(`B1 ${mode}: line ${works ? "stays smooth" : "breaks"} at the anchor`, async ({ page }) => {
    const stage = await card(page, "B1");
    await stage.getByTestId("edit").click();
    const n = ((await stage.getByTestId("path").getAttribute("d")) as string)
      .match(/-?[\d.]+/g)
      ?.map(Number) as number[];
    // M10 30 C .. in 35 30 C out
    const angle = (x: number, y: number) => (Math.atan2(y - 30, x - 35) * 180) / Math.PI;
    const bend = Math.abs(Math.abs(angle(n[4], n[5]) - angle(n[8], n[9])) - 180);
    expect(bend < 2, `${bend}°`).toBe(works);
  });

  test(`B2 ${mode}: new point ${works ? "keeps" : "changes"} the shape`, async ({ page }) => {
    const stage = await card(page, "B2");
    await stage.getByTestId("edit").click();
    const lengths = await stage
      .locator("path")
      .evaluateAll((list) => list.map((p) => (p as SVGPathElement).getTotalLength()));
    expect(Math.abs(lengths[0] - lengths[1]) < 0.1).toBe(works);
  });

  test(`B3 ${mode}: rounded numbers ${works ? "are still symmetric" : "are a corner"}`, async ({ page }) => {
    const stage = await card(page, "B3");
    await expect(stage.getByTestId("anchor-0-1")).toHaveAttribute("data-type", works ? "symmetric" : "corner");
  });

  test(`B4 ${mode}: shaky click ${works ? "only selects" : "moves the point"}`, async ({ page }) => {
    const stage = await card(page, "B4");
    const before = await stage.getByTestId("path").getAttribute("d");
    const at = await whereIs(stage.getByTestId("path"), 60, 20);
    await drag(page, at, { x: at.x + 2, y: at.y + 1 });
    expect((await stage.getByTestId("path").getAttribute("d")) === before).toBe(works);
  });
}
