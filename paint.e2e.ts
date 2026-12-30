/**
 * E2E of paint.html - case study of paint.lib.ts: gradients as the fill of a shape.
 *   - a plain colour becomes a gradient made from it, with an id of its own (G4); linear <-> radial keeps the stops
 *   - a click on the strip adds a stop coloured as the gradient is there; stops are edited and removed
 *   - G2 an offset past a neighbour is held back; G3 the last two stops stay
 *   - G5 back to a plain colour removes the gradient and an emptied <defs>
 *   - G1 a shared gradient is announced; a copy for this shape leaves the other one as it was
 *   - G6 borrowed stops become stops of its own before they can be edited
 *
 * Run all e2e tests:
 *   /bin/bash xx e2e
 *
 * Run only this file (headed locally, headless when CI=true or HEADLESS=true):
 *   ./node_modules/.bin/playwright test paint.e2e.ts
 *
 * Run single test from this file by title:
 *   ./node_modules/.bin/playwright test paint.e2e.ts -g "G1"
 *
 * Debug with inspector:
 *   ./node_modules/.bin/playwright test paint.e2e.ts --debug
 */
import { test, expect } from "@playwright/test";
import type { Page } from "@playwright/test";

import { openPage } from "./e2e.helpers.ts";

const text = async (page: Page): Promise<string> => {
  const value = await page.getByTestId("pa-source").textContent();

  return value || "";
};

const SHARED = '<linearGradient id="shared"><stop offset="0" stop-color="#fbbc04"/><stop offset="1" stop-color="#ea4335"/></linearGradient>';

async function setField(page: Page, testId: string, value: string): Promise<void> {
  await page.getByTestId(testId).fill(value);

  await page.getByTestId(testId).blur();
}

