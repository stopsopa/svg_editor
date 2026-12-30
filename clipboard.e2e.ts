/**
 * E2E of clipboard.html: copying with the real clipboard.
 *
 * Run only this file (add HEADLESS=true in front to run without a window):
 *   ./node_modules/.bin/playwright test clipboard.e2e.ts
 */
import { expect, test, type Page } from "@playwright/test";
import { colorAt, galleryTests, inside, openTool, smoke, whereIs } from "./e2e.helpers.ts";

test("smoke", ({ page }) => smoke(page, "clipboard"));

test("copy and paste: gradient is shared, a foreign drawing brings its own", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const { canvas, at, click, file } = await openTool(page, "clipboard");
  await click(await at("a", 28, 30));
  await page.keyboard.press("ControlOrMeta+c");
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toContain('id="sun"');
  expect(copied).not.toContain('id="b"');
  await page.keyboard.press("ControlOrMeta+v");
  await expect(canvas.locator(".area circle")).toHaveCount(2);
  await expect(canvas.locator(".area radialGradient")).toHaveCount(1);

  const foreign = copied.replace("#f9ab00", "#188038").replace("<circle", '<circle onclick="alert(1)"');
  await page.evaluate((text) => navigator.clipboard.writeText(text), foreign);
  await page.keyboard.press("ControlOrMeta+v");
  await expect(canvas.locator(".area circle")).toHaveCount(3);
  expect(await file()).toContain('id="sun-2"');
  expect(await file()).toContain('fill="url(#sun-2)"');
  expect(await file()).not.toContain("onclick");
  await page.getByTestId("undo").click();
  await expect(canvas.locator(".area circle")).toHaveCount(2);
});

test("text which isn't a drawing is ignored", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const { at, click, file } = await openTool(page, "clipboard");
  await click(await at("b", 70, 30));
  const before = await file();
  await page.evaluate(() => navigator.clipboard.writeText("hello <b>world</b>"));
  await page.keyboard.press("ControlOrMeta+v");
  expect(await file()).toBe(before);
});

const paste = async (page: Page, text: string) => {
  await page.evaluate((t) => navigator.clipboard.writeText(t), text);
  await page.keyboard.press("ControlOrMeta+v");
};

test("drawing from outside: added with its look, or instead of the document, one undo for both", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const { canvas, at, click, file } = await openTool(page, "clipboard");
  await click(await at("b", 70, 30));
  const before = await file();
  // own copy: no question
  await page.keyboard.press("ControlOrMeta+c");
  await page.keyboard.press("ControlOrMeta+v");
  await expect(canvas.locator(".area rect")).toHaveCount(2);
  const replace = page.getByRole("button", { name: "Replace the document" });
  await expect(replace).toHaveCount(0);
  await page.keyboard.press("ControlOrMeta+z");
  expect(await file()).toBe(before);

  const icon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="#188038"><path id="i" d="M3 3h18v18"/></svg>`;
  await paste(page, icon);
  await expect(canvas.locator('.area g[fill="none"][stroke="#188038"] > #i')).toHaveCount(1);
  await expect(canvas.locator(".area #b")).toHaveCount(1);
  await replace.click();
  expect(await file()).toBe(icon);
  await page.getByTestId("undo").click();
  expect(await file()).toBe(before);
});

test("elements without <svg> around them", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const { canvas, at, click } = await openTool(page, "clipboard");
  await click(await at("b", 70, 30));
  await paste(page, `<path id="one" d="M1 1h5" stroke="red"/><path id="two" d="M1 9h5" onclick="alert(1)"/>`);
  await expect(canvas.locator(".area > svg > svg > path, .area > svg > path")).toHaveCount(2);
  await expect(canvas.locator(".area [onclick]")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Replace the document" })).toHaveCount(0);
});

galleryTests("clipboard", {
  C1: {
    title: "copy is green on its edge",
    check: async (page, stage) =>
      (await colorAt(page, await whereIs(inside(stage, "g").nth(1).locator("circle"), 28, 46.8))).startsWith("2") ===
        false &&
      /^(2[0-9]|3[0-9]|4[0-9]),1[23]\d,/.test(
        await colorAt(page, await whereIs(inside(stage, "g").nth(1).locator("circle"), 28, 47.6)),
      ),
  },
  C2: {
    title: "gradient went with the circle",
    check: async (_, stage) => (await inside(stage, "radialGradient").count()) === 1,
  },
  C3: {
    title: "icon is not filled",
    check: async (page, stage) => (await colorAt(page, await whereIs(inside(stage, "#icon"), 55, 35))) !== "0,0,0",
  },
});
