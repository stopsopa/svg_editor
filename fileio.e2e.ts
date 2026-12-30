/**
 * E2E of fileio.html - case study of fileio.lib.ts: every way a drawing comes in or goes out.
 *   - open through the file picker, drop on the page, paste of a whole svg: each is one step, undo returns
 *   - download gives exactly the text shown, named after the drawing; opening the downloaded file gives the same drawing
 *   - copy SVG and copy link through the real clipboard; the copied link opens the editor with the same drawing
 *   - new document: dialog with presets, a question before a drawing is replaced, wrong size refused
 *   - F1-F5: huge, not svg, not svg by content, hostile, several files
 *
 * Run all e2e tests:
 *   /bin/bash xx e2e
 *
 * Run only this file (headed locally, headless when CI=true or HEADLESS=true):
 *   ./node_modules/.bin/playwright test fileio.e2e.ts
 *
 * Run single test from this file by title:
 *   ./node_modules/.bin/playwright test fileio.e2e.ts -g "download"
 *
 * Debug with inspector:
 *   ./node_modules/.bin/playwright test fileio.e2e.ts --debug
 */
import fs from "node:fs";

import { test, expect } from "@playwright/test";
import type { Page } from "@playwright/test";

import { openPage } from "./e2e.helpers.ts";

const BOX = '<svg xmlns="http://www.w3.org/2000/svg" id="box-icon" viewBox="0 0 24 24"><rect id="box" x="3" y="3" width="18" height="18" rx="2"/></svg>';

const file = (name: string, text: string, mimeType = "image/svg+xml") => ({ name, mimeType, buffer: Buffer.from(text) });

async function inTree(page: Page, selector: string): Promise<number> {
  return page.getByTestId("fi-canvas").evaluate((host, css) => (host.shadowRoot as ShadowRoot).querySelectorAll(css).length, selector);
}

async function text(page: Page): Promise<string> {
  const value = await page.getByTestId("fi-text").textContent();

  return value || "";
}

