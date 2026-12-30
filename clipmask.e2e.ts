/**
 * E2E of clipmask.html - case study of clipmask.lib.ts, measured on what the browser does with the clip:
 * which element is hit at a point of the drawing (a clipped away part of a shape is not hit), and where
 * a shape is painted.
 *   - M1 the rotated card is cut by the circle exactly where the circle stood
 *   - M2 released, the circle is back where it was; M5 nothing is left in <defs>; the file is as it started
 *   - mask: the same with a <mask>
 *   - several objects are wrapped in a group which carries the clip; released, the group is gone again
 *   - M3 a shared clip stays for the other object; M4 a second clip is refused; M6 ids are free ones
 *
 * Run all e2e tests:
 *   /bin/bash xx e2e
 *
 * Run only this file (headed locally, headless when CI=true or HEADLESS=true):
 *   ./node_modules/.bin/playwright test clipmask.e2e.ts
 *
 * Run single test from this file by title:
 *   ./node_modules/.bin/playwright test clipmask.e2e.ts -g "M1"
 *
 * Debug with inspector:
 *   ./node_modules/.bin/playwright test clipmask.e2e.ts --debug
 */
import { test, expect } from "@playwright/test";
import type { Page } from "@playwright/test";

import { openPage } from "./e2e.helpers.ts";

const source = async (page: Page): Promise<string> => {
  const value = await page.getByTestId("cm-source").textContent();

  return value || "";
};

/**
 * Id of the element of the drawing which is hit at a point given in the units of the drawing ("" = none).
 */
async function hitAt(page: Page, x: number, y: number): Promise<string> {
  await page.getByTestId("cm-canvas").scrollIntoViewIfNeeded();

  return page.getByTestId("cm-canvas").evaluate(
    (host, point) => {
      const shadow = host.shadowRoot as ShadowRoot;

      const matrix = (shadow.querySelector("svg") as SVGSVGElement).getScreenCTM() as DOMMatrix;

      const hit = shadow.elementsFromPoint(point.x * matrix.a + matrix.e, point.y * matrix.d + matrix.f).find((element) => element.localName !== "svg" && element.closest("svg") !== null);

      return hit === undefined ? "" : hit.getAttribute("id") || hit.localName;
    },
    { x, y },
  );
}

/**
 * The text of a drawing without the line breaks and indentation between its elements: an element taken
 * out and put back stands between the same elements, but the white space around it is not kept.
 */
const tight = (text: string): string => text.replace(/>\s+</g, "><");

async function boxOf(page: Page, id: string): Promise<number[]> {
  return page.getByTestId("cm-canvas").evaluate((host, name) => {
    const rect = ((host.shadowRoot as ShadowRoot).querySelector(`[id="${name}"]`) as Element).getBoundingClientRect();

    return [rect.left, rect.top, rect.width, rect.height].map((value) => Math.round(value * 100) / 100);
  }, id);
}

// the circle "window" is at 48,28 with radius 12; the card covers about 14..75 x 10..50
const inWindow: [number, number] = [48, 28];

const onCardOutside: [number, number] = [28, 22];

