/**
 * Unit tests of intersect.lib.ts: crossings of straight pieces (all the special cases), of whole paths
 * (lines, curves, arcs, closed paths) and of a path with itself.
 *
 * Run only this file:
 *   NODE_OPTIONS= node --test intersect.lib.test.ts
 */
import { describe, it } from "node:test";
import assert from "node:assert";

import type { Point } from "./geometry.lib.ts";
import { intersections, mergeNear, segmentCrossing, segmentsOf, selfIntersections } from "./intersect.lib.ts";

const seg = (ax: number, ay: number, bx: number, by: number) => ({ a: { x: ax, y: ay }, b: { x: bx, y: by } });

const rounded = (points: Point[]): string[] => points.map((point) => `${Math.round(point.x * 100) / 100},${Math.round(point.y * 100) / 100}`).sort();

describe("intersect.lib.test.ts: two straight pieces", () => {
  it("crossing in the middle", () => {
    assert.deepStrictEqual(segmentCrossing(seg(0, 0, 10, 10), seg(0, 10, 10, 0), 1e-6), [{ x: 5, y: 5 }]);
  });

  it("apart: would cross only if they were longer", () => {
    assert.deepStrictEqual(segmentCrossing(seg(0, 0, 4, 4), seg(0, 10, 10, 0), 1e-6), []);

    assert.deepStrictEqual(segmentCrossing(seg(0, 0, 10, 0), seg(0, 1, 10, 1), 1e-6), []);
  });

  it("I2: an end lying on the other piece is a meeting", () => {
    assert.deepStrictEqual(segmentCrossing(seg(0, 0, 10, 0), seg(5, 0, 5, 10), 1e-6), [{ x: 5, y: 0 }]);

    assert.deepStrictEqual(segmentCrossing(seg(0, 0, 10, 0), seg(10, 0, 20, 10), 1e-6), [{ x: 10, y: 0 }]);
  });

  it("I3: pieces on one line share a stretch (its two ends), a point, or nothing", () => {
    assert.deepStrictEqual(segmentCrossing(seg(0, 0, 10, 0), seg(4, 0, 20, 0), 1e-6), [
      { x: 4, y: 0 },
      { x: 10, y: 0 },
    ]);

    // the second inside of the first, pointing the other way
    assert.deepStrictEqual(rounded(segmentCrossing(seg(0, 0, 10, 0), seg(8, 0, 2, 0), 1e-6)), ["2,0", "8,0"]);

    assert.deepStrictEqual(segmentCrossing(seg(0, 0, 10, 0), seg(10, 0, 20, 0), 1e-6), [{ x: 10, y: 0 }]);

    assert.deepStrictEqual(segmentCrossing(seg(0, 0, 10, 0), seg(11, 0, 20, 0), 1e-6), []);
  });

  it("I1: near points are one point", () => {
    assert.deepStrictEqual(
      mergeNear(
        [
          { x: 5, y: 5 },
          { x: 5.001, y: 5 },
          { x: 9, y: 9 },
        ],
        0.01,
      ),
      [
        { x: 5, y: 5 },
        { x: 9, y: 9 },
      ],
    );
  });
});

