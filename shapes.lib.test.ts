/**
 * Unit tests of shapes.lib.ts (pure core): geometry of a new shape from a drag (direction, shift, alt),
 * shapes of no size, validation of geometry values, and the outline of every primitive as path data.
 *
 * Run only this file:
 *   NODE_OPTIONS= node --test shapes.lib.test.ts
 */
import { describe, it } from "node:test";
import assert from "node:assert";

import { geometryBlocker, hasSize, isShape, parsePoints, shapeFromDrag, shapeToPath } from "./shapes.lib.ts";

const d = (tag: string, attributes: Record<string, string>, decimals = 2): string => {
  const result = shapeToPath(tag, attributes, decimals);

  return result.ok ? result.d : `refused: ${result.reason}`;
};

describe("shapes.lib.test.ts: drawing", () => {
  it("rect from a drag down and to the right", () => {
    assert.deepStrictEqual(shapeFromDrag("rect", { x: 10, y: 20 }, { x: 40, y: 30 }), { x: 10, y: 20, width: 30, height: 10 });
  });

  it("H2: a drag up and to the left gives the same rect, never a negative size", () => {
    assert.deepStrictEqual(shapeFromDrag("rect", { x: 40, y: 30 }, { x: 10, y: 20 }), { x: 10, y: 20, width: 30, height: 10 });

    assert.deepStrictEqual(shapeFromDrag("ellipse", { x: 40, y: 30 }, { x: 10, y: 20 }), { cx: 25, cy: 25, rx: 15, ry: 5 });
  });

  it("shift: a square, a circle, in the direction of the drag", () => {
    assert.deepStrictEqual(shapeFromDrag("rect", { x: 10, y: 10 }, { x: 40, y: 20 }, { constrain: true }), { x: 10, y: 10, width: 30, height: 30 });

    assert.deepStrictEqual(shapeFromDrag("rect", { x: 10, y: 10 }, { x: 0, y: -20 }, { constrain: true }), { x: -20, y: -20, width: 30, height: 30 });

    assert.deepStrictEqual(shapeFromDrag("ellipse", { x: 0, y: 0 }, { x: 20, y: 6 }, { constrain: true }), { cx: 10, cy: 10, rx: 10, ry: 10 });
  });

  it("alt: the press is the centre", () => {
    assert.deepStrictEqual(shapeFromDrag("rect", { x: 50, y: 50 }, { x: 60, y: 45 }, { fromCentre: true }), { x: 40, y: 45, width: 20, height: 10 });

    assert.deepStrictEqual(shapeFromDrag("ellipse", { x: 50, y: 50 }, { x: 60, y: 45 }, { fromCentre: true }), { cx: 50, cy: 50, rx: 10, ry: 5 });

    assert.deepStrictEqual(shapeFromDrag("ellipse", { x: 50, y: 50 }, { x: 60, y: 45 }, { fromCentre: true, constrain: true }), { cx: 50, cy: 50, rx: 10, ry: 10 });
  });

  it("a line keeps its direction", () => {
    assert.deepStrictEqual(shapeFromDrag("line", { x: 40, y: 30 }, { x: 10, y: 20 }), { x1: 40, y1: 30, x2: 10, y2: 20 });
  });

  it("H1: a shape of no size is not a shape", () => {
    assert.strictEqual(hasSize("rect", { x: 1, y: 1, width: 0, height: 5 }), false);

    assert.strictEqual(hasSize("rect", { x: 1, y: 1, width: 5, height: 5 }), true);

    assert.strictEqual(hasSize("ellipse", { cx: 1, cy: 1, rx: 5, ry: 0 }), false);

    assert.strictEqual(hasSize("line", { x1: 1, y1: 1, x2: 1, y2: 1 }), false);

    // a horizontal line has no height and is still a line
    assert.strictEqual(hasSize("line", { x1: 1, y1: 1, x2: 9, y2: 1 }), true);
  });
});

describe("shapes.lib.test.ts: values", () => {
  it("what is a basic shape", () => {
    for (const tag of ["rect", "circle", "ellipse", "line", "polyline", "polygon"]) {
      assert.strictEqual(isShape(tag), true);
    }

    assert.strictEqual(isShape("path"), false);

    assert.strictEqual(isShape("g"), false);
  });

  it("geometry values: numbers, sizes not negative, only the attributes of that shape", () => {
    assert.strictEqual(geometryBlocker("rect", "x", "-5.5"), "");

    assert.strictEqual(geometryBlocker("rect", "width", "10"), "");

    assert.strictEqual(geometryBlocker("rect", "rx", ""), "");

    assert.strictEqual(geometryBlocker("rect", "width", "-1"), "width cannot be negative");

    assert.strictEqual(geometryBlocker("circle", "r", "abc"), "r has to be a number");

    assert.strictEqual(geometryBlocker("circle", "width", "5"), "<circle> has no width");

    assert.strictEqual(geometryBlocker("polygon", "points", "0,0 10,0 5,8"), "");

    assert.strictEqual(geometryBlocker("polygon", "points", "0,0 ten,0"), "points are pairs of numbers");
  });

  it("points: commas and spaces, an odd last number is dropped", () => {
    assert.deepStrictEqual(parsePoints("0,0 10,0 5,8"), [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 5, y: 8 },
    ]);

    assert.deepStrictEqual(parsePoints(" 0 0 , 10 0  7 "), [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
    ]);

    assert.deepStrictEqual(parsePoints(""), []);

    assert.strictEqual(parsePoints("0,0 x,1"), null);
  });
});

