/**
 * Unit tests of paint.lib.ts (pure core): offsets of stops, their order, adding a stop with the colour
 * the gradient has there, removing, moving between neighbours, the css preview.
 *
 * Run only this file:
 *   NODE_OPTIONS= node --test paint.lib.test.ts
 */
import { describe, it } from "node:test";
import assert from "node:assert";

import { addStop, formatOffset, mix, moveStop, orderStops, parseOffset, previewCss, removeBlocker } from "./paint.lib.ts";
import type { Stop } from "./paint.lib.ts";

const two: Stop[] = [
  { offset: 0, color: "#000000", opacity: 1 },
  { offset: 1, color: "#ffffff", opacity: 1 },
];

describe("paint.lib.test.ts", () => {
  it("offsets: numbers and percentages, kept inside of 0..1", () => {
    assert.strictEqual(parseOffset("0.25"), 0.25);

    assert.strictEqual(parseOffset("50%"), 0.5);

    assert.strictEqual(parseOffset(" 1 "), 1);

    assert.strictEqual(parseOffset("150%"), 1);

    assert.strictEqual(parseOffset("-0.2"), 0);

    assert.strictEqual(parseOffset("abc"), 0);

    assert.strictEqual(parseOffset(""), 0);

    assert.strictEqual(parseOffset(null), 0);
  });

  it("offsets are written short", () => {
    assert.strictEqual(formatOffset(0.5), "0.5");

    assert.strictEqual(formatOffset(1 / 3), "0.333");

    assert.strictEqual(formatOffset(1.7), "1");

    assert.strictEqual(formatOffset(0), "0");
  });

  it("G2: stops as the browser draws them: no offset smaller than the one before", () => {
    const stops: Stop[] = [
      { offset: 0.5, color: "#a00000", opacity: 1 },
      { offset: 0.2, color: "#00a000", opacity: 1 },
      { offset: 1.4, color: "#0000a0", opacity: 1 },
    ];

    assert.deepStrictEqual(
      orderStops(stops).map((stop) => stop.offset),
      [0.5, 0.5, 1],
    );

    // the given list is not changed
    assert.strictEqual(stops[1].offset, 0.2);
  });

  it("mixing two hex colours; anything else stays the first one", () => {
    assert.strictEqual(mix("#000000", "#ffffff", 0.5), "#808080");

    assert.strictEqual(mix("#ff0000", "#0000ff", 0.25), "#bf0040");

    assert.strictEqual(mix("#ff0000", "#0000ff", 0), "#ff0000");

    assert.strictEqual(mix("red", "#0000ff", 0.5), "red");
  });

  it("a stop added between two gets the colour the gradient has there", () => {
    const result = addStop(two, 0.5);

    assert.strictEqual(result.index, 1);

    assert.deepStrictEqual(result.stops, [
      { offset: 0, color: "#000000", opacity: 1 },
      { offset: 0.5, color: "#808080", opacity: 1 },
      { offset: 1, color: "#ffffff", opacity: 1 },
    ]);
  });

  it("opacity is carried through too", () => {
    const fading: Stop[] = [
      { offset: 0, color: "#ff0000", opacity: 1 },
      { offset: 1, color: "#ff0000", opacity: 0 },
    ];

    assert.deepStrictEqual(addStop(fading, 0.25).stops[1], { offset: 0.25, color: "#ff0000", opacity: 0.75 });
  });

  it("a stop added past the ends repeats the nearest one", () => {
    const inner: Stop[] = [
      { offset: 0.2, color: "#111111", opacity: 1 },
      { offset: 0.8, color: "#999999", opacity: 1 },
    ];

    assert.deepStrictEqual(addStop(inner, 0.1), { stops: [{ offset: 0.1, color: "#111111", opacity: 1 }, ...inner], index: 0 });

    assert.deepStrictEqual(addStop(inner, 0.9).stops[2], { offset: 0.9, color: "#999999", opacity: 1 });

    assert.deepStrictEqual(addStop([], 0.5).stops, [{ offset: 0.5, color: "#000000", opacity: 1 }]);
  });

  it("G3: two stops are the least", () => {
    assert.strictEqual(removeBlocker(two), "a gradient needs at least two stops");

    assert.strictEqual(removeBlocker(addStop(two, 0.5).stops), "");
  });

  it("a moved stop stays between its neighbours", () => {
    const three = addStop(two, 0.5).stops;

    assert.strictEqual(moveStop(three, 1, 0.3)[1].offset, 0.3);

    assert.strictEqual(moveStop(three, 1, 5)[1].offset, 1);

    assert.strictEqual(moveStop(three, 1, -1)[1].offset, 0);

    assert.strictEqual(moveStop(three, 0, 0.9)[0].offset, 0.5);

    assert.strictEqual(moveStop(three, 2, 0.1)[2].offset, 0.5);
  });

  it("preview as a css gradient, opacity as rgba", () => {
    assert.strictEqual(previewCss(two), "linear-gradient(to right, #000000 0%, #ffffff 100%)");

    assert.strictEqual(previewCss([{ offset: 0, color: "#ff0000", opacity: 0.5 }, two[1]]), "linear-gradient(to right, rgba(255, 0, 0, 0.5) 0%, #ffffff 100%)");

    assert.strictEqual(previewCss([{ offset: 0.25, color: "red", opacity: 1 }, two[1]]), "linear-gradient(to right, red 25%, #ffffff 100%)");

    assert.strictEqual(previewCss([]), "none");
  });
});
