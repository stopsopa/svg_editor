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

  test("one undo for both panes: typing, a panel edit, undo and redo by buttons and by keys from either pane", async ({ page }) => {
    await openPage(page, "/index.html");

    const first = SMALL;

    const second = SMALL.replace('rx="3"', 'rx="8"');

    await typeSource(page, first);

    // a pause closes a burst of typing: the next typing is a step of its own
    await page.waitForTimeout(750);

    await typeSource(page, second);

    await page.getByTestId("doc-viewbox").fill("0 0 48 24");

    await page.getByTestId("doc-viewbox").blur();

    await expect(page.getByTestId("frame-label")).toHaveText("0 0 48 24 · from viewBox");

    const third = await sourceText(page);

    expect(third).toContain('viewBox="0 0 48 24"');

    // 4 states: the icon, first, second, third
    await expect(page.getByTestId("canvas")).toHaveAttribute("data-history", "3/4");

    // undo by button: the panel edit is gone
    await page.getByTestId("undo").click();

    await expect(page.getByTestId("frame-label")).toHaveText("0 0 24 24 · from viewBox");

    expect(await inTree(page, "#box[rx='8']")).toBe(1);

    // undo by key with the focus in the source pane: ace uses the same history, not its own
    await page.locator("#source .ace_content").click();

    await page.keyboard.press("ControlOrMeta+Z");

    await expect(page.getByTestId("canvas")).toHaveAttribute("data-history", "1/4");

    expect(await inTree(page, "#box[rx='3']")).toBe(1);

    expect(await sourceText(page)).toContain('rx="3"');

    // redo by key with the focus on the canvas
    await page.getByTestId("canvas").click({ position: { x: 5, y: 5 } });

    await page.keyboard.press("ControlOrMeta+Shift+Z");

    await expect(page.getByTestId("canvas")).toHaveAttribute("data-history", "2/4");

    expect(await inTree(page, "#box[rx='8']")).toBe(1);

    await page.getByTestId("redo").click();

    await expect(page.getByTestId("frame-label")).toHaveText("0 0 48 24 · from viewBox");

    expect(await sourceText(page)).toBe(third);

    await expect(page.getByTestId("redo")).toBeDisabled();

    // back to the very beginning: the icon
    for (let i = 0; i < 3; i += 1) {
      await page.getByTestId("undo").click();
    }

    await expect(page.getByTestId("undo")).toBeDisabled();

    expect(await sourceText(page)).toContain("M535.6 85.7c-21.9-21.9");

    // a new edit after undo drops what could be redone
    await page.getByTestId("doc-width").fill("100");

    await page.getByTestId("doc-width").blur();

    await expect(page.getByTestId("canvas")).toHaveAttribute("data-history", "1/2");

    await expect(page.getByTestId("redo")).toBeDisabled();
  });

  test("broken text is not a step of history", async ({ page }) => {
    await openPage(page, "/index.html");

    await typeSource(page, SMALL);

    await expect(page.getByTestId("canvas")).toHaveAttribute("data-history", "1/2");

    await page.waitForTimeout(750);

    await typeSource(page, SMALL.replace('rx="3"/>', 'rx="3">'));

    await expect(page.getByTestId("tab-problems")).toHaveAttribute("data-worst", "error");

    await expect(page.getByTestId("canvas")).toHaveAttribute("data-history", "1/2");

    // undo from the broken text returns to the last step before it, and the error is gone
    await page.getByTestId("undo").click();

    expect(await sourceText(page)).toContain("M535.6 85.7c-21.9-21.9");

    await expect(page.getByTestId("tab-problems")).toHaveAttribute("data-worst", "none");
  });

  test("the document is always in the link: reload and a copied link give the same document", async ({ page, context }) => {
    await openPage(page, "/index.html");

    const written = Number((await page.getByTestId("canvas").getAttribute("data-url-written")) || "0");

    await typeSource(page, SMALL);

    await expect(page.getByTestId("canvas")).not.toHaveAttribute("data-url-written", String(written));

    await expect(page).toHaveURL(/[?&]svg=[A-Za-z0-9+\-$]+/);

    const link = page.url();

    expect(link).not.toContain("viewBox");

    await expect(page.getByTestId("url-length")).toHaveText(String(link.length));

    await page.reload();

    await expect(page.locator("body")).toHaveAttribute("data-ready", "true");

    expect(await sourceText(page)).toBe(SMALL);

    expect(await inTree(page, "#box")).toBe(1);

    // nothing to undo right after opening a link
    await expect(page.getByTestId("undo")).toBeDisabled();

    const other = await context.newPage();

    await openPage(other, link);

    await expect(other.getByTestId("frame-label")).toHaveText("0 0 24 24 · from viewBox");

    await other.close();

    // undo changes the link too
    await page.getByTestId("doc-viewbox").fill("0 0 30 30");

    await page.getByTestId("doc-viewbox").blur();

    await expect(page).not.toHaveURL(link);

    await page.getByTestId("undo").click();

    await expect(page).toHaveURL(link);
  });

  test("a damaged or hostile link does no harm", async ({ page }) => {
    const dialogs: string[] = [];

    page.on("dialog", async (dialog) => {
      dialogs.push(dialog.message());

      await dialog.dismiss();
    });

    await openPage(page, "/index.html?svg=this-is-not-a-document");

    expect(await sourceText(page)).toContain("M535.6 85.7c-21.9-21.9");

    // a link carrying a document with a script: build it the way the editor does, then open it
    const hostile = await page.evaluate(() => {
      const lz = (window as unknown as { LZString: { compressToEncodedURIComponent: (text: string) => string } }).LZString;

      return lz.compressToEncodedURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10" onload="window.__pwned=true;alert(1)"><script>window.__pwned=true;alert(2)</script><rect id="ok" width="5" height="5"/></svg>');
    });

    await openPage(page, `/index.html?svg=${hostile}`);

    expect(await inTree(page, "#ok")).toBe(1);

    expect(await inTree(page, "script")).toBe(0);

    await expect(page.getByTestId("tab-problems")).toHaveAttribute("data-worst", "warning");

    expect(dialogs).toEqual([]);

    expect(await page.evaluate(() => (window as unknown as { __pwned?: boolean }).__pwned)).toBeUndefined();
  });

  test("a link grown too long is reported as a warning", async ({ page }) => {
    await openPage(page, "/index.html");

    // random looking path data compresses badly
    let d = "";

    for (let i = 0; i < 1400; i += 1) {
      d += `L${(i * 7919) % 997}.${(i * 104729) % 89} ${(i * 15485863) % 991}.${(i * 32452843) % 97}`;
    }

    await typeSource(page, `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 1000"><path d="M0 0${d}"/></svg>`);

    await expect(page.getByTestId("tab-problems")).toHaveAttribute("data-worst", "warning");

    await page.getByTestId("tab-problems").click();

    await expect(page.getByTestId("problems-list")).toContainText("it may stop opening");

    expect(Number(await page.getByTestId("url-length").textContent())).toBeGreaterThan(6000);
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
