/**
 * E2E of shortcuts.html: every entry of the list works in its context and nowhere else.
 *
 * Run only this file (add HEADLESS=true in front to run without a window):
 *   ./node_modules/.bin/playwright test shortcuts.e2e.ts
 */
import fs from "node:fs";
import { expect, test } from "@playwright/test";
import { galleryTests, openPage, openTool, smoke } from "./e2e.helpers.ts";

test("smoke", ({ page }) => smoke(page, "shortcuts"));

test("help has a row for every entry, active tool goes first", async ({ page }) => {
  await openTool(page, "shortcuts");
  const ids: string[] = await page.evaluate(() => (window as any).editor.shortcuts.list().map((s: any) => s.id));
  for (const id of ids) {
    await expect(page.getByTestId(`shortcut-${id}`)).toHaveCount(1);
  }
  await page.getByTestId("canvas").focus();
  await page.keyboard.press("p");
  const sections = page.getByTestId("side").locator("section.active");
  await expect(sections.last()).toHaveAttribute("data-context", "draw");
});

test("every entry with keys runs in its context, never in a field with text", async ({ page }) => {
  const { canvas } = await openTool(page, "shortcuts");
  const entries: { id: string; keys: string[]; context: string }[] = await page.evaluate(() => {
    const { editor } = window as any;
    const log: string[] = ((window as any).log = []);
    return editor.shortcuts
      .list()
      .filter((s: any) => s.run)
      .map((s: any) => {
        // only recorded: running all of them would destroy the document
        s.run = () => log.push(s.id);
        return { id: s.id, keys: s.keys, context: s.context };
      });
  });
  expect(entries.length).toBeGreaterThan(25);
  const tool: Record<string, string> = {
    select: "select",
    node: "node",
    draw: "pen",
    canvas: "select",
    everywhere: "select",
  };
  const press = async (keys: string) => {
    await page.evaluate(() => ((window as any).log.length = 0));
    await page.keyboard.press(keys.replace("Mod", "ControlOrMeta"));
    return page.evaluate(() => [...(window as any).log]);
  };
  for (const { id, keys, context } of entries) {
    await page.evaluate((t) => (window as any).editor.setTool(t), tool[context]);
    await canvas.focus();
    for (const key of keys) {
      expect(await press(key), `${id} ${key}`).toEqual([id]);
    }
  }
  await page.getByTestId("name").focus();
  for (const { id, keys, context } of entries) {
    expect(await press(keys[0]), id).toEqual(context === "everywhere" ? [id] : []);
    await page.getByTestId("name").focus();
  }
});

test("keys from config.json: changed, switched off, unknown ones reported", async ({ page }) => {
  await page.route("**/config.json", async (route) => {
    const response = await route.fetch();
    const config = await response.json();
    Object.assign(config.shortcuts, { "tool-pen": ["K"], "tool-rect": [], nonsense: ["Q"] });
    await route.fulfill({ response, json: config });
  });
  await openPage(page, "/index.html");
  const canvas = page.getByTestId("canvas");
  await page.keyboard.press("r");
  await page.keyboard.press("p");
  await expect(canvas).toHaveAttribute("data-tool", "select");
  await page.keyboard.press("k");
  await expect(canvas).toHaveAttribute("data-tool", "pen");
  await page.getByTestId("tab-shortcuts").click();
  await expect(page.getByTestId("shortcut-tool-pen").locator("kbd")).toHaveText("K");
  await expect(page.getByTestId("shortcut-tool-rect").locator("kbd")).toHaveCount(0);
  await page.getByTestId("tab-problems").click();
  await expect(page.getByTestId("problem")).toContainText('there is no shortcut "nonsense"');
});

test("config.json lists every shortcut which can be changed", async ({ page }) => {
  await openPage(page, "/index.html");
  await page.getByTestId("tab-shortcuts").click();
  const { shortcuts } = JSON.parse(fs.readFileSync("config.json", "utf8"));
  await openTool(page, "shortcuts");
  const ids: string[] = await page.evaluate(() =>
    (window as any).editor.shortcuts
      .list()
      .filter((s: any) => s.run && !s.fixed)
      .map((s: any) => s.id),
  );
  // "help" belongs to the editor itself
  expect(Object.keys(shortcuts).sort()).toEqual([...ids, "help"].sort());
});

galleryTests("shortcuts", {
  K1: {
    title: "typing changes no tool",
    check: async (page, stage) => {
      await stage.getByTestId("name").click();
      await page.keyboard.type("paper");
      return (await stage.getByTestId("chosen").textContent()) === "select";
    },
  },
  K2: {
    title: "help shows the real key",
    check: async (_, stage) => {
      await stage.getByTestId("remap").click();
      return (await stage.getByTestId("shown").textContent()) === "U";
    },
  },
});
