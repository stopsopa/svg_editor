/**
 * E2E of sanitize.html - case study of sanitize.lib.ts, the security gate of the editor.
 * Pins the allowlist with fixtures (sanitize.fixtures.ts):
 *   - one hostile document per attack vector: no dialog appears, no code runs, no request leaves the page,
 *     the vector is absent from the cleaned document and from the rendered tree, and it is reported as removed
 *   - one harmless document per kind of element: everything survives and nothing is reported
 *
 * Run all e2e tests:
 *   /bin/bash xx e2e
 *
 * Run only this file (headed locally, headless when CI=true or HEADLESS=true):
 *   ./node_modules/.bin/playwright test sanitize.e2e.ts
 *
 * Run single test from this file by title:
 *   ./node_modules/.bin/playwright test sanitize.e2e.ts -g "foreignobject"
 *
 * Debug with inspector:
 *   ./node_modules/.bin/playwright test sanitize.e2e.ts --debug
 */
import { test, expect } from "@playwright/test";
import type { Page } from "@playwright/test";

import { openPage } from "./e2e.helpers.ts";
import { attacks, harmless } from "./sanitize.fixtures.ts";

type Watch = { dialogs: string[]; outside: string[] };

function watch(page: Page): Watch {
  const seen: Watch = { dialogs: [], outside: [] };

  page.on("dialog", async (dialog) => {
    seen.dialogs.push(dialog.message());

    await dialog.dismiss();
  });

  page.on("request", (request) => {
    const host = new URL(request.url()).hostname;

    // the page itself loads only from its own server and the font from rsms.me
    if (host !== "localhost" && host !== "rsms.me" && !request.url().startsWith("data:")) {
      seen.outside.push(request.url());
    }
  });

  return seen;
}

async function removed(page: Page): Promise<{ kind: string | null; name: string | null }[]> {
  return page.locator('[data-testid="sz-removed"] li[data-kind]').evaluateAll((items) => items.map((item) => ({ kind: item.getAttribute("data-kind"), name: item.getAttribute("data-name") })));
}

test.describe("sanitize.e2e.ts: attacks", () => {
  for (const attack of attacks) {
    test(`${attack.id}: ${attack.label}`, async ({ page }) => {
      const seen = watch(page);

      await openPage(page, "/sanitize.html");

      await page.getByTestId(`sz-attack-${attack.id}`).click();

      await expect(page.getByTestId("sz-render")).toHaveAttribute("data-preset", `attack-${attack.id}`);

      await expect(page.getByTestId("sz-render")).toHaveAttribute("data-state", "ok");

      // give anything which would run a moment to run
      await page.mouse.move(400, 500);

      await page.getByTestId("sz-render").click({ position: { x: 160, y: 96 }, force: true });

      await page.waitForTimeout(300);

      expect(seen.dialogs, "no dialog").toEqual([]);

      expect(seen.outside, "no request outside").toEqual([]);

      expect(await page.evaluate(() => (window as unknown as { __pwned?: boolean }).__pwned), "no code ran").toBeUndefined();

      const clean = (await page.getByTestId("sz-clean").textContent()) || "";

      // the rendered tree, as the browser holds it
      const rendered = await page.getByTestId("sz-render").evaluate((host) => (host.shadowRoot as ShadowRoot).innerHTML);

      for (const piece of attack.gone) {
        expect(clean, `clean document without ${piece}`).not.toContain(piece);

        expect(rendered.toLowerCase(), `rendered tree without ${piece}`).not.toContain(piece.toLowerCase());
      }

      const list = await removed(page);

      for (const expected of attack.removed) {
        expect(
          list.some((item) => item.kind === expected.kind && (item.name || "").toLowerCase() === expected.name.toLowerCase()),
          `reported as removed: ${expected.kind} ${expected.name} (got ${JSON.stringify(list)})`,
        ).toBe(true);
      }

      // the harmless shape of the document is still drawn
      expect(rendered).toContain("<path");
    });
  }
});

test.describe("sanitize.e2e.ts: harmless documents survive", () => {
  for (const document of harmless) {
    test(`${document.id}: ${document.label}`, async ({ page }) => {
      const seen = watch(page);

      await openPage(page, "/sanitize.html");

      await page.getByTestId(`sz-harmless-${document.id}`).click();

      await expect(page.getByTestId("sz-render")).toHaveAttribute("data-preset", `harmless-${document.id}`);

      await expect(page.getByTestId("sz-count"), `removed: ${JSON.stringify(await removed(page))}`).toHaveText("0");

      const clean = (await page.getByTestId("sz-clean").textContent()) || "";

      for (const piece of document.stays) {
        expect(clean, `clean document keeps ${piece}`).toContain(piece);
      }

      for (const selector of document.kept) {
        const count = await page.getByTestId("sz-render").evaluate((host, css) => (host.shadowRoot as ShadowRoot).querySelectorAll(css).length, selector);

        expect(count, `rendered tree keeps ${selector}`).toBeGreaterThan(0);
      }

      expect(seen.dialogs).toEqual([]);

      expect(seen.outside).toEqual([]);
    });
  }
});

test.describe("sanitize.e2e.ts: input which is not an svg", () => {
  test("broken xml is reported and the last good drawing stays", async ({ page }) => {
    await openPage(page, "/sanitize.html");

    await page.getByTestId("sz-harmless-shapes").click();

    const before = await page.getByTestId("sz-render").evaluate((host) => (host.shadowRoot as ShadowRoot).innerHTML);

    await page.getByTestId("sz-input").fill('<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0"');

    await expect(page.getByTestId("sz-render")).toHaveAttribute("data-state", "error");

    await expect(page.getByTestId("sz-error")).not.toBeEmpty();

    expect(await page.getByTestId("sz-render").evaluate((host) => (host.shadowRoot as ShadowRoot).innerHTML)).toBe(before);
  });

  test("a document which is not svg, html pretending to be one, and nothing at all", async ({ page }) => {
    const seen = watch(page);

    await openPage(page, "/sanitize.html");

    await page.getByTestId("sz-input").fill("<html><body><script>window.__pwned=true;alert(1)</script></body></html>");

    await expect(page.getByTestId("sz-error")).toContainText("root element has to be <svg>");

    await page.getByTestId("sz-input").fill('<svg><script>window.__pwned=true;alert(1)</script><path d="M0 0"/></svg>');

    await expect(page.getByTestId("sz-error")).toContainText("svg namespace");

    await page.getByTestId("sz-input").fill("   ");

    await expect(page.getByTestId("sz-error")).toContainText("empty");

    expect(seen.dialogs).toEqual([]);

    expect(await page.evaluate(() => (window as unknown as { __pwned?: boolean }).__pwned)).toBeUndefined();
  });
});
