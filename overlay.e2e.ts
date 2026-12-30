/**
 * E2E of overlay.html: errors O1 - O9 measured in the naive and in the fixed mode, and the question from the plan:
 * do getScreenCTM and hit testing work the same inside of a shadow root.
 *
 * Run only this file (add HEADLESS=true in front to run without a window):
 *   ./node_modules/.bin/playwright test overlay.e2e.ts
 */
import { expect, test, type Locator, type Page } from "@playwright/test";
import { centreOf, drag, expectNoProblems, gap, openPage, smoke, whereIs } from "./e2e.helpers.ts";

const TOLERANCE = 0.5;

test("smoke", ({ page }) => smoke(page, "overlay"));

async function openCard(page: Page, id: string, mode: string): Promise<Locator> {
  await openPage(page, "/overlay.html");
  await page.getByTestId(`${mode}-${id}`).click();
  const stage = page.getByTestId(`stage-${id}`);
  await stage.scrollIntoViewIfNeeded();
  await expect(stage.getByTestId("anchor-1")).toHaveCount(1);
  return stage;
}

async function realEnd(stage: Locator, index = 1) {
  const line = stage.getByTestId("line");
  const n = ((await line.getAttribute("d")) as string).match(/-?[\d.]+/g)?.map(Number) as number[];
  return whereIs(line, n[index * 2], n[index * 2 + 1]);
}

/** the visible part of a handle: in the naive mode the dot itself */
const mark = (stage: Locator, i = 1): Locator =>
  stage.locator(`[data-testid="anchor-${i}"] .mark, circle.editor-dot[data-testid="anchor-${i}"]`);

for (const mode of ["naive", "fixed"] as const) {
  const works = mode === "fixed";

  test(`O1 ${mode}: file ${works ? "is clean" : "has dots in it"}`, async ({ page }) => {
    const stage = await openCard(page, "O1", mode);
    await expect(stage.getByTestId("status")).toHaveText(`editor elements in the file: ${works ? 0 : 2}`);
  });

  test(`O2 ${mode}: handles ${works ? "survive" : "don't survive"} an edit of the source`, async ({ page }) => {
    const stage = await openCard(page, "O2", mode);
    await stage.getByTestId("edit-text").click();
    await expect(stage.getByTestId("line")).toHaveAttribute("stroke", "#188038");
    await expect(stage.getByTestId("anchor-1")).toHaveCount(works ? 1 : 0);
  });

  test(`O3 ${mode}: size of a dot ${works ? "is constant" : "follows the zoom"}`, async ({ page }) => {
    const stage = await openCard(page, "O3", mode);
    const width = async () => (await mark(stage, 0).boundingBox())?.width as number;
    const before = await width();
    await stage.getByTestId("zoom-in").click();
    await page.waitForTimeout(50);
    expect(Math.abs((await width()) - before) < TOLERANCE).toBe(works);
  });

  test(`O4 ${mode}: dot is ${works ? "" : "not "}round`, async ({ page }) => {
    const stage = await openCard(page, "O4", mode);
    const box = await mark(stage).boundingBox();
    expect(Math.abs((box?.width as number) - (box?.height as number)) < TOLERANCE).toBe(works);
  });

  test(`O5 ${mode}: covered dot ${works ? "can" : "can't"} be reached`, async ({ page }) => {
    const stage = await openCard(page, "O5", mode);
    const at = await realEnd(stage);
    const hit = await page.evaluate(({ x, y }) => {
      let element = document.elementFromPoint(x, y);
      while (element?.shadowRoot?.elementFromPoint(x, y)) {
        element = element.shadowRoot.elementFromPoint(x, y);
      }
      return element?.closest("[data-testid]")?.getAttribute("data-testid");
    }, at);
    expect(hit).toBe(works ? "anchor-1" : "cover");
  });

  test(`O6 ${mode}: dots ${works ? "keep their color" : "are repainted by the document"}`, async ({ page }) => {
    const stage = await openCard(page, "O6", mode);
    const fill = await mark(stage).evaluate((element) => getComputedStyle(element).fill);
    expect(fill).toBe(works ? "rgb(255, 255, 255)" : "rgb(217, 48, 37)");
  });

  test(`O7 ${mode}: drag ${works ? "survives" : "doesn't survive"} leaving the canvas`, async ({ page }) => {
    const stage = await openCard(page, "O7", mode);
    const from = await realEnd(stage);
    const box = await stage.boundingBox();
    const to = { x: from.x - 40, y: from.y + 20 };
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + 10, from.y, { steps: 2 });
    await page.mouse.move(from.x, (box?.y as number) - 30, { steps: 4 });
    await page.mouse.move(to.x, to.y, { steps: 4 });
    await page.mouse.up();
    expect(gap(await realEnd(stage), to) < TOLERANCE).toBe(works);
    // released: nothing follows the mouse any more
    const end = await realEnd(stage);
    await page.mouse.move(to.x + 30, to.y + 5);
    expect(gap(await realEnd(stage), end)).toBeLessThan(0.01);
  });

  test(`O8 ${mode}: 5px from the centre ${works ? "is enough" : "is too far"}`, async ({ page }) => {
    const stage = await openCard(page, "O8", mode);
    const from = await realEnd(stage);
    await drag(page, { x: from.x + 5.3, y: from.y }, { x: from.x + 40, y: from.y });
    expect(gap(await realEnd(stage), from) > 20).toBe(works);
    if (works) {
      const again = await realEnd(stage);
      await drag(page, { x: again.x, y: again.y + 8.5 }, { x: again.x, y: again.y + 40 });
      expect(gap(await realEnd(stage), again)).toBeLessThan(0.01);
    }
  });

  test(`O9 ${mode}: dots ${works ? "follow" : "don't follow"} the zoom`, async ({ page }) => {
    const stage = await openCard(page, "O9", mode);
    await stage.getByTestId("zoom-out").click();
    await page.waitForTimeout(50);
    expect(gap(await centreOf(mark(stage)), await realEnd(stage)) < TOLERANCE).toBe(works);
  });
}

