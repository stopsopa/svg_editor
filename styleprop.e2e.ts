/**
 * E2E of styleprop.html: source of a value and where a new one is written.
 *
 * Run only this file (add HEADLESS=true in front to run without a window):
 *   ./node_modules/.bin/playwright test styleprop.e2e.ts
 */
import { expect, test, type Locator, type Page } from "@playwright/test";
import { colorAt, galleryTests, inside, openTool, smoke, whereIs } from "./e2e.helpers.ts";

test("smoke", ({ page }) => smoke(page, "styleprop"));

test("panel tells the color and where it comes from, writing changes only this element", async ({ page }) => {
  const { at, click, file, el } = await openTool(page, "styleprop");
  const expected = {
    attribute: ["red", "own", 'fill="#188038"'],
    inline: ["red", "own", "fill: rgb(24, 128, 56)"],
    rule: ["red", "from rule .warn (1 element)", "fill: rgb(24, 128, 56)"],
    inherited: ["red", "inherited from <g#parent>", 'fill="#188038"'],
    current: ["currentColor", "own", 'fill="#188038"'],
  };
  for (const [id, [value, source, written]] of Object.entries(expected)) {
    const box = await el(id).evaluate((e) => [Number(e.getAttribute("x")) + 9, 19]);
    const spot = await at(id, box[0], box[1]);
    if (id === "inherited") {
      await page.mouse.dblclick(spot.x, spot.y);
    } else {
      await click(spot);
    }
    await expect(page.getByTestId("text-fill"), id).toHaveValue(value);
    await expect(page.getByTestId("source-fill"), id).toHaveText(source);
    const others = (await file()).replace(/<rect[^>]*>/g, (tag) => (tag.includes(`id="${id}"`) ? "" : tag));
    await page.getByTestId("text-fill").fill("#188038");
    await page.getByTestId("text-fill").press("Enter");
    expect(await colorAt(page, spot), id).toBe("24,128,56");
    expect(await file()).toContain(written);
    expect(
      (await file()).replace(/<rect[^>]*>/g, (tag) => (tag.includes(`id="${id}"`) ? "" : tag)),
      id,
    ).toBe(others);
    await page.keyboard.press("Escape");
    await click(await at("attribute", 2, 38));
  }
});

test("reset brings back the value of the group", async ({ page }) => {
  const { at, el } = await openTool(page, "styleprop");
  const spot = await at("inherited", 85, 19);
  await page.mouse.dblclick(spot.x, spot.y);
  await page.getByTestId("text-fill").fill("blue");
  await page.getByTestId("text-fill").press("Enter");
  await expect(el("inherited")).toHaveAttribute("fill", "blue");
  await page.getByTestId("reset-fill").click();
  await expect(el("inherited")).not.toHaveAttribute("fill");
  await expect(page.getByTestId("source-fill")).toHaveText("inherited from <g#parent>");
});

const middle = async (page: Page, stage: Locator, id: string, x: number) =>
  colorAt(page, await whereIs(inside(stage, `#${id}`), x, 30));

galleryTests("styleprop", {
  S1: {
    title: "panel says red",
    check: async (_, stage) => (await stage.getByTestId("said").textContent()) === "panel: #d93025",
  },
  S2: { title: "square is green", check: async (page, stage) => (await middle(page, stage, "x", 50)) === "24,128,56" },
  S3: {
    title: "only the left one is green",
    check: async (page, stage) =>
      (await middle(page, stage, "x", 28)) === "24,128,56" && (await middle(page, stage, "y", 71)) === "217,48,37",
  },
  S4: {
    title: "currentColor is kept",
    check: async (_, stage) => (await inside(stage, "#x").getAttribute("fill")) === "currentColor",
  },
  S5: {
    title: "all four colors found",
    check: async (_, stage) =>
      ["#188038", "#a142f4", "#1a73e8", "#f9ab00"].every(async (c) =>
        (await stage.getByTestId("said").textContent())?.includes(c),
      ) && ((await stage.getByTestId("said").textContent()) as string).split(" ").length === 5,
  },
  S6: {
    title: "notation is kept",
    check: async (_, stage) => (await inside(stage, "#x").getAttribute("fill")) === "tomato",
  },
});
