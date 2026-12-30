/**
 * E2E of shortcuts.html - case study of shortcuts.lib.ts: the one list of shortcuts.
 * The tests do not know the shortcuts: they read the rows of the Shortcuts tab (drawn from the registry)
 * and loop over them, so a shortcut added later is tested without anyone writing a test for it:
 *   - every binding of config.json has a row, every row with keys fires in its context and suppresses the browser
 *   - nothing fires while typing in a field; in the source editor only the "everywhere" ones
 *   - keys of one tool do not fire with another tool
 *   - the tab puts the active context on top, filters by name and by a pressed combination
 *   - mistakes in bindings (S1...S4) are reported
 *
 * Run all e2e tests:
 *   /bin/bash xx e2e
 *
 * Run only this file (headed locally, headless when CI=true or HEADLESS=true):
 *   ./node_modules/.bin/playwright test shortcuts.e2e.ts
 *
 * Run single test from this file by title:
 *   ./node_modules/.bin/playwright test shortcuts.e2e.ts -g "every shortcut fires"
 *
 * Debug with inspector:
 *   ./node_modules/.bin/playwright test shortcuts.e2e.ts --debug
 */
import fs from "node:fs";
import path from "node:path";

import { test, expect } from "@playwright/test";
import type { Page } from "@playwright/test";

import { openPage } from "./e2e.helpers.ts";

type Row = { id: string; context: string; keys: string[]; kind: string };

const names: Record<string, string> = { Esc: "Escape", Left: "ArrowLeft", Right: "ArrowRight", Up: "ArrowUp", Down: "ArrowDown", "?": "Shift+Slash", "]": "BracketRight", "[": "BracketLeft" };

/**
 * Keys as written in config.json -> what playwright presses. "Mod+Shift+Z" -> "ControlOrMeta+Shift+KeyZ"
 */
function toPress(keys: string): string {
  const tokens = keys.split("+");

  const key = tokens[tokens.length - 1];

  const modifiers = tokens.slice(0, -1).map((token) => (token === "Mod" ? "ControlOrMeta" : token));

  let pressed = names[key] || key;

  if (/^[A-Z]$/.test(key)) {
    pressed = `Key${key}`;
  } else if (/^[0-9]$/.test(key)) {
    pressed = `Digit${key}`;
  }

  return [...modifiers, pressed].join("+");
}

async function rows(page: Page): Promise<Row[]> {
  const list = await page.locator('[data-testid^="shortcut-row-"]').evaluateAll((elements) =>
    elements.map((element) => ({
      id: element.getAttribute("data-id") || "",
      context: element.getAttribute("data-context") || "",
      keys: (element.getAttribute("data-keys") || "").split(" ").filter(Boolean),
      kind: element.getAttribute("data-kind") || "",
    })),
  );

  return list;
}

async function count(page: Page): Promise<number> {
  const value = await page.getByTestId("sc-fired").getAttribute("data-count");

  return Number(value);
}

// the tool in which a shortcut of that context is alive
const toolFor = (context: string): string => (["select", "node", "draw"].includes(context) ? context : "select");

