/**
 * E2E of coords.html. Everything is measured in pixels against an independent oracle (whereIs in e2e.helpers.ts),
 * and the same measurement has to fail in the naive mode of the gallery: this proves the tests can see each error.
 *
 * Run only this file (add HEADLESS=true in front to run without a window):
 *   ./node_modules/.bin/playwright test coords.e2e.ts
 * One test by title:
 *   ./node_modules/.bin/playwright test coords.e2e.ts -g "E5"
 */
import { expect, test, type Locator, type Page } from "@playwright/test";
import { centreOf, drag, expectNoProblems, gap, openPage, smoke, whereIs } from "./e2e.helpers.ts";

const TOLERANCE = 0.5;

const modes = ["naive", "fixed"] as const;

test("smoke", ({ page }) => smoke(page, "coords"));

async function points(root: Locator): Promise<number[]> {
  const d = await root.getByTestId("line").getAttribute("d");
  return (d as string).match(/-?[\d.]+(e-?\d+)?|NaN|Infinity/g)?.map(Number) as number[];
}

/** where the end of the line really is */
async function realEnd(root: Locator, index: number) {
  const n = await points(root);
  return whereIs(root.getByTestId("line"), n[index * 2], n[index * 2 + 1]);
}

async function openCard(page: Page, id: string, mode: string): Promise<Locator> {
  await openPage(page, "/coords.html");
  await page.getByTestId(`${mode}-${id}`).click();
  const stage = page.getByTestId(`stage-${id}`);
  await stage.scrollIntoViewIfNeeded();
  await expect(stage).toHaveAttribute("data-mode", mode);
  return stage;
}

const fixtures: Record<string, object> = {
  plain: {},
  translate: { transform: "translate(100 50)" },
  scale: { transform: "scale(3)" },
  "uneven scale": { transform: "translate(20 20) scale(5 1.5)" },
  rotate: { transform: "translate(200 100) rotate(130)" },
  skew: { transform: "translate(40 40) skewX(40) scale(2)" },
  flipped: { transform: "translate(300 200) scale(-2 -1)" },
  "own transform of the path": { transform: "translate(100 60)", own: "rotate(30) scale(2)" },
  "small viewBox": { viewBox: "0 0 60 40" },
  "viewBox not from zero": { viewBox: "-50 -20 200 130" },
  "preserveAspectRatio none": { viewBox: "0 0 100 200", preserveAspectRatio: "none" },
  "preserveAspectRatio slice": {
    viewBox: "0 0 100 100",
    preserveAspectRatio: "xMidYMid slice",
    transform: "translate(0 40)",
  },
};

for (const [name, options] of Object.entries(fixtures)) {
  test(`dots sit on the line and follow the mouse: ${name}`, async ({ page }) => {
    await openPage(page, "/coords.html");
    // scrolled page: client and page coordinates differ
    await page.getByTestId("playground").evaluate((stage, given) => {
      stage.scrollIntoView();
      (window as any).mountLine(stage, given);
    }, options);
    const stage = page.getByTestId("playground");
    for (const i of [0, 1]) {
      expect(gap(await centreOf(stage.getByTestId(`dot-${i}`)), await realEnd(stage, i))).toBeLessThan(TOLERANCE);
    }
    const from = await realEnd(stage, 1);
    const to = { x: from.x + 37, y: from.y + 23 };
    await drag(page, from, to);
    expect(gap(await realEnd(stage, 1), to)).toBeLessThan(TOLERANCE);
    expect(gap(await centreOf(stage.getByTestId("dot-1")), to)).toBeLessThan(TOLERANCE);
    expectNoProblems(page);
  });
}

for (const mode of modes) {
  const works = mode === "fixed";

  test(`E1 ${mode}: dots are ${works ? "" : "not "}on the line`, async ({ page }) => {
    const stage = await openCard(page, "E1", mode);
    const error = gap(await centreOf(stage.getByTestId("dot-0")), await realEnd(stage, 0));
    expect(error < TOLERANCE, `${error}px`).toBe(works);
  });

  for (const id of ["E2", "E3"]) {
    test(`${id} ${mode}: the point ${works ? "follows" : "leaves"} the mouse`, async ({ page }) => {
      const stage = await openCard(page, id, mode);
      const from = await realEnd(stage, 1);
      const to = { x: from.x + 30, y: from.y };
      await drag(page, from, to);
      const error = gap(await realEnd(stage, 1), to);
      expect(error < TOLERANCE, `${error}px`).toBe(works);
    });
  }

  test(`E4 ${mode}: click on a dot ${works ? "selects" : "misses"} it`, async ({ page }) => {
    const stage = await openCard(page, "E4", mode);
    const at = await realEnd(stage, 0);
    await page.mouse.click(at.x, at.y);
    await expect(stage.locator(".dot.selected")).toHaveCount(works ? 1 : 0);
  });

  test(`E5 ${mode}: snapped angle is ${works ? "" : "not "}a multiple of 45° on the screen`, async ({ page }) => {
    const stage = await openCard(page, "E5", mode);
    const from = await realEnd(stage, 1);
    const start = await realEnd(stage, 0);
    await drag(page, from, { x: start.x + 200, y: start.y + 50 }, ["Shift"]);
    const end = await realEnd(stage, 1);
    const angle = (Math.atan2(end.y - start.y, end.x - start.x) * 180) / Math.PI;
    const off = Math.abs(angle - Math.round(angle / 45) * 45);
    expect(off < 0.5, `${angle}°`).toBe(works);
  });

  test(`E6 ${mode}: d ${works ? "stays valid" : "gets broken"}`, async ({ page }) => {
    const stage = await openCard(page, "E6", mode);
    // everything collapsed to translate(200 120) of the svg
    const at = await stage.locator("svg").evaluate((svg: SVGSVGElement) => {
      const m = svg.getScreenCTM() as DOMMatrix;
      return { x: m.a * 200 + m.e, y: m.d * 120 + m.f };
    });
    await drag(page, at, { x: at.x + 20, y: at.y });
    expect((await points(stage)).every(Number.isFinite)).toBe(works);
    await expect(stage.locator(".dot:visible")).toHaveCount(works ? 0 : 2);
  });

  test(`E7 ${mode}: numbers in d are ${works ? "short" : "long"}`, async ({ page }) => {
    const stage = await openCard(page, "E7", mode);
    const from = await realEnd(stage, 1);
    await drag(page, from, { x: from.x + 31, y: from.y + 17 });
    const d = (await stage.getByTestId("line").getAttribute("d")) as string;
    expect(!/\.\d{4,}/.test(d), d).toBe(works);
  });

  test(`E8 ${mode}: ${works ? "no " : ""}dots for a path in defs`, async ({ page }) => {
    const stage = await openCard(page, "E8", mode);
    await expect(stage.locator(".dot:visible")).toHaveCount(works ? 0 : 2);
  });
}

test("every animation plays and closes", async ({ page }) => {
  await openPage(page, "/coords.html");
  for (const id of ["E1", "E2", "E3", "E4", "E5", "E6", "E7", "E8"]) {
    await page.getByTestId(`demo-${id}`).click();
    await expect(page.getByTestId("demo-svg").locator("path, circle")).not.toHaveCount(0);
    await expect(page.getByTestId("demo-code")).not.toBeEmpty();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("demo-modal")).toHaveCount(0);
  }
  expectNoProblems(page);
});
