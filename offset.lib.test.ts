/**
 * Unit tests of offset.lib.ts: growing and shrinking of shapes and the outline of a stroke, measured
 * by area (known exactly for squares, by formula for round parts) and by the distance of the result
 * from the original outline.
 *
 * Run only this file:
 *   NODE_OPTIONS= node --test offset.lib.test.ts
 */
import { describe, it } from "node:test";
import assert from "node:assert";

import { areaOf, regionOf } from "./boolean.lib.ts";
import type { Shape } from "./boolean.lib.ts";
import { capsule, circleSteps, offsetPath, offsetRegion, strokeToPath } from "./offset.lib.ts";

const square = (x: number, y: number, size: number): Shape => ({ d: `M${x} ${y} H${x + size} V${y + size} H${x} Z`, rule: "nonzero" });

const close = (actual: number, expected: number, tolerance: number): void => {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} is not ${expected} (+-${tolerance})`);
};

const areaOfPath = (d: string): number => areaOf(regionOf({ d, rule: "nonzero" }, 0.001));

describe("offset.lib.test.ts", () => {
  it("O5: a circle needs more pieces the bigger it is and the finer the tolerance", () => {
    assert.strictEqual(circleSteps(0.001, 0.01), 8);

    assert.ok(circleSteps(10, 0.01) > circleSteps(10, 0.1));

    assert.ok(circleSteps(100, 0.01) > circleSteps(10, 0.01));

    assert.ok(circleSteps(1e9, 1e-9) <= 720);
  });

  it("a capsule holds everything within the radius of its piece", () => {
    const ring = capsule({ x: 0, y: 0 }, { x: 10, y: 0 }, 2, 64);

    // 10 x 4 and two half circles of radius 2
    close(Math.abs(areaOf([[ring]])), 40 + Math.PI * 4, 0.05);

    for (const [x, y] of ring) {
      const nearest = Math.hypot(x - Math.max(0, Math.min(10, x)), y);

      close(nearest, 2, 1e-9);
    }
  });

  it("O4: a square grown by 2 has round corners: every point of the outline is 2 away", () => {
    // the square, four strips of 10 x 2, four quarter circles of radius 2
    close(areaOf(offsetRegion(square(0, 0, 10), 2, 0.01)), 100 + 80 + Math.PI * 4, 0.05);

    // not the sharp square of 14 (196), not the cut off one
    assert.ok(areaOf(offsetRegion(square(0, 0, 10), 2, 0.01)) < 195);
  });

  it("a square shrunk by 2 is the smaller square, its corners stay sharp", () => {
    assert.strictEqual(offsetPath(square(0, 0, 10), -2, 0.01, 2).split("L").length, 4);

    close(areaOf(offsetRegion(square(0, 0, 10), -2, 0.01)), 36, 1e-6);
  });

  it("O2: shrunk by half of its width or more, nothing is left", () => {
    assert.strictEqual(offsetPath(square(0, 0, 10), -5, 0.01, 2), "");

    assert.strictEqual(offsetPath(square(0, 0, 10), -8, 0.01, 2), "");

    close(areaOf(offsetRegion(square(0, 0, 10), -4.9, 0.01)), 0.04, 1e-6);
  });

  it("O1: an L shape grown fills its inner corner without loops; shrunk, its arms get thinner", () => {
    // an L of two arms 10 wide: area 300
    const shape: Shape = { d: "M0 0 H20 V10 H10 V20 H0 Z", rule: "nonzero" };

    const grown = offsetRegion(shape, 3, 0.01);

    // one outline, no holes, no extra pieces
    assert.strictEqual(grown.length, 1);

    assert.strictEqual(grown[0].length, 1);

    // strips along the outline (80 long) minus what overlaps in the inner corner, plus five rounded
    // outer corners (5 quarter circles) and the inner corner filled square: 300 + 80*3 - 9 + 5*pi*9/4
    close(areaOf(grown), 300 + 240 - 9 + (5 * Math.PI * 9) / 4, 0.1);

    // shrunk by 3: arms 4 wide (an L of 14 x 4 and 4 x 10), and in its inner corner everything which is
    // further than 3 from that corner: a square of 3 without a quarter circle of radius 3
    close(areaOf(offsetRegion(shape, -3, 0.01)), 14 * 4 + 4 * 10 + 9 - (Math.PI * 9) / 4, 0.02);
  });

  it("O1: a dumbbell shrunk past its narrow bar falls into two pieces", () => {
    // two squares of 10 joined by a bar 2 high
    const shape: Shape = { d: "M0 0 H10 V4 H20 V0 H30 V10 H20 V6 H10 V10 H0 Z", rule: "nonzero" };

    const shrunk = offsetRegion(shape, -1.5, 0.01);

    assert.strictEqual(shrunk.length, 2);

    // each square shrinks to 7 x 7, with a small bump towards the opening of the bar: points there are
    // further than 1.5 from the two corners of the opening
    const area = areaOf(shrunk);

    assert.ok(area > 98 && area < 99, `area ${area}`);
  });

  it("O3: growing a ring makes its hole smaller and closes it; shrinking makes the hole bigger", () => {
    // outer 20, hole 8 in the middle
    const ring: Shape = { d: "M0 0 H20 V20 H0 Z M6 6 V14 H14 V6 Z", rule: "nonzero" };

    const grown = offsetRegion(ring, 2, 0.01);

    // the hole is 4 wide now, with sharp corners (they are inside corners of the shape)
    assert.strictEqual(grown[0].length, 2);

    close(areaOf(grown), 400 + 160 + Math.PI * 4 - 16, 0.05);

    // grown by 4 or more the hole is closed
    assert.strictEqual(offsetRegion(ring, 4.5, 0.01)[0].length, 1);

    // shrunk by 1: outer 18, hole 10 with round corners
    close(areaOf(offsetRegion(ring, -1, 0.01)), 18 * 18 - (64 + 32 + Math.PI), 0.05);
  });

  it("a circle grown by 2 is the circle of the bigger radius", () => {
    const circle: Shape = { d: "M-10 0 A10 10 0 1 1 10 0 A10 10 0 1 1 -10 0 Z", rule: "nonzero" };

    close(areaOf(offsetRegion(circle, 2, 0.005)), Math.PI * 144, 0.6);

    close(areaOf(offsetRegion(circle, -2, 0.005)), Math.PI * 64, 0.6);
  });

  it("a distance of nothing changes nothing; an empty shape stays empty", () => {
    close(areaOf(offsetRegion(square(0, 0, 10), 0, 0.01)), 100, 1e-9);

    assert.strictEqual(offsetPath({ d: "M0 0 L10 0", rule: "nonzero" }, 2, 0.01, 2), "");
  });

  it("the outline of a stroke: a line with round caps, a closed line as a ring", () => {
    // 10 x 2 and two half circles of radius 1
    close(areaOfPath(strokeToPath("M0 0 L10 0", 2, 0.005, 3)), 20 + Math.PI, 0.02);

    // around a square of 10, 2 wide: the grown square minus the shrunk one
    const ring = strokeToPath("M0 0 H10 V10 H0 Z", 2, 0.005, 3);

    close(areaOfPath(ring), 100 + 40 + Math.PI - 64, 0.03);

    // it has a hole
    assert.match(ring, /Z M/);

    // open: no piece back to the start
    close(areaOfPath(strokeToPath("M0 0 H10 V10", 2, 0.005, 3)), 40 + Math.PI - (1 - Math.PI / 4), 0.03);

    assert.strictEqual(strokeToPath("M0 0 L10 0", 0, 0.01, 2), "");
  });
});
