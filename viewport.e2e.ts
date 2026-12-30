/**
 * E2E of viewport.html: frame of files declaring it in different ways, and the separation of document and view.
 *
 * Run only this file (add HEADLESS=true in front to run without a window):
 *   ./node_modules/.bin/playwright test viewport.e2e.ts
 */
import { expect, test, type Page } from "@playwright/test";
import { drag, expectNoProblems, gap, openPage, smoke, whereIs } from "./e2e.helpers.ts";

test("smoke", ({ page }) => smoke(page, "viewport"));

for (const mode of ["naive", "fixed"] as const) {
  for (const id of ["V1", "V2", "V3", "V4", "V5"]) {
    test(`${id} ${mode}: frame ${mode === "fixed" ? "fits" : "doesn't fit"} the marker`, async ({ page }) => {
      await openPage(page, "/viewport.html");
      await page.getByTestId(`${mode}-${id}`).click();
      const stage = page.getByTestId(`stage-${id}`);
      await expect(stage.getByTestId("frame")).toHaveCount(1);
      // boundingBox() of playwright cuts nothing, but rounds differently for svg: ask the browser directly
      const box = (testid: string) =>
        stage.getByTestId(testid).evaluate((e) => {
          const { x, y, width, height } = e.getBoundingClientRect();
          return [x, y, width, height];
        });
      const [frame, marker] = [await box("frame"), await box("marker")];
      const error = Math.max(...frame.map((n, i) => Math.abs(n - marker[i])));
      expect(error < 1, `${error}px`).toBe(mode === "fixed");
    });
  }
}

test("changing the view never changes the file, changing the document always does", async ({ page }) => {
  await openPage(page, "/viewport.html");
  const file = () =>
    page
      .getByTestId("playground")
      .locator(".area > svg")
      .evaluate((e) => new XMLSerializer().serializeToString(e));
  const before = await file();
  const stage = page.getByTestId("playground");
  await page.getByTestId("view-zoom-in").click();
  await page.getByTestId("view-background").selectOption("dark");
  await page.getByTestId("view-grid").check();
  await page.getByTestId("view-outside").check();
  await page.getByTestId("view-border").uncheck();
  await page.getByTestId("view-currentColor").fill("#ff0000");
  await stage.hover();
  await page.mouse.wheel(30, 40);
  await page.waitForTimeout(50);
  expect(await file()).toBe(before);
  await expect(stage.getByTestId("grid")).toHaveCount(1);
  await expect(stage).toHaveAttribute("data-background", "dark");
  expect(
    await stage
      .locator("circle")
      .first()
      .evaluate((e) => getComputedStyle(e).stroke),
  ).toBe("rgb(255, 0, 0)");

  await page.getByTestId("doc-w").fill("32");
  await page.getByTestId("doc-w").press("Enter");
  expect(await file()).toBe(before.replace("0 0 24 24", "0 0 32 24"));
  await page.getByTestId("doc-size-48").click();
  expect(await file()).toBe(before.replace("0 0 24 24", "0 0 48 48"));
  await page.getByTestId("doc-ratio").selectOption("none");
  expect(await file()).toContain('preserveAspectRatio="none"');
  await page.getByTestId("doc-ratio").selectOption("xMidYMid meet");
  expect(await file()).not.toContain("preserveAspectRatio");
  expectNoProblems(page);
});

