/**
 * E2E of index.html - the editor itself, as far as it is assembled (PLAN.md section 9, P3):
 * the source pane (ace), the document with its live tree, the viewport, the frame border and the Problems tab
 * working together. Typing is done with the real keyboard into the real ace editor.
 * Flows through the finished editor (undo, link, files...) are added as their modules are wired in.
 *
 * Run all e2e tests:
 *   /bin/bash xx e2e
 *
 * Run only this file (headed locally, headless when CI=true or HEADLESS=true):
 *   ./node_modules/.bin/playwright test index.e2e.ts
 *
 * Run single test from this file by title:
 *   ./node_modules/.bin/playwright test index.e2e.ts -g "broken"
 *
 * Debug with inspector:
 *   ./node_modules/.bin/playwright test index.e2e.ts --debug
 */
import { test, expect } from "@playwright/test";
import type { Page } from "@playwright/test";

import { openPage } from "./e2e.helpers.ts";

const SMALL = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">\n  <rect id="box" x="2" y="2" width="20" height="20" rx="3"/>\n  <circle id="dot" cx="12" cy="12" r="5" fill="white"/>\n</svg>';

async function sourceText(page: Page): Promise<string> {
  return page.evaluate(async () => {
    const element = document.getElementById("source") as HTMLElement & { ready: Promise<{ component: { value: string } }> };

    const ready = await element.ready;

    return ready.component.value;
  });
}

/**
 * Replaces the whole text of the source pane the way a user does: select all, type.
 */
async function typeSource(page: Page, text: string): Promise<void> {
  const applied = Number(await page.getByTestId("canvas").getAttribute("data-applied"));

  await page.locator("#source .ace_content").click();

  await page.keyboard.press("ControlOrMeta+A");

  await page.keyboard.insertText(text);

  await expect(page.getByTestId("canvas")).toHaveAttribute("data-applied", String(applied + 1));
}

async function inTree(page: Page, selector: string): Promise<number> {
  return page.getByTestId("artwork").evaluate((host, css) => (host.shadowRoot as ShadowRoot).querySelectorAll(css).length, selector);
}