test.describe("paint.e2e.ts", () => {
  test("a plain colour becomes a gradient made from it; linear and radial keep the stops; G4 ids are free ones", async ({ page }) => {
    await openPage(page, "/paint.html");

    await expect(page.getByTestId("pa-panel")).toHaveAttribute("data-kind", "none");

    await expect(page.getByTestId("pa-kind-solid")).toHaveAttribute("aria-pressed", "true");

    await page.getByTestId("pa-kind-linear").click();

    await expect(page.getByTestId("pa-panel")).toHaveAttribute("data-kind", "linear");

    const made = await text(page);

    // from the colour the shape had, to white
    expect(made).toContain('<linearGradient id="linear"><stop offset="0" stop-color="#1a73e8"/><stop offset="1" stop-color="#ffffff"/></linearGradient></defs>');

    expect(made).toContain('<rect id="plain" x="10" y="10" width="40" height="70" fill="url(#linear)"/>');

    await expect(page.getByTestId("pa-info")).toHaveText("#linear");

    // radial: another element, the same stops, the linear one is gone
    await page.getByTestId("pa-kind-radial").click();

    const radial = await text(page);

    expect(radial).toContain('<radialGradient id="radial"><stop offset="0" stop-color="#1a73e8"/><stop offset="1" stop-color="#ffffff"/></radialGradient></defs>');

    expect(radial).not.toContain('id="linear"');

    expect(radial).toContain('fill="url(#radial)"/>');

    await expect(page.getByTestId("pa-r")).toHaveValue("0.5");

    // a second shape made linear while "linear" is free again, then a third: each its own id
    await page.getByTestId("pa-kind-linear").click();

    await page.getByTestId("pa-target-first").click();

    await page.getByTestId("pa-kind-radial").click();

    await page.getByTestId("pa-kind-linear").click();

    const ids = [...(await text(page)).matchAll(/<(?:linear|radial)Gradient id="([^"]+)"/g)].map((match) => match[1]);

    expect(new Set(ids).size).toBe(ids.length);

    expect(ids).toContain("linear");

    expect(ids).toContain("linear-2");
  });

  test("stops: a click on the strip adds one with the colour found there; colour and offset are edited; G2 and G3", async ({ page }) => {
    await openPage(page, "/paint.html");

    await page.getByTestId("pa-kind-linear").click();

    const strip = page.getByTestId("pa-strip");

    const box = (await strip.boundingBox()) as { x: number; y: number; width: number; height: number };

    // in the middle
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);

    await expect(page.getByTestId("pa-offset-1")).toHaveValue("0.5");

    // half way from #1a73e8 to #ffffff
    await expect(page.getByTestId("pa-color-1")).toHaveValue("#8db9f4");

    expect(await text(page)).toContain('<stop offset="0" stop-color="#1a73e8"/><stop offset="0.5" stop-color="#8db9f4"/><stop offset="1" stop-color="#ffffff"/>');

    await setField(page, "pa-color-1", "tomato");

    await setField(page, "pa-offset-1", "25%");

    expect(await text(page)).toContain('<stop offset="0.25" stop-color="tomato"/>');

    // G2: past its neighbour it is held at the neighbour; nonsense is refused
    await setField(page, "pa-offset-0", "0.9");

    await expect(page.getByTestId("pa-offset-0")).toHaveValue("0.25");

    await setField(page, "pa-offset-2", "wide");

    await expect(page.getByTestId("pa-warning")).toHaveText("an offset is a number from 0 to 1, or a percentage");

    await expect(page.getByTestId("pa-offset-2")).toHaveValue("1");

    await setField(page, "pa-color-2", "nope");

    await expect(page.getByTestId("pa-warning")).toHaveText('"nope" is not a colour');

    await expect(page.getByTestId("pa-color-2")).toHaveValue("#ffffff");

    // G3: three stops -> two is fine, two -> one is not
    await page.getByTestId("pa-remove-1").click();

    await expect(page.getByTestId("pa-stop-2")).toHaveCount(0);

    const two = await text(page);

    await page.getByTestId("pa-remove-0").click();

    await expect(page.getByTestId("pa-warning")).toHaveText("a gradient needs at least two stops");

    expect(await text(page)).toBe(two);
  });

  test("the direction is edited in the units the gradient declares", async ({ page }) => {
    await openPage(page, "/paint.html");

    await page.getByTestId("pa-kind-linear").click();

    await expect(page.getByTestId("pa-vector")).toContainText("parts of the box of the shape");

    // the defaults of svg: left to right
    await expect(page.getByTestId("pa-x2")).toHaveValue("1");

    await expect(page.getByTestId("pa-y2")).toHaveValue("0");

    await setField(page, "pa-x2", "0");

    await setField(page, "pa-y2", "1");

    expect(await text(page)).toContain('<linearGradient id="linear" x2="0" y2="1">');

    await setField(page, "pa-x1", "left");

    await expect(page.getByTestId("pa-warning")).toHaveText("x1 is a number");
  });

  test("G5: back to a plain colour removes the gradient, and a <defs> it leaves empty", async ({ page }) => {
    await openPage(page, "/paint.html");

    const initial = await text(page);

    await page.getByTestId("pa-kind-linear").click();

    await page.getByTestId("pa-kind-solid").click();

    // the first stop is the colour again, nothing is left behind
    expect(await text(page)).toBe(initial);

    // in a drawing without definitions the <defs> made for the gradient goes with it
    const bare = await page.getByTestId("pa-canvas").evaluate((host) => {
      const root = (host.shadowRoot as ShadowRoot).querySelector("svg") as SVGSVGElement;

      for (const id of ["first", "second", "linked"]) {
        (root.querySelector(`rect[id="${id}"]`) as Element).remove();
      }

      (root.querySelector("defs") as Element).remove();

      return root.querySelectorAll("defs").length;
    });

    expect(bare).toBe(0);

    await page.getByTestId("pa-kind-radial").click();

    expect(await text(page)).toContain("<defs><radialGradient");

    await page.getByTestId("pa-kind-solid").click();

    expect(await text(page)).not.toContain("defs");
  });

  test("G1: a shared gradient is announced; a copy for this shape leaves the other one as it was", async ({ page }) => {
    await openPage(page, "/paint.html");

    await page.getByTestId("pa-target-first").click();

    await expect(page.getByTestId("pa-info")).toHaveAttribute("data-users", "2");

    await expect(page.getByTestId("pa-info")).toContainText("#shared is used by 2 shapes: a change here changes all of them.");

    await page.getByTestId("pa-detach").click();

    const detached = await text(page);

    expect(detached).toContain(`${SHARED}<linearGradient id="shared-2"><stop offset="0" stop-color="#fbbc04"/><stop offset="1" stop-color="#ea4335"/></linearGradient>`);

    expect(detached).toContain('<rect id="first" x="60" y="10" width="40" height="30" fill="url(#shared-2)"/>');

    expect(detached).toContain('<rect id="second" x="60" y="50" width="40" height="30" fill="url(#shared)"/>');

    await expect(page.getByTestId("pa-info")).toHaveText("#shared-2");

    await expect(page.getByTestId("pa-detach")).toHaveCount(0);

    // now a change is this shape's alone
    await setField(page, "pa-color-0", "#000000");

    const changed = await text(page);

    expect(changed).toContain(SHARED);

    expect(changed).toContain('<linearGradient id="shared-2"><stop offset="0" stop-color="#000000"/>');

    // going back to a colour: the shared one is still used by the second square and stays
    await page.getByTestId("pa-kind-solid").click();

    expect(await text(page)).toContain(SHARED);

    expect(await text(page)).not.toContain("shared-2");
  });

  test("G6: stops borrowed from another gradient become its own before they are edited", async ({ page }) => {
    await openPage(page, "/paint.html");

    await page.getByTestId("pa-target-linked").click();

    await expect(page.getByTestId("pa-borrowed")).toContainText("Its stops are those of #base.");

    // nothing to edit yet
    await expect(page.getByTestId("pa-strip")).toHaveCount(0);

    await page.getByTestId("pa-own-stops").click();

    const own = await text(page);

    // the same stops, written into it; its direction is kept; the other gradient is untouched
    expect(own).toContain('<linearGradient id="link" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#34a853"/><stop offset="1" stop-color="#ffffff"/></linearGradient>');

    expect(own).toContain('<linearGradient id="base"><stop offset="0" stop-color="#34a853"/><stop offset="1" stop-color="#ffffff"/></linearGradient>');

    await setField(page, "pa-color-0", "#000000");

    expect(await text(page)).toContain('<linearGradient id="base"><stop offset="0" stop-color="#34a853"/>');

    expect(await text(page)).toContain('<linearGradient id="link" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000000"/>');
  });
});