test.describe("fileio.e2e.ts", () => {
  test("open through the picker: one step of history, undo brings the previous drawing back", async ({ page }) => {
    await openPage(page, "/fileio.html");

    const before = await text(page);

    expect(await inTree(page, "circle")).toBe(1);

    await expect(page.getByTestId("fi-undo")).toBeDisabled();

    await page.getByTestId("fi-input").setInputFiles(file("box.svg", BOX));

    await expect(page.getByTestId("fi-last")).toHaveText('"box.svg" opened');

    await expect(page.getByTestId("fi-last")).toHaveAttribute("data-intent", "success");

    await expect(page.getByTestId("fi-text")).toHaveText(BOX);

    expect(await inTree(page, "#box")).toBe(1);

    expect(await inTree(page, "circle")).toBe(0);

    await expect(page.getByTestId("fi-history")).toHaveText("2");

    // the same file again is not a new step, and the picker still fires
    await page.getByTestId("fi-input").setInputFiles(file("box.svg", BOX));

    await expect(page.getByTestId("fi-last")).toHaveAttribute("data-count", "2");

    await expect(page.getByTestId("fi-history")).toHaveText("2");

    await page.getByTestId("fi-undo").click();

    expect(await text(page)).toBe(before);

    expect(await inTree(page, "circle")).toBe(1);
  });

  test("the open button opens the file picker of the browser", async ({ page }) => {
    await openPage(page, "/fileio.html");

    const chooser = page.waitForEvent("filechooser");

    await page.getByTestId("fi-open").click();

    const picked = await chooser;

    expect(picked.isMultiple()).toBe(false);

    await picked.setFiles(file("box.svg", BOX));

    await expect(page.getByTestId("fi-text")).toHaveText(BOX);
  });

  test("a file dropped on the page is opened, the page is marked while it is dragged over", async ({ page }) => {
    await openPage(page, "/fileio.html");

    const transfer = await page.evaluateHandle((content) => {
      const data = new DataTransfer();

      data.items.add(new File([content], "dropped.svg", { type: "image/svg+xml" }));

      return data;
    }, BOX);

    await page.dispatchEvent("body", "dragover", { dataTransfer: transfer });

    await expect(page.locator("body")).toHaveAttribute("data-dropping", "true");

    await page.dispatchEvent("body", "drop", { dataTransfer: transfer });

    await expect(page.locator("body")).not.toHaveAttribute("data-dropping", "true");

    await expect(page.getByTestId("fi-last")).toHaveText('"dropped.svg" opened');

    await expect(page.getByTestId("fi-text")).toHaveText(BOX);

    // the toast offers the way back
    await page.locator("popover-toaster .toast").getByRole("button", { name: "Undo" }).first().click();

    expect(await inTree(page, "circle")).toBe(1);
  });

  test("paste: a whole svg replaces the drawing, other text is ignored", async ({ page, context }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);

    await openPage(page, "/fileio.html");

    const before = await text(page);

    await page.getByTestId("fi-canvas").click();

    await page.evaluate(() => navigator.clipboard.writeText("just words"));

    await page.keyboard.press("ControlOrMeta+V");

    await page.evaluate((content) => navigator.clipboard.writeText(content), BOX);

    await page.keyboard.press("ControlOrMeta+V");

    await expect(page.getByTestId("fi-last")).toHaveText("Pasted SVG opened");

    await expect(page.getByTestId("fi-last")).toHaveAttribute("data-count", "1");

    await expect(page.getByTestId("fi-text")).toHaveText(BOX);

    await page.getByTestId("fi-undo").click();

    expect(await text(page)).toBe(before);
  });

  test("download: exactly the text shown, named after the drawing; opening it again gives the same drawing", async ({ page }) => {
    await openPage(page, "/fileio.html");

    const shown = await text(page);

    const waiting = page.waitForEvent("download");

    await page.getByTestId("fi-download").click();

    const download = await waiting;

    expect(download.suggestedFilename()).toBe("smile.svg");

    const saved = fs.readFileSync(await download.path(), "utf8");

    expect(saved).toBe(shown);

    expect(saved).not.toContain("data-testid");

    // round trip: another drawing, then the downloaded file back
    await page.getByTestId("fi-input").setInputFiles(file("box.svg", BOX));

    await expect(page.getByTestId("fi-text")).toHaveText(BOX);

    await page.getByTestId("fi-input").setInputFiles(file(download.suggestedFilename(), saved));

    await expect(page.getByTestId("fi-last")).toHaveText('"smile.svg" opened');

    expect(await text(page)).toBe(shown);
  });

  test("copy SVG and copy link through the clipboard; the link opens the editor with the same drawing", async ({ page, context }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);

    await openPage(page, "/fileio.html");

    await page.getByTestId("fi-input").setInputFiles(file("box.svg", BOX));

    await expect(page.getByTestId("fi-text")).toHaveText(BOX);

    await page.getByTestId("fi-copy-svg").click();

    await expect(page.getByTestId("fi-last")).toHaveText("SVG copied");

    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(BOX);

    await page.getByTestId("fi-copy-link").click();

    await expect(page.getByTestId("fi-last")).toHaveText(/^Link copied, \d+ characters$/);

    const link = await page.evaluate(() => navigator.clipboard.readText());

    expect(link).toContain("/index.html?svg=");

    const editor = await context.newPage();

    await openPage(editor, link);

    const opened = await editor.getByTestId("artwork").evaluate((host) => (host.shadowRoot as ShadowRoot).querySelectorAll("#box[rx='2']").length);

    expect(opened).toBe(1);

    await editor.close();
  });

  test("new document: presets, a question before replacing, undo returns the drawing", async ({ page }) => {
    await openPage(page, "/fileio.html");

    const before = await text(page);

    await page.getByTestId("fi-new").click();

    await expect(page.getByTestId("fi-width")).toBeVisible();

    // size from the config
    await expect(page.getByTestId("fi-width")).toHaveValue("24");

    await page.getByTestId("fi-preset-48").click();

    await expect(page.getByTestId("fi-width")).toHaveValue("48");

    await expect(page.getByTestId("fi-height")).toHaveValue("48");

    await page.getByTestId("fi-height").fill("32");

    await page.getByTestId("fi-create").click();

    // there is a drawing: asked first, "No" changes nothing
    await expect(page.getByTestId("fi-confirm")).toBeVisible();

    await page.getByTestId("fi-confirm-no").click();

    await expect(page.getByTestId("fi-confirm")).toBeHidden();

    expect(await text(page)).toBe(before);

    await page.getByTestId("fi-create").click();

    await page.getByTestId("fi-confirm-yes").click();

    await expect(page.getByTestId("fi-text")).toHaveText('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 32"/>');

    await expect(page.getByTestId("fi-width")).toBeHidden();

    await expect(page.getByTestId("fi-last")).toHaveText("New document 48 × 32");

    // nothing drawn now: the next new document needs no question
    await page.getByTestId("fi-new").click();

    await page.getByTestId("fi-preset-16").click();

    await page.getByTestId("fi-create").click();

    await expect(page.getByTestId("fi-text")).toHaveText('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"/>');

    await page.getByTestId("fi-undo").click();

    await page.getByTestId("fi-undo").click();

    expect(await text(page)).toBe(before);
  });

  test("new document: a wrong size is refused, cancel closes the dialog", async ({ page }) => {
    await openPage(page, "/fileio.html");

    const before = await text(page);

    await page.getByTestId("fi-new").click();

    await page.getByTestId("fi-width").fill("0");

    await page.getByTestId("fi-create").click();

    await expect(page.getByTestId("fi-size-error")).toBeVisible();

    await expect(page.getByTestId("fi-confirm")).toBeHidden();

    await page.getByTestId("fi-cancel").click();

    await expect(page.getByTestId("fi-width")).toBeHidden();

    expect(await text(page)).toBe(before);

    await expect(page.getByTestId("fi-history")).toHaveText("1");
  });

  test("F1-F3: refused files say why and leave the drawing untouched", async ({ page }) => {
    await openPage(page, "/fileio.html");

    const before = await text(page);

    await page.getByTestId("fi-F1-run").click();

    await expect(page.getByTestId("fi-F1-result")).toContainText('"huge.svg" is 976.6 kB, more than the limit of 976.6 kB');

    await expect(page.getByTestId("fi-F1-result")).toHaveAttribute("data-changed", "false");

    await page.getByTestId("fi-F2-run").click();

    await expect(page.getByTestId("fi-F2-result")).toContainText('"photo.png" is not an SVG file');

    await expect(page.getByTestId("fi-F2-result")).toHaveAttribute("data-changed", "false");

    await page.getByTestId("fi-F3-run").click();

    await expect(page.getByTestId("fi-F3-result")).toContainText('"notes.svg" is not an SVG document');

    await expect(page.getByTestId("fi-F3-result")).toHaveAttribute("data-changed", "false");

    await expect(page.getByTestId("fi-last")).toHaveAttribute("data-intent", "danger");

    expect(await text(page)).toBe(before);

    await expect(page.getByTestId("fi-history")).toHaveText("1");
  });

  test("F4: a hostile file is cleaned before it is drawn, what was removed is reported", async ({ page }) => {
    const dialogs: string[] = [];

    page.on("dialog", async (dialog) => {
      dialogs.push(dialog.message());

      await dialog.dismiss();
    });

    await openPage(page, "/fileio.html");

    await page.getByTestId("fi-F4-run").click();

    await expect(page.getByTestId("fi-F4-result")).toHaveAttribute("data-changed", "true");

    expect(await inTree(page, "#clean")).toBe(1);

    expect(await inTree(page, "script")).toBe(0);

    expect(await inTree(page, "[onclick]")).toBe(0);

    expect(await text(page)).not.toContain("alert");

    await expect(page.getByTestId("fi-sanitised")).toContainText("removed <script>");

    await expect(page.getByTestId("fi-sanitised")).toContainText("onclick");

    expect(dialogs).toEqual([]);
  });

  test("F5: of several files the first is opened, the rest is named", async ({ page }) => {
    await openPage(page, "/fileio.html");

    await page.getByTestId("fi-F5-run").click();

    await expect(page.getByTestId("fi-F5-result")).toContainText("Skipped: second.svg");

    await expect(page.getByTestId("fi-F5-result")).toContainText('"first.svg" opened');

    expect(await inTree(page, "#first-of-two")).toBe(1);

    await expect(page.getByTestId("fi-history")).toHaveText("2");
  });
});