test.describe("index.e2e.ts", () => {
  test("opens with the pencil icon in both panes, frame from width / height, fitted into the canvas", async ({ page }) => {
    await openPage(page, "/index.html");

    await expect(page.getByTestId("header-title")).toHaveText("SVG editor");

    expect(await sourceText(page)).toContain("M535.6 85.7c-21.9-21.9");

    expect(await inTree(page, "svg > svg > svg > path[fill='currentColor']")).toBe(1);

    await expect(page.getByTestId("frame-label")).toHaveText("640 × 640 · from width / height");

    await expect(page.getByTestId("frame")).toHaveAttribute("data-source", "size");

    const frame = (await page.getByTestId("frame").boundingBox()) as { x: number; y: number; width: number; height: number };

    const canvas = (await page.getByTestId("canvas").boundingBox()) as { x: number; y: number; width: number; height: number };

    expect(frame.x).toBeGreaterThan(canvas.x);

    expect(frame.y + frame.height).toBeLessThan(canvas.y + canvas.height);

    expect(Math.abs(frame.width - frame.height)).toBeLessThanOrEqual(0.5);

    await expect(page.getByTestId("tab-problems")).toHaveAttribute("data-worst", "none");
  });

  test("text typed into the source pane is drawn on the canvas, untouched elements keep their identity", async ({ page }) => {
    await openPage(page, "/index.html");

    await typeSource(page, SMALL);

    expect(await inTree(page, "#box")).toBe(1);

    await expect(page.getByTestId("frame-label")).toHaveText("0 0 24 24 · from viewBox");

    // remember the circle, then change only the rectangle in the text
    await page.getByTestId("artwork").evaluate((host) => {
      (window as unknown as { __dot: Element | null }).__dot = (host.shadowRoot as ShadowRoot).querySelector("#dot");
    });

    await typeSource(page, SMALL.replace('rx="3"', 'rx="8"'));

    expect(await inTree(page, "#box[rx='8']")).toBe(1);

    const same = await page.getByTestId("artwork").evaluate((host) => (host.shadowRoot as ShadowRoot).querySelector("#dot") === (window as unknown as { __dot: Element | null }).__dot);

    expect(same).toBe(true);

    // what was typed stays as typed
    expect(await sourceText(page)).toBe(SMALL.replace('rx="3"', 'rx="8"'));
  });

  test("broken text: drawing stays, Problems tab turns red, the line is marked in the gutter, jump goes there", async ({ page }) => {
    await openPage(page, "/index.html");

    await typeSource(page, SMALL);

    await typeSource(page, SMALL.replace('rx="3"/>', 'rx="3">'));

    // last good drawing is still there
    expect(await inTree(page, "#box[rx='3']")).toBe(1);

    await expect(page.getByTestId("tab-problems")).toHaveAttribute("data-worst", "error");

    await expect(page.getByTestId("tab-problems-count")).toHaveText("1");

    await expect(page.locator("#source .ace_gutter-cell.ace_error")).toHaveCount(1);

    await page.getByTestId("tab-problems").click();

    await expect(page.getByTestId("problems-entry-0")).toHaveAttribute("data-source", "xml");

    await page.getByTestId("problems-jump-0").click();

    const row = await page.evaluate(async () => {
      const element = document.getElementById("source") as HTMLElement & { ready: Promise<{ editor: { getCursorPosition: () => { row: number } } }> };

      const ready = await element.ready;

      return ready.editor.getCursorPosition().row;
    });

    expect(row).toBe(Number(((await page.getByTestId("problems-jump-0").textContent()) || "1:1").split(":")[0]) - 1);

    // fixed again: everything clears
    await typeSource(page, SMALL);

    await expect(page.getByTestId("tab-problems")).toHaveAttribute("data-worst", "none");

    await expect(page.locator("#source .ace_gutter-cell.ace_error")).toHaveCount(0);
  });

  test("hostile text is cleaned before it is drawn and reported as warnings", async ({ page }) => {
    const dialogs: string[] = [];

    page.on("dialog", async (dialog) => {
      dialogs.push(dialog.message());

      await dialog.dismiss();
    });

    await openPage(page, "/index.html");

    await typeSource(page, SMALL.replace("</svg>", '<script>window.__pwned=true;alert(1)</script><path id="p" d="M0 0L5 5" onclick="alert(2)"/></svg>'));

    expect(await inTree(page, "script")).toBe(0);

    expect(await inTree(page, "#p")).toBe(1);

    expect(await inTree(page, "[onclick]")).toBe(0);

    await expect(page.getByTestId("tab-problems")).toHaveAttribute("data-worst", "warning");

    await expect(page.getByTestId("tab-problems-count")).toHaveText("2");

    expect(dialogs).toEqual([]);

    expect(await page.evaluate(() => (window as unknown as { __pwned?: boolean }).__pwned)).toBeUndefined();
  });

  test("view controls never change the source text, document controls do", async ({ page }) => {
    await openPage(page, "/index.html");

    await typeSource(page, SMALL);

    const before = await sourceText(page);

    const changes = await page.getByTestId("canvas").getAttribute("data-changes");

    await page.getByTestId("zoom-in").click();

    await page.getByTestId("zoom-in").click();

    await expect(page.getByTestId("zoom-value")).not.toHaveText("100%");

    await page.getByTestId("zoom-out").click();

    await page.getByTestId("zoom-fit").click();

    await page.getByTestId("view-outside").check();

    await page.getByTestId("view-background").selectOption("dark");

    await expect(page.getByTestId("canvas")).toHaveAttribute("data-background", "dark");

    await page.getByTestId("canvas").hover();

    await page.mouse.wheel(15, 25);

    expect(await sourceText(page)).toBe(before);

    expect(await page.getByTestId("canvas").getAttribute("data-changes")).toBe(changes);

    // a document control writes its attribute, and the source pane shows it
    await page.getByTestId("doc-viewbox").fill("0 0 48 24");

    await page.getByTestId("doc-viewbox").blur();

    await expect(page.getByTestId("frame-label")).toHaveText("0 0 48 24 · from viewBox");

    expect(await sourceText(page)).toContain('viewBox="0 0 48 24"');
  });

  test("frame border follows the drawing through zoom and pan", async ({ page }) => {
    await openPage(page, "/index.html");

    await typeSource(page, SMALL.replace("<rect", '<rect id="marker" x="0" y="0" width="24" height="24" fill="none"/><rect'));

    async function compare(step: string): Promise<void> {
      await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));

      // measured the same way as the marker: the geometry of the element, without its stroke
      const frame = await page.getByTestId("frame").evaluate((element) => {
        const rect = element.getBoundingClientRect();

        return { x: rect.left, y: rect.top, width: rect.width, height: rect.height };
      });

      const marker = await page.getByTestId("artwork").evaluate((host) => {
        const rect = ((host.shadowRoot as ShadowRoot).querySelector("#marker") as Element).getBoundingClientRect();

        return { x: rect.left, y: rect.top, width: rect.width, height: rect.height };
      });

      for (const key of ["x", "y", "width", "height"] as const) {
        expect(Math.abs(frame[key] - marker[key]), `${step}: ${key} ${frame[key]} vs ${marker[key]}`).toBeLessThanOrEqual(0.5);
      }
    }

    await compare("after load");

    await page.getByTestId("zoom-in").click();

    await compare("after zoom button");

    await page.getByTestId("canvas").hover();

    await page.mouse.wheel(40, -30);

    await compare("after pan");

    await page.keyboard.down("Control");

    await page.mouse.wheel(0, 80);

    await page.keyboard.up("Control");

    await compare("after zoom at cursor");

    await page.setViewportSize({ width: 1500, height: 800 });

    await compare("after window resize");
  });

  test("tabs of the side panel switch", async ({ page }) => {
    await openPage(page, "/index.html");

    await expect(page.getByTestId("panel-properties")).toBeVisible();

    await page.getByTestId("tab-shortcuts").click();

    await expect(page.getByTestId("panel-shortcuts")).toBeVisible();

    await expect(page.getByTestId("panel-properties")).toBeHidden();

    await page.getByTestId("tab-problems").click();

    await expect(page.getByTestId("problems-empty")).toBeVisible();
  });

  test("a narrow window gets a note instead of a broken layout", async ({ page }) => {
    await openPage(page, "/index.html");

    await expect(page.getByTestId("editor-narrow")).toBeHidden();

    await page.setViewportSize({ width: 800, height: 700 });

    await expect(page.getByTestId("editor-narrow")).toBeVisible();

    await expect(page.getByTestId("editor")).toBeHidden();

    await page.setViewportSize({ width: 1280, height: 720 });

    await expect(page.getByTestId("editor")).toBeVisible();
  });
});
