/**
 * E2E of document.html - case study of document.lib.ts: the live tree as the truth, text morphed into it.
 * Proves in a real browser that a text edit keeps the identity of untouched elements (a reference taken
 * before the edit is still the same connected element after it), that only what differs is created or
 * removed, that invalid text changes nothing, that every text goes through the sanitiser, and that
 * changes do not echo between the two directions.
 *
 * Run all e2e tests:
 *   /bin/bash xx e2e
 *
 * Run only this file (headed locally, headless when CI=true or HEADLESS=true):
 *   ./node_modules/.bin/playwright test document.e2e.ts
 *
 * Run single test from this file by title:
 *   ./node_modules/.bin/playwright test document.e2e.ts -g "identity"
 *
 * Debug with inspector:
 *   ./node_modules/.bin/playwright test document.e2e.ts --debug
 */
import { test, expect } from "@playwright/test";
import type { Page } from "@playwright/test";

import { openPage } from "./e2e.helpers.ts";

async function source(page: Page): Promise<string> {
  return page.getByTestId("doc-input").inputValue();
}

async function edit(page: Page, change: (text: string) => string): Promise<void> {
  const before = Number(await page.getByTestId("doc-canvas").getAttribute("data-applied"));

  await page.getByTestId("doc-input").fill(change(await source(page)));

  await expect(page.getByTestId("doc-canvas")).toHaveAttribute("data-applied", String(before + 1));
}

async function attribute(page: Page, selector: string, name: string): Promise<string | null> {
  return page.getByTestId("doc-canvas").evaluate((host, [css, attr]) => ((host.shadowRoot as ShadowRoot).querySelector(css) as Element).getAttribute(attr), [selector, name]);
}

