/**
 * E2E of problems.html: label of the tab, list, going to the place of an error.
 *
 * Run only this file (add HEADLESS=true in front to run without a window):
 *   ./node_modules/.bin/playwright test problems.e2e.ts
 */
import { expect, test } from "@playwright/test";
import { openPage, smoke } from "./e2e.helpers.ts";

test("smoke", ({ page }) => smoke(page, "problems"));

test("warning, error, nothing: the label tells the worst of them", async ({ page }) => {
  await openPage(page, "/problems.html");
  const label = page.getByTestId("label");
  const input = page.getByTestId("input");
  await expect(label).toHaveAttribute("data-state", "warning");
  const text = await input.inputValue();
  await input.fill(text.replace("</g>", ""));
  await expect(label).toHaveAttribute("data-state", "error");
  await expect(label.locator("svg")).toHaveCount(1);
  await page.getByTestId("problem").first().click();
  const [line, focused] = await input.evaluate((e: HTMLTextAreaElement) => [
    e.value.slice(0, e.selectionStart).split("\n").length,
    document.activeElement === e,
  ]);
  expect([line, focused]).toEqual([5, true]);
  await input.fill(text.replace(' onclick="x()"', ""));
  await expect(label).toHaveAttribute("data-state", "none");
  await expect(label).toHaveText("Problems");
});

for (const mode of ["naive", "fixed"] as const) {
  test(`P1 ${mode}: repaired error ${mode === "fixed" ? "disappears" : "stays"}`, async ({ page }) => {
    await openPage(page, "/problems.html");
    await page.getByTestId(`${mode}-P1`).click();
    const stage = page.getByTestId("stage-P1");
    await stage.getByTestId("break").click();
    await stage.getByTestId("break").click();
    await stage.getByTestId("repair").click();
    await expect(stage.getByTestId("problem")).toHaveCount(mode === "fixed" ? 0 : 2);
  });
}
