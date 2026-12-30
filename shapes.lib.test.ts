// Unit tests of shapes.lib.ts. Run only this file: node --test shapes.lib.test.ts
import { describe, it } from "node:test";
import assert from "node:assert";
import { parsePoints, shapeFromDrag, toPathData } from "./shapes.lib.ts";

const drag = (name: "rect" | "ellipse" | "line", x: number, y: number, change = {}) =>
  shapeFromDrag(name, { x: 10, y: 10 }, { x, y }, { constrain: false, centred: false, decimals: 1, ...change });

describe("shapes", () => {
  it("drawing in any direction, constrained, from the middle", () => {
    assert.deepStrictEqual(drag("rect", 4, 30), { x: "4", y: "10", width: "6", height: "20" });
    assert.deepStrictEqual(drag("rect", 4, 30, { constrain: true }), { x: "-10", y: "10", width: "20", height: "20" });
    assert.deepStrictEqual(drag("ellipse", 20, 14, { centred: true }), { cx: "10", cy: "10", rx: "10", ry: "4" });
    assert.deepStrictEqual(drag("line", 20, 11, { constrain: true }), { x1: "10", y1: "10", x2: "20", y2: "10" });
  });

  it("points", () => {
    assert.deepStrictEqual(parsePoints("1,2 3-4.5.5 7"), [{ x: 1, y: 2 }, { x: 3, y: -4.5 }, { x: 0.5, y: 7 }]); // prettier-ignore
    assert.deepStrictEqual(parsePoints("1 2 3"), [{ x: 1, y: 2 }]);
  });

  it("paths", () => {
    assert.strictEqual(toPathData("rect", { x: "1", y: "2", width: "3", height: "4" }), "M1 2 H4 V6 H1 Z");
    assert.match(toPathData("rect", { width: "10", height: "4", rx: "9" }) as string, /^M5 0 H5 A5 2 0 0 1 10 2/);
    assert.strictEqual(toPathData("polygon", { points: "0 0 1 1 2 0" }), "M0 0 L1 1 L2 0 Z");
    assert.strictEqual(toPathData("circle", { cx: "5", cy: "5", r: "0" }), null);
    assert.strictEqual(toPathData("polyline", { points: "1 1" }), null);
    assert.match(toPathData("circle", { cx: "5", cy: "5", r: "2" }) as string, /^M7 5 A2 2 0 0 1 5 7/);
  });
});