describe("intersect.lib.test.ts: two paths", () => {
  it("two lines", () => {
    assert.deepStrictEqual(intersections("M0 0 L10 10", "M0 10 L10 0", 0.01), [{ x: 5, y: 5 }]);

    assert.deepStrictEqual(intersections("M0 0 L10 10", "M20 0 L30 10", 0.01), []);
  });

  it("I1: a crossing exactly at a corner of one path is found once", () => {
    assert.deepStrictEqual(intersections("M0 0 L5 5 L10 0", "M5 -5 L5 10", 0.01), [{ x: 5, y: 5 }]);
  });

  it("I2: a corner touching a line", () => {
    assert.deepStrictEqual(rounded(intersections("M0 0 L10 0", "M2 5 L5 0 L8 5", 0.01)), ["5,0"]);
  });

  it("I4: the closing line of a closed path is a side like the others", () => {
    // a triangle given without its last side; a line through that side and the opposite corner region
    const triangle = "M0 0 L10 0 L5 10 Z";

    assert.deepStrictEqual(rounded(intersections(triangle, "M-5 4 L15 4", 0.01)), ["2,4", "8,4"]);

    // open: only the side which is drawn
    assert.deepStrictEqual(rounded(intersections("M0 0 L10 0 L5 10", "M-5 4 L15 4", 0.01)), ["8,4"]);

    assert.strictEqual(segmentsOf(triangle, 0.1).length, 3);
  });

  it("two squares overlapping at a corner: two crossings", () => {
    assert.deepStrictEqual(rounded(intersections("M0 0 H10 V10 H0 Z", "M5 5 H15 V15 H5 Z", 0.01)), ["10,5", "5,10"]);
  });

  it("I3: squares sharing a side share its two ends", () => {
    assert.deepStrictEqual(rounded(intersections("M0 0 H10 V10 H0 Z", "M10 0 H20 V10 H10 Z", 0.01)), ["10,0", "10,10"]);
  });

  it("I5: two circles as arcs cross in two points, where the mathematics says", () => {
    // radius 10, centres 12 apart: x = 6, y = +-8
    const one = "M-10 0 A10 10 0 1 1 10 0 A10 10 0 1 1 -10 0 Z";

    const two = "M2 0 A10 10 0 1 1 22 0 A10 10 0 1 1 2 0 Z";

    const points = intersections(one, two, 0.05);

    assert.strictEqual(points.length, 2);

    for (const point of points) {
      assert.ok(Math.abs(point.x - 6) < 0.1, `x ${point.x}`);

      assert.ok(Math.abs(Math.abs(point.y) - 8) < 0.1, `y ${point.y}`);
    }
  });

  it("I5: a line through a curve: on the curve within the tolerance, for a rough and a fine one", () => {
    // the curve reaches y = 30 at its top (t = 0.5): the line y = 15 crosses it twice
    const curve = "M0 0 C0 40 60 40 60 0";

    for (const tolerance of [1, 0.01]) {
      const points = intersections(curve, "M-10 15 L70 15", tolerance);

      assert.strictEqual(points.length, 2, `tolerance ${tolerance}`);

      for (const point of points) {
        assert.ok(Math.abs(point.y - 15) < 1e-9);
      }

      // symmetric curve: the two crossings mirror each other around x = 30
      assert.ok(Math.abs(points[0].x + points[1].x - 60) <= tolerance * 2);
    }
  });

  it("a line which only touches the top of the curve meets it once", () => {
    const points = intersections("M0 0 C0 40 60 40 60 0", "M-10 30 L70 30", 0.05);

    assert.strictEqual(points.length, 1);

    assert.ok(Math.abs(points[0].x - 30) < 2);
  });
});

describe("intersect.lib.test.ts: a path with itself", () => {
  it("a bow tie crosses itself once", () => {
    assert.deepStrictEqual(selfIntersections("M0 0 L10 10 L10 0 L0 10", 0.01), [{ x: 5, y: 5 }]);
  });

  it("corners are not crossings", () => {
    assert.deepStrictEqual(selfIntersections("M0 0 L10 0 L10 10 L0 10 Z", 0.01), []);

    assert.deepStrictEqual(selfIntersections("M0 0 C0 40 60 40 60 0", 0.05), []);
  });

  it("a loop of a curve crosses itself once", () => {
    const points = selfIntersections("M0 0 C60 40 -30 40 30 0", 0.05);

    assert.strictEqual(points.length, 1);

    assert.ok(Math.abs(points[0].x - 15) < 0.5);
  });

  it("a line folding back onto itself shares a stretch", () => {
    assert.deepStrictEqual(rounded(selfIntersections("M0 0 L10 0 L4 0", 0.01)), ["10,0", "4,0"]);
  });
});
