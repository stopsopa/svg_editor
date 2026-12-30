/**
 * E2E of pathdata.html. Rules of rewriting are covered by pathdata.lib.test.ts, here: the page tells the truth.
 *
 * Run only this file (add HEADLESS=true in front to run without a window):
 *   ./node_modules/.bin/playwright test pathdata.e2e.ts
 */
import { expect, test, type Page } from "@playwright/test";
import { drag, expectNoProblems, openPage, smoke, whereIs } from "./e2e.helpers.ts";

test("smoke", ({ page }) => smoke(page, "pathdata"));

const TAB = "M10 10 h80 v30 a10 10 0 0 1 -10 10 H10 z";

const playground = (page: Page) => page.getByTestId("playground").getByTestId("path");

test("dragging one corner changes two pieces of the text", async ({ page }) => {
  await openPage(page, "/pathdata.html");
  const path = playground(page);
  await path.scrollIntoViewIfNeeded();
  await drag(page, await whereIs(path, 90, 10), await whereIs(path, 95, 10));
  await expect(path).toHaveAttribute("d", "M10 10 h85 l-5 30 a10 10 0 0 1 -10 10 H10 z");
  await expect(page.getByTestId("kept").locator(".changed")).toHaveText(["h85", "l-5 30"]);
  expect(await page.getByTestId("normalised").locator(".changed").count()).toBeGreaterThan(4);
  await expect(page.getByTestId("log")).toHaveText("kept h · v → l");
  expectNoProblems(page);
});

test("typing a path, also a broken one", async ({ page }) => {
  await openPage(page, "/pathdata.html");
  await page.getByTestId("source").fill("M10 10 L");
  await expect(page.getByTestId("source-error")).toContainText("expected number at position 8");
  await expect(playground(page)).toHaveAttribute("d", TAB);
  await page.getByTestId("source").fill("M10 10 L50 40");
  await expect(playground(page)).toHaveAttribute("d", "M10 10 L50 40");
  await expect(page.getByTestId("anchor-0-1")).toBeVisible();
});

test("hovering a piece of the text highlights the segment", async ({ page }) => {
  await openPage(page, "/pathdata.html");
  await page.getByTestId("kept").locator('[data-segment="3"]').hover();
  await expect(page.getByTestId("highlight")).toHaveCount(1);
});

for (const mode of ["naive", "fixed"] as const) {
  const works = mode === "fixed";

  const result = async (page: Page, id: string) => {
    await openPage(page, "/pathdata.html");
    await page.getByTestId(`${mode}-${id}`).click();
    const stage = page.getByTestId(`stage-${id}`);
    const before = (await stage.getByTestId("path").getAttribute("d")) as string;
    await stage.getByTestId("edit").click();
    return { stage, before, after: (await stage.getByTestId("path").getAttribute("d")) as string };
  };

  /** biggest distance of the drawn line from the expected one, measured by the browser */
  const deviation = (stage: ReturnType<Page["getByTestId"]>) =>
    stage.evaluate((element) => {
      const [expected, real] = [...element.querySelectorAll("path")] as SVGPathElement[];
      const [a, b] = [expected.getTotalLength(), real.getTotalLength()];
      return Math.max(
        ...Array.from({ length: 101 }, (_, i) => {
          const p = expected.getPointAtLength((a * i) / 100);
          const q = real.getPointAtLength((b * i) / 100);
          return Math.hypot(p.x - q.x, p.y - q.y);
        }),
      );
    });

  test(`R1 ${mode}: ${works ? "two pieces" : "everything"} changed`, async ({ page }) => {
    const { stage } = await result(page, "R1");
    expect((await stage.locator(".changed").count()) === 2).toBe(works);
    expect(await deviation(stage)).toBeLessThan(0.05); // the shape is right in both
  });

  test(`R2 ${mode}: arc is ${works ? "kept" : "lost"}`, async ({ page }) => {
    const { after } = await result(page, "R2");
    expect(/A20 20/.test(after)).toBe(works);
  });

  for (const id of ["R3", "R4"]) {
    test(`${id} ${mode}: rest of the shape ${works ? "stays" : "moves"}`, async ({ page }) => {
      const { stage } = await result(page, id);
      expect((await deviation(stage)) < 0.1).toBe(works);
    });
  }
}