test("numbers of the document are dragged: live, whole units, unit of the file and empty size", async ({ page }) => {
  await openPage(page, "/viewport.html");
  const root = page.getByTestId("playground").locator(".area > svg");
  await page.getByTestId("doc-w").scrollIntoViewIfNeeded();
  const pull = async (testid: string, by: number) => {
    const box = await page.getByTestId(testid).boundingBox();
    const { x, y, width, height } = box as NonNullable<typeof box>;
    const at = { x: Math.round(x + width / 2), y: y + height / 2 };
    await page.mouse.move(at.x, at.y);
    await page.mouse.down();
    // 3 pixels tell a drag from a click, they don't count
    await page.mouse.move(at.x + Math.sign(by) * 3, at.y);
    await page.mouse.move(at.x + Math.sign(by) * 3 + by, at.y, { steps: 6 });
  };
  // 24 units: 8 pixels for one
  await pull("doc-w", 48);
  await expect(root).toHaveAttribute("viewBox", "0 0 30 24");
  await page.mouse.up();
  await expect(root).toHaveAttribute("viewBox", "0 0 30 24");
  await page.getByTestId("doc-size-24").click();
  await pull("doc-x", -16);
  await page.mouse.up();
  await expect(root).toHaveAttribute("viewBox", "-2 0 24 24");
  // never 0 or less
  await pull("doc-h", -400);
  await page.mouse.up();
  await expect(root).toHaveAttribute("viewBox", "-2 0 24 1");
  await page.getByTestId("doc-size-24").click();
  await pull("doc-width", 16);
  await page.mouse.up();
  await expect(root).toHaveAttribute("width", "26");
  await root.evaluate((e) => {
    e.setAttribute("width", "50%");
    e.setAttribute("height", "24px");
    (window as any).viewport.refresh();
  });
  await expect(page.locator('label[for="field-doc-height"]')).toHaveText("height, px");
  await pull("doc-height", 80);
  await page.mouse.up();
  await expect(root).toHaveAttribute("height", /^\d+px$/);
  await expect(root).toHaveAttribute("width", "50%");
  // typed fractions are fine, 0 is not
  await page.getByTestId("doc-w").fill("23.5");
  await page.getByTestId("doc-w").press("Enter");
  await expect(root).toHaveAttribute("viewBox", "0 0 23.5 24");
  await expect(page.locator(".viewport-panel :user-invalid")).toHaveCount(0);
  await page.getByTestId("doc-w").fill("0");
  await page.getByTestId("doc-w").press("Enter");
  await expect(root).toHaveAttribute("viewBox", "0 0 23.5 24");
  await expect(page.locator(".viewport-panel [data-error]")).toHaveCount(1);
  expectNoProblems(page);
});

const circle = (page: Page) => page.getByTestId("playground").locator(".area circle").first();

test("zoom keeps the point under the mouse", async ({ page }) => {
  await openPage(page, "/viewport.html");
  await page.getByTestId("playground").scrollIntoViewIfNeeded();
  const centre = await whereIs(circle(page), 12, 12);
  // events of the wheel have positions in whole pixels, a fraction would be multiplied by the zoom
  const at = { x: Math.round(centre.x) + 40, y: Math.round(centre.y) + 30 };
  const local = await circle(page).evaluate((e: SVGCircleElement, p) => {
    const { x, y } = new DOMPoint(p.x, p.y).matrixTransform((e.getScreenCTM() as DOMMatrix).inverse());
    return { x, y };
  }, at);
  const spot = () => whereIs(circle(page), local.x, local.y);
  await page.mouse.move(at.x, at.y);
  await page.keyboard.down("Control");
  for (const step of [-120, -120, 200, -300]) {
    await page.mouse.wheel(0, step);
  }
  await page.keyboard.up("Control");
  await page.waitForTimeout(50);
  expect(gap(await spot(), at)).toBeLessThan(0.5);
  await expect(page.getByTestId("view-zoom")).not.toHaveText("");
  // without ctrl: the drawing moves by the wheel
  await page.mouse.wheel(25, 10);
  await page.waitForTimeout(50);
  const moved = await spot();
  expect(gap(moved, { x: at.x - 25, y: at.y - 10 })).toBeLessThan(0.5);
});

test("frame resized on the canvas: viewBox in whole units, the drawing doesn't move", async ({ page }) => {
  await openPage(page, "/viewport.html");
  const stage = page.getByTestId("playground");
  await stage.scrollIntoViewIfNeeded();
  await expect(stage.getByTestId("frame-se")).toHaveCount(0);
  await page.getByTestId("doc-resize").click();
  const root = stage.locator(".area > svg");
  const before = await whereIs(circle(page), 12, 12);
  const right = await whereIs(circle(page), 24, 12);
  await drag(page, right, await whereIs(circle(page), 29.8, 12));
  await expect(root).toHaveAttribute("viewBox", "0 0 30 24");
  await drag(page, await whereIs(circle(page), 0, 0), await whereIs(circle(page), -2.1, 3.2));
  await expect(root).toHaveAttribute("viewBox", "-2 3 32 21");
  expect(gap(await whereIs(circle(page), 12, 12), before)).toBeLessThan(0.7);
  await expect(root).not.toHaveAttribute("width");
  await page.getByTestId("doc-resize").click();
  await expect(stage.getByTestId("frame-se")).toHaveCount(0);
  expectNoProblems(page);
});

test("frame which had to be estimated can be written", async ({ page }) => {
  await openPage(page, "/viewport.html");
  await page.getByTestId("doc-fit").click();
  const label = page.getByTestId("playground").getByTestId("frame-label");
  await expect(label).toContainText("from viewBox");
  await expect(page.getByTestId("doc-write")).toBeHidden();
});