test.describe("document.e2e.ts", () => {
  test("first text builds the tree in a shadow root", async ({ page }) => {
    await openPage(page, "/document.html");

    await expect(page.getByTestId("header-title")).toHaveText("Document");

    await expect(page.getByTestId("doc-origin")).toHaveText("url");

    expect(await attribute(page, "#dot", "cx")).toBe("40");

    // nothing of the drawing is in the page itself: it lives in the shadow root
    expect(await page.evaluate(() => document.querySelector("#dot"))).toBeNull();
  });

  test("identity: an attribute edited in the text touches no element, the remembered one stays the same", async ({ page }) => {
    await openPage(page, "/document.html");

    await page.getByTestId("doc-remember").click();

    await edit(page, (text) => text.replace('r="18"', 'r="25"').replace('stroke-width="3"', 'stroke-width="5"'));

    expect(await attribute(page, "#dot", "r")).toBe("25");

    expect(await attribute(page, "#wave", "stroke-width")).toBe("5");

    await expect(page.getByTestId("doc-created")).toHaveText("0");

    await expect(page.getByTestId("doc-removed-nodes")).toHaveText("0");

    await expect(page.getByTestId("doc-kept")).toHaveText("4");

    await expect(page.getByTestId("doc-identity")).toHaveText("still the same element");

    await expect(page.getByTestId("doc-origin")).toHaveText("text");
  });

  test("an element added in the text is the only one created, one deleted is the only one removed", async ({ page }) => {
    await openPage(page, "/document.html");

    await page.getByTestId("doc-remember").click();

    await edit(page, (text) => text.replace("</g>", '  <rect id="new" x="150" y="40" width="20" height="20"/>\n  </g>'));

    await expect(page.getByTestId("doc-created")).toHaveText("1");

    await expect(page.getByTestId("doc-removed-nodes")).toHaveText("0");

    await expect(page.getByTestId("doc-identity")).toHaveText("still the same element");

    expect(await attribute(page, "#new", "width")).toBe("20");

    await edit(page, (text) => text.replace(/\s*<path id="wave"[^>]*\/>/, ""));

    await expect(page.getByTestId("doc-created")).toHaveText("0");

    await expect(page.getByTestId("doc-removed-nodes")).toHaveText("1");

    await expect(page.getByTestId("doc-identity")).toHaveText("still the same element");
  });

  test("attributes of the root follow the text too", async ({ page }) => {
    await openPage(page, "/document.html");

    await edit(page, (text) => text.replace('viewBox="0 0 180 100"', 'viewBox="0 0 90 50"'));

    expect(await attribute(page, "svg", "viewBox")).toBe("0 0 90 50");

    await expect(page.getByTestId("doc-created")).toHaveText("0");
  });

  test("invalid text changes nothing and is reported, fixing it continues from the same tree", async ({ page }) => {
    await openPage(page, "/document.html");

    await page.getByTestId("doc-remember").click();

    const valid = await source(page);

    await edit(page, (text) => text.replace('r="18"/>', 'r="18"'));

    await expect(page.getByTestId("doc-error")).not.toBeEmpty();

    expect(await attribute(page, "#dot", "r")).toBe("18");

    await expect(page.getByTestId("doc-identity")).toHaveText("still the same element");

    // the broken text is not overwritten
    expect(await source(page)).not.toBe(valid);

    await edit(page, () => valid.replace('r="18"', 'r="30"'));

    await expect(page.getByTestId("doc-error")).toHaveText("");

    expect(await attribute(page, "#dot", "r")).toBe("30");

    await expect(page.getByTestId("doc-identity")).toHaveText("still the same element");
  });

  test("every text goes through the sanitiser", async ({ page }) => {
    const dialogs: string[] = [];

    page.on("dialog", async (dialog) => {
      dialogs.push(dialog.message());

      await dialog.dismiss();
    });

    await openPage(page, "/document.html");

    await edit(page, (text) => text.replace("</g>", '</g><script>window.__pwned=true;alert(1)</script><rect onclick="alert(2)" width="5" height="5" id="r"/>'));

    await expect(page.getByTestId("doc-sanitised")).toContainText("removed <script>");

    await expect(page.getByTestId("doc-sanitised")).toContainText("removed attribute onclick");

    const tree = await page.getByTestId("doc-canvas").evaluate((host) => (host.shadowRoot as ShadowRoot).innerHTML);

    expect(tree).not.toContain("<script");

    expect(tree).not.toContain("onclick");

    expect(tree).toContain('id="r"');

    expect(dialogs).toEqual([]);

    expect(await page.evaluate(() => (window as unknown as { __pwned?: boolean }).__pwned)).toBeUndefined();
  });

  test("a tool edit is written to the text, one event, no echo", async ({ page }) => {
    await openPage(page, "/document.html");

    await page.getByTestId("doc-remember").click();

    const events = Number(await page.getByTestId("doc-events").textContent());

    await page.getByTestId("doc-tool-move").click();

    await expect(page.getByTestId("doc-origin")).toHaveText("canvas");

    await expect(page.getByTestId("doc-events")).toHaveText(String(events + 1));

    expect(await source(page)).toContain('cx="50"');

    expect(await attribute(page, "#dot", "cx")).toBe("50");

    await expect(page.getByTestId("doc-identity")).toHaveText("still the same element");

    await page.getByTestId("doc-tool-color").click();

    expect(await source(page)).toContain('stroke="#d93025"');

    await expect(page.getByTestId("doc-events")).toHaveText(String(events + 2));
  });

  test("text typed after a tool edit continues from the tool's result", async ({ page }) => {
    await openPage(page, "/document.html");

    await page.getByTestId("doc-tool-move").click();

    await edit(page, (text) => text.replace('r="18"', 'r="9"'));

    expect(await attribute(page, "#dot", "cx")).toBe("50");

    expect(await attribute(page, "#dot", "r")).toBe("9");
  });

  test("what the text says and what the tree serialises to stay the same picture", async ({ page }) => {
    await openPage(page, "/document.html");

    await page.getByTestId("doc-tool-move").click();

    const text = await source(page);

    // the text written by the document is itself valid input giving the same tree: nothing created or removed
    await edit(page, () => `${text} `);

    await expect(page.getByTestId("doc-created")).toHaveText("0");

    await expect(page.getByTestId("doc-removed-nodes")).toHaveText("0");

    await expect(page.getByTestId("doc-error")).toHaveText("");
  });

  test("an attribute taken away and brought back sits where the text has it: the tree serialises to the identical text", async ({ page }) => {
    await openPage(page, "/document.html");

    const serialised = (): Promise<string> =>
      page.getByTestId("doc-canvas").evaluate((host) => new XMLSerializer().serializeToString((host.shadowRoot as ShadowRoot).querySelector("svg") as Element));

    await page.getByTestId("doc-remember").click();

    const before = await serialised();

    expect(before).toContain('<circle id="dot" cx="40" cy="50" r="18"/>');

    // first attributes of two elements go away ...
    await edit(page, (text) => text.replace('<circle id="dot" cx="40"', '<circle id="dot"').replace('<g id="group" fill="#1a73e8">', "<g>"));

    expect(await serialised()).toContain('<circle id="dot" cy="50" r="18"/>');

    // ... and come back (what an undo does): a morph alone would add them at the end
    await edit(page, (text) => text.replace('<circle id="dot"', '<circle id="dot" cx="40"').replace("<g>", '<g id="group" fill="#1a73e8">'));

    expect(await serialised()).toBe(before);

    // still morphed, not rebuilt
    await expect(page.getByTestId("doc-identity")).toHaveText("still the same element");

    // attributes written in another order are kept in that order too
    await edit(page, (text) => text.replace('<circle id="dot" cx="40" cy="50" r="18"/>', '<circle r="18" cy="50" id="dot" cx="40"/>'));

    expect(await serialised()).toContain('<circle r="18" cy="50" id="dot" cx="40"/>');

    await expect(page.getByTestId("doc-identity")).toHaveText("still the same element");
  });
});