test("O9: no drift after resize and scroll", async ({ page }) => {
  const stage = await openCard(page, "O9", "fixed");
  await page.setViewportSize({ width: 900, height: 600 });
  await stage.scrollIntoViewIfNeeded();
  await page.mouse.wheel(0, 40);
  await page.waitForTimeout(100);
  for (const i of [0, 1]) {
    expect(gap(await centreOf(mark(stage, i)), await realEnd(stage, i))).toBeLessThan(TOLERANCE);
  }
});

test("shadow DOM changes nothing in coordinates and hit testing", async ({ page }) => {
  await openPage(page, "/overlay.html");
  const result = await page.evaluate(() => {
    const markup = `<svg viewBox="0 0 60 40" style="width: 300px; height: 200px; display: block"><g transform="translate(20 5) rotate(20) scale(2 1)">
      <rect id="a" x="0" y="0" width="10" height="10"/></g></svg>`;
    return [false, true].map((shadow) => {
      const box = document.createElement("div");
      box.style.cssText = "position: fixed; left: 40px; top: 30px; width: 300px; height: 200px; z-index: 10";
      document.body.append(box);
      const root = shadow ? box.attachShadow({ mode: "open" }) : box;
      root.innerHTML = markup;
      const rect = root.querySelector("#a") as SVGRectElement;
      const { a, b, c, d, e, f } = rect.getScreenCTM() as DOMMatrix;
      const area = rect.getBoundingClientRect();
      const scope = (shadow ? root : document) as DocumentOrShadowRoot;
      const hit = scope.elementFromPoint(area.x + area.width / 2, area.y + area.height / 2)?.id;
      box.remove();
      return { matrix: [a, b, c, d, e, f], hit };
    });
  });
  expect(result[1]).toEqual(result[0]);
  expect(result[0].hit).toBe("a");
  expectNoProblems(page);
});