test.describe("shortcuts.e2e.ts", () => {
  test("every binding of config.json has a row in the tab, with the same keys", async ({ page }) => {
    await openPage(page, "/shortcuts.html");

    const config = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "config.json"), "utf8"));

    const list = await rows(page);

    for (const [id, keys] of Object.entries(config.shortcuts as Record<string, string[]>)) {
      const row = list.find((entry) => entry.id === id);

      expect(row, `row of ${id}`).toBeDefined();

      expect((row as Row).keys).toEqual(keys);
    }

    // gestures are listed too, and say what they are
    await expect(page.getByTestId("shortcut-row-zoomWheel")).toHaveAttribute("data-kind", "gesture");

    await expect(page.getByTestId("shortcut-row-nodeDeleteClick")).toContainText("click anchor");
  });

  test("every shortcut fires in its context and suppresses the browser", async ({ page }) => {
    await openPage(page, "/shortcuts.html");

    const list = await rows(page);

    const withKeys = list.filter((row) => row.kind === "keys");

    expect(withKeys.length).toBeGreaterThan(25);

    for (const row of withKeys) {
      await page.getByTestId(`sc-tool-${toolFor(row.context)}`).click();

      // shortcuts of typing a text live in the box of the text tool, everything else on the canvas
      await page.getByTestId(row.context === "text" ? "sc-text" : "sc-canvas").focus();

      for (const keys of row.keys) {
        const before = await count(page);

        await page.keyboard.press(toPress(keys));

        await expect(page.getByTestId("sc-fired"), `${row.id} by ${keys}`).toHaveAttribute("data-count", String(before + 1));

        await expect(page.getByTestId("sc-fired"), `${row.id} by ${keys}`).toHaveAttribute("data-id", row.id);

        await expect(page.getByTestId("sc-fired")).toHaveAttribute("data-prevented", "true");
      }
    }
  });

  test("nothing fires while typing in a field, the keys are typed", async ({ page }) => {
    await openPage(page, "/shortcuts.html");

    const list = await rows(page);

    await page.getByTestId("sc-input").click();

    for (const row of list.filter((entry) => entry.kind === "keys")) {
      for (const keys of row.keys) {
        await page.keyboard.press(toPress(keys));
      }
    }

    await page.keyboard.type("vap123");

    await expect(page.getByTestId("sc-fired")).toHaveAttribute("data-count", "0");

    await expect(page.getByTestId("sc-input")).toHaveValue(/vap123$/);

    await expect(page.getByTestId("shortcut-note")).toContainText("Typing in a field");
  });

  test("in the source editor only the everywhere shortcuts fire", async ({ page }) => {
    await openPage(page, "/shortcuts.html");

    const list = await rows(page);

    await page.getByTestId("sc-ace").click();

    for (const row of list.filter((entry) => entry.kind === "keys")) {
      for (const keys of row.keys) {
        const before = await count(page);

        await page.keyboard.press(toPress(keys));

        const expected = row.context === "everywhere" ? before + 1 : before;

        expect(await count(page), `${row.id} by ${keys} in the source`).toBe(expected);
      }
    }

    await page.keyboard.type("v?");

    await expect(page.getByTestId("sc-ace")).toHaveValue(/v\?$/);

    await expect(page.getByTestId("shortcut-note")).toContainText("only undo and redo are active");
  });

  test("the same key means different things with different tools, keys of another tool do nothing", async ({ page }) => {
    await openPage(page, "/shortcuts.html");

    const fired = page.getByTestId("sc-fired");

    await page.getByTestId("sc-tool-select").click();

    await page.getByTestId("sc-canvas").focus();

    await page.keyboard.press("Backspace");

    await expect(fired).toHaveAttribute("data-id", "deleteSelection");

    // 1 is a node type: nothing with the select tool
    await page.keyboard.press("Digit1");

    await expect(fired).toHaveAttribute("data-count", "1");

    await page.getByTestId("sc-tool-node").click();

    await page.getByTestId("sc-canvas").focus();

    await page.keyboard.press("Backspace");

    await expect(fired).toHaveAttribute("data-id", "deleteNode");

    await page.keyboard.press("Digit1");

    await expect(fired).toHaveAttribute("data-id", "nodeSymmetric");

    await page.getByTestId("sc-tool-draw").click();

    await page.getByTestId("sc-canvas").focus();

    await page.keyboard.press("Backspace");

    await expect(fired).toHaveAttribute("data-id", "penBackspace");

    await expect(fired).toHaveAttribute("data-count", "4");
  });

  test("a key which is not a shortcut is left to the browser, a modifier alone is nothing", async ({ page }) => {
    await openPage(page, "/shortcuts.html");

    await page.evaluate(() => {
      window.addEventListener("keydown", (event) => {
        document.body.setAttribute("data-seen", `${event.key}:${event.defaultPrevented}`);
      });
    });

    await page.getByTestId("sc-canvas").focus();

    await page.keyboard.press("KeyK");

    await expect(page.locator("body")).toHaveAttribute("data-seen", "k:false");

    await page.keyboard.press("Shift");

    await expect(page.locator("body")).toHaveAttribute("data-seen", "Shift:false");

    // a shortcut is taken before anything else on the page sees it
    await page.keyboard.press("KeyV");

    await expect(page.getByTestId("sc-fired")).toHaveAttribute("data-id", "toolSelect");

    await expect(page.locator("body")).toHaveAttribute("data-seen", "Shift:false");
  });

  test("the tab puts the active context on top and marks it", async ({ page }) => {
    await openPage(page, "/shortcuts.html");

    const first = page.locator('[data-testid^="shortcut-section-"]').first();

    // nothing focused yet: only everywhere is alive
    await expect(first).toHaveAttribute("data-context", "everywhere");

    await expect(page.getByTestId("shortcut-section-canvas")).toHaveAttribute("data-active", "false");

    await page.getByTestId("sc-tool-node").click();

    await page.getByTestId("sc-canvas").click();

    await expect(page.getByTestId("sc-state")).toHaveText("focus: canvas · tool: node");

    await expect(first).toHaveAttribute("data-context", "node");

    await expect(first).toHaveAttribute("data-active", "true");

    await expect(page.getByTestId("shortcut-section-canvas")).toHaveAttribute("data-active", "true");

    await expect(page.getByTestId("shortcut-section-select")).toHaveAttribute("data-active", "false");

    await expect(page.getByTestId("shortcut-note")).toContainText("node tool");

    await page.getByTestId("sc-ace").click();

    await expect(first).toHaveAttribute("data-context", "everywhere");

    await expect(page.getByTestId("shortcut-section-node")).toHaveAttribute("data-active", "false");
  });

  test("filter by name and by pressing a combination; looking at the tab keeps the context", async ({ page }) => {
    await openPage(page, "/shortcuts.html");

    await page.getByTestId("sc-tool-node").click();

    await page.getByTestId("sc-canvas").click();

    const visible = page.locator('[data-testid^="shortcut-row-"]');

    await page.getByTestId("shortcut-filter").click();

    // the focus went into the tab: it still describes the canvas with the node tool
    await expect(page.getByTestId("sc-tab")).toHaveAttribute("data-focus", "canvas");

    await page.keyboard.type("node type");

    await expect(visible).toHaveCount(3);

    await expect(page.getByTestId("shortcut-row-nodeSmooth")).toBeVisible();

    await page.getByTestId("shortcut-filter").fill("");

    await page.keyboard.press("ControlOrMeta+KeyY");

    await expect(visible).toHaveCount(1);

    await expect(page.getByTestId("shortcut-row-redo")).toBeVisible();

    // asking is not doing
    await expect(page.getByTestId("sc-fired")).toHaveAttribute("data-count", "0");

    await page.keyboard.press("ControlOrMeta+KeyK");

    await expect(page.getByTestId("shortcut-empty")).toBeVisible();

    await page.getByTestId("shortcut-filter").fill("");

    await expect(visible).not.toHaveCount(0);

    await expect(page.getByTestId("shortcut-empty")).toHaveCount(0);
  });

  test("keys are shown in the symbols of the platform, spelled out for screen readers, overrides are marked", async ({ page }) => {
    await openPage(page, "/shortcuts.html");

    const mac = await page.evaluate(() => /mac/i.test(navigator.platform));

    const undo = page.getByTestId("shortcut-row-undo").locator("kbd");

    await expect(undo).toHaveText(mac ? "⌘Z" : "⌃Z");

    await expect(undo).toHaveAttribute("aria-label", mac ? "Command + Z" : "Ctrl + Z");

    await expect(page.getByTestId("shortcut-overrides-duplicate")).toBeVisible();

    await expect(page.getByTestId("shortcut-overrides-undo")).toHaveCount(0);

    // the same config on both platforms
    const row = page.getByTestId("sc-platform-redo");

    await expect(row.locator('[data-platform="mac"]')).toHaveText("⇧⌘Z ⌘Y");

    await expect(row.locator('[data-platform="other"]')).toHaveText("⌃⇧Z ⌃Y");
  });

  test("actions: one-way button carries the mark and says what is lost, the message offers undo, undo restores the text", async ({ page }) => {
    await openPage(page, "/shortcuts.html");

    const mac = await page.evaluate(() => /mac/i.test(navigator.platform));

    const convert = page.getByTestId("sc-act-convert");

    const undo = page.getByTestId("sc-act-undo");

    const before = await page.getByTestId("sc-act-doc").textContent();

    await expect(convert).toHaveText("rectangle to path one-way");

    await expect(page.getByTestId("sc-act-convert-oneway")).toBeVisible();

    await expect(undo).toBeDisabled();

    await expect(page.getByTestId("sc-act-undo-oneway")).toHaveCount(0);

    // the tooltip opens on hover and says what is lost
    await convert.hover();

    await expect(page.getByTestId("tip-sc-act-convert")).toBeVisible();

    await expect(page.getByTestId("tip-sc-act-convert")).toContainText("Lost: it is no longer a rectangle");

    await expect(page.getByTestId("tip-sc-act-convert")).toContainText("not after a reload");

    await convert.click();

    await expect(page.getByTestId("sc-act-doc")).toHaveText('<path d="M2 2h10v6h-10z"/>');

    await expect(convert).toBeDisabled();

    await expect(undo).toBeEnabled();

    // keys of the shortcut are in the tooltip of an ordinary action
    await undo.hover();

    await expect(page.getByTestId("tip-sc-act-undo")).toHaveText(`Undo the last change (${mac ? "⌘Z" : "⌃Z"})`);

    // the message right after: what happened and the way back
    const toast = page.locator("popover-toaster .toast");

    await expect(toast).toContainText("Rectangle converted to path");

    await toast.getByRole("button", { name: "Undo" }).click();

    await expect(page.getByTestId("sc-act-doc")).toHaveText(before as string);

    await expect(convert).toBeEnabled();

    await expect(undo).toBeDisabled();
  });

  test("S1-S4: mistakes in bindings are reported", async ({ page }) => {
    await openPage(page, "/shortcuts.html");

    await expect(page.getByTestId("sc-S1-problems")).toHaveAttribute("data-count", "2");

    await expect(page.getByTestId("sc-S1-problems")).toContainText("is given to both >toolSelect< and >deleteNode<");

    await expect(page.getByTestId("sc-S1-problems")).toContainText("is given to both >undo< and >redo<");

    await expect(page.getByTestId("sc-S2-problems")).toHaveAttribute("data-count", "2");

    await expect(page.getByTestId("sc-S2-problems")).toContainText("belongs to the browser");

    await expect(page.getByTestId("sc-S3-problems")).toContainText(">undoo<, which is not an action");

    await expect(page.getByTestId("sc-S4-problems")).toHaveAttribute("data-count", "2");

    await expect(page.getByTestId("sc-S4-problems")).toContainText(">Zed< is not a key");

    await expect(page.getByTestId("sc-S4-problems")).toContainText(">Hyper< is not a modifier");
  });
});