describe("shapes.lib.test.ts: outline as path", () => {
  it("rect", () => {
    assert.strictEqual(d("rect", { x: "10", y: "20", width: "30", height: "10" }), "M10 20 H40 V30 H10 Z");

    // x and y missing: zero
    assert.strictEqual(d("rect", { width: "4", height: "2" }), "M0 0 H4 V2 H0 Z");
  });

  it("H4: rounded rect keeps true arcs, starts after the first corner, goes clockwise", () => {
    assert.strictEqual(d("rect", { x: "0", y: "0", width: "20", height: "10", rx: "3", ry: "2" }), "M3 0 H17 A3 2 0 0 1 20 2 V8 A3 2 0 0 1 17 10 H3 A3 2 0 0 1 0 8 V2 A3 2 0 0 1 3 0 Z");
  });

  it("H4: one radius given: the other takes its value; too big a radius is cut to half of the side", () => {
    assert.strictEqual(d("rect", { width: "20", height: "10", rx: "3" }), "M3 0 H17 A3 3 0 0 1 20 3 V7 A3 3 0 0 1 17 10 H3 A3 3 0 0 1 0 7 V3 A3 3 0 0 1 3 0 Z");

    assert.strictEqual(d("rect", { width: "20", height: "10", ry: "3", rx: "auto" }), d("rect", { width: "20", height: "10", rx: "3" }));

    assert.strictEqual(d("rect", { width: "20", height: "10", rx: "50" }), "M10 0 H10 A10 5 0 0 1 20 5 V5 A10 5 0 0 1 10 10 H10 A10 5 0 0 1 0 5 V5 A10 5 0 0 1 10 0 Z");
  });

  it("circle and ellipse: four arcs from the right most point, clockwise", () => {
    assert.strictEqual(d("circle", { cx: "10", cy: "10", r: "5" }), "M15 10 A5 5 0 0 1 10 15 A5 5 0 0 1 5 10 A5 5 0 0 1 10 5 A5 5 0 0 1 15 10 Z");

    assert.strictEqual(d("ellipse", { cx: "0", cy: "0", rx: "4", ry: "2" }), "M4 0 A4 2 0 0 1 0 2 A4 2 0 0 1 -4 0 A4 2 0 0 1 0 -2 A4 2 0 0 1 4 0 Z");
  });

  it("line, polyline, polygon", () => {
    assert.strictEqual(d("line", { x1: "1", y1: "2", x2: "3", y2: "4" }), "M1 2 L3 4");

    assert.strictEqual(d("polyline", { points: "0,0 10,0 5,8" }), "M0 0 L10 0 L5 8");

    assert.strictEqual(d("polygon", { points: "0,0 10,0 5,8" }), "M0 0 L10 0 L5 8 Z");
  });

  it("numbers are written with the given precision", () => {
    assert.strictEqual(d("line", { x1: "1.23456", y1: "2", x2: "3.5", y2: "4" }, 2), "M1.23 2 L3.5 4");

    assert.strictEqual(d("line", { x1: "1.23456", y1: "2", x2: "3.5", y2: "4" }, 0), "M1 2 L4 4");
  });

  it("px is a plain unit", () => {
    assert.strictEqual(d("rect", { width: "4px", height: "2px" }), "M0 0 H4 V2 H0 Z");
  });

  it("H6: percent and other units are refused, with the attribute", () => {
    assert.strictEqual(d("rect", { width: "50%", height: "10" }), 'refused: width="50%" is not a plain number of units');

    assert.strictEqual(d("circle", { r: "2em" }), 'refused: r="2em" is not a plain number of units');

    assert.strictEqual(d("line", { x1: "1mm", y1: "0", x2: "0", y2: "0" }), 'refused: x1="1mm" is not a plain number of units');
  });

  it("nothing to draw, or not a shape: refused", () => {
    assert.strictEqual(d("rect", { width: "0", height: "10" }), "refused: it has no size");

    assert.strictEqual(d("circle", { cx: "1", cy: "1" }), "refused: it has no size");

    assert.strictEqual(d("polygon", { points: "" }), "refused: its points cannot be read");

    assert.strictEqual(d("path", { d: "M0 0" }), "refused: <path> is not a basic shape");
  });
});