test.describe("clipmask.e2e.ts", () => {
  test("M1 and M2: the rotated card is cut where the circle stood; released, everything is as it was", async ({ page }) => {
    await openPage(page, "/clipmask.html");

    const initial = await source(page);

    const circle = await boxOf(page, "window");

    // before: the circle lies on the card
    expect(await hitAt(page, ...inWindow)).toBe("window");

    expect(await hitAt(page, ...onCardOutside)).toBe("card");

    await page.getByTestId("cm-clip").click();

    await expect(page.getByTestId("cm-message")).toHaveText("clipped");

    // "clip" is taken by the clip path of the file: the new one gets a free id (M6)
    const clipped = await source(page);

    expect(clipped).toContain('<rect id="card" x="0" y="0" width="50" height="30" fill="#1a73e8" transform="translate(20,10) rotate(12)" clip-path="url(#clip-2)"/>');

    expect(clipped).toMatch(/<clipPath id="clip-2"><circle id="window" cx="48" cy="28" r="12" fill="#ffffff" transform="[^"]+"\/><\/clipPath><\/defs>/);

    // the card is there only inside of the circle
    expect(await hitAt(page, ...inWindow)).toBe("card");

    expect(await hitAt(page, ...onCardOutside)).toBe("");

    // just inside and just outside of the rim of the circle, to the right of its centre
    expect(await hitAt(page, 58.5, 28)).toBe("card");

    expect(await hitAt(page, 61.5, 28)).toBe("");

    // the circle is not an object of the drawing any more: there is nothing to clip with
    await page.getByTestId("cm-clip").click();

    await expect(page.getByTestId("cm-message")).toHaveText("the selected objects are not in the same group");

    expect(await source(page)).toBe(clipped);

    await page.getByTestId("cm-release").click();

    await expect(page.getByTestId("cm-message")).toHaveText("released: window came back");

    // back where it was cutting, nothing left behind (M5): the same elements in the same order
    expect(await boxOf(page, "window")).toEqual(circle);

    expect(tight(await source(page))).toBe(tight(initial));

    expect(await hitAt(page, ...inWindow)).toBe("window");
  });

  test("mask: the same with a <mask>; the card shows where the white circle is", async ({ page }) => {
    await openPage(page, "/clipmask.html");

    const initial = await source(page);

    await page.getByTestId("cm-mask").click();

    const masked = await source(page);

    expect(masked).toContain('transform="translate(20,10) rotate(12)" mask="url(#mask)"/>');

    expect(masked).toMatch(/<mask id="mask"><circle id="window"[^>]*\/><\/mask>/);

    // the circle is no longer an object of the drawing
    expect(await hitAt(page, 48, 5)).toBe("");

    await page.getByTestId("cm-release").click();

    expect(tight(await source(page))).toBe(tight(initial));
  });

  test("several objects are wrapped in a group carrying the clip; released, the group is gone again", async ({ page }) => {
    await openPage(page, "/clipmask.html");

    const initial = await source(page);

    await page.getByTestId("cm-clip-pair").click();

    const clipped = await source(page);

    expect(clipped).toContain('<g clip-path="url(#clip-2)"><rect id="one" x="10" y="60" width="20" height="20" fill="#fbbc04"/><rect id="two" x="34" y="60" width="20" height="20" fill="#34a853"/></g>');

    // inside of the star both squares show, their far corners are cut away
    expect(await hitAt(page, 27, 72)).toBe("one");

    expect(await hitAt(page, 37, 72)).toBe("two");

    expect(await hitAt(page, 12, 62)).toBe("");

    expect(await hitAt(page, 52, 62)).toBe("");

    // the group is what carries the clip: released through it
    const back = await page.getByTestId("cm-canvas").evaluate(async (host) => {
      const module = await import("./clipmask.lib.js");

      const root = (host.shadowRoot as ShadowRoot).querySelector("svg") as SVGSVGElement;

      const group = root.querySelector("g[clip-path]") as Element;

      const result = module.release(group, "clip", { root, decimals: 3, freeId: (id: string) => `${id}-x` });

      return typeof result === "string" ? result : `${result.length}:${root.querySelectorAll("g").length}`;
    });

    // one shape came back, no group is left
    expect(back).toBe("1:0");

    const released = await page.getByTestId("cm-canvas").evaluate((host) => new XMLSerializer().serializeToString((host.shadowRoot as ShadowRoot).querySelector("svg") as Element));

    expect(tight(released)).toBe(tight(initial));
  });

  test("M3: a shared clip stays for the other object, a copy of its shape comes back", async ({ page }) => {
    await openPage(page, "/clipmask.html");

    // both bars are cut to the slot: their left ends are not there
    expect(await hitAt(page, 92, 64)).toBe("");

    expect(await hitAt(page, 100, 64)).toBe("first");

    expect(await hitAt(page, 100, 73)).toBe("second");

    await page.getByTestId("cm-release-shared").click();

    await expect(page.getByTestId("cm-message")).toHaveText("released: slot-2 came back");

    const after = await source(page);

    // the clip path is still there with its shape, for the second bar
    expect(after).toContain('<clipPath id="clip"><rect id="slot" x="95" y="62" width="50" height="14"/></clipPath>');

    expect(after).toContain('<rect id="first" x="90" y="55" width="60" height="12" fill="#ea4335"/><rect id="slot-2" x="95" y="62" width="50" height="14"/>');

    expect(after).toContain('<rect id="second" x="90" y="70" width="60" height="12" fill="#9334e6" clip-path="url(#clip)"/>');

    // the first bar is whole again, the second still cut
    expect(await hitAt(page, 92, 57)).toBe("first");

    expect(await hitAt(page, 92, 80)).toBe("");

    // M4: the second bar has a clip already. A shape put on top of it cannot become another one
    const refused = await page.getByTestId("cm-canvas").evaluate(async (host) => {
      const module = await import("./clipmask.lib.js");

      const root = (host.shadowRoot as ShadowRoot).querySelector("svg") as SVGSVGElement;

      const second = root.querySelector('[id="second"]') as Element;

      const lid = document.createElementNS("http://www.w3.org/2000/svg", "rect");

      lid.setAttribute("id", "lid");

      second.after(lid);

      const before = new XMLSerializer().serializeToString(root);

      const reason = module.assign([second, lid], "clip", { root, freeId: (id: string) => `${id}-x`, decimals: 3 });

      const same = before === new XMLSerializer().serializeToString(root);

      lid.remove();

      return `${reason}|${same}`;
    });

    expect(refused).toBe("second has a clip already: release it first|true");

    // nothing to release twice
    await page.getByTestId("cm-release-shared").click();

    await expect(page.getByTestId("cm-message")).toHaveText("it has no clip of this drawing");
  });
});
