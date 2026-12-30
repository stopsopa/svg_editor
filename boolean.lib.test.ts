/**
 * Unit tests of boolean.lib.ts: the region a path fills under both fill rules, the four operations
 * (measured by area, which is known exactly for squares and closely for circles), transforms, and
 * the cases with nothing in common or nothing left.
 *
 * Run only this file:
 *   NODE_OPTIONS= node --test boolean.lib.test.ts
 */
import { describe, it } from "node:test";
import assert from "node:assert";

import { areaOf, booleanPaths, booleanRegion, regionOf, regionToPath } from "./boolean.lib.ts";
import type { Operation, Shape } from "./boolean.lib.ts";
import { rotate, translate } from "./geometry.lib.ts";

const square = (x: number, y: number, size: number, rule = "nonzero"): Shape => ({ d: `M${x} ${y} H${x + size} V${y + size} H${x} Z`, rule });

const circle = (cx: number, cy: number, r: number): Shape => ({ d: `M${cx - r} ${cy} A${r} ${r} 0 1 1 ${cx + r} ${cy} A${r} ${r} 0 1 1 ${cx - r} ${cy} Z`, rule: "nonzero" });

const area = (operation: Operation, shapes: Shape[], tolerance = 0.01): number => areaOf(booleanRegion(operation, shapes, tolerance));

const close = (actual: number, expected: number, tolerance: number): void => {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} is not ${expected} (+-${tolerance})`);
};

describe("boolean.lib.test.ts: the region of one shape", () => {
  it("a square", () => {
    assert.strictEqual(areaOf(regionOf(square(0, 0, 10), 0.1)), 100);
  });

  it("B1: a hole drawn the other way round is a hole under nonzero", () => {
    // outer clockwise, inner counter clockwise
    const ring: Shape = { d: "M0 0 H10 V10 H0 Z M2 2 V8 H8 V2 Z", rule: "nonzero" };

    assert.strictEqual(areaOf(regionOf(ring, 0.1)), 100 - 36);
  });

  it("B1: an inner square drawn the same way round is filled under nonzero, a hole under evenodd", () => {
    const d = "M0 0 H10 V10 H0 Z M2 2 H8 V8 H2 Z";

    assert.strictEqual(areaOf(regionOf({ d, rule: "nonzero" }, 0.1)), 100);

    assert.strictEqual(areaOf(regionOf({ d, rule: "evenodd" }, 0.1)), 64);
  });

  it("two separate squares drawn opposite ways round are both filled", () => {
    const d = "M0 0 H10 V10 H0 Z M20 0 V10 H30 V0 Z";

    assert.strictEqual(areaOf(regionOf({ d, rule: "nonzero" }, 0.1)), 200);

    assert.strictEqual(areaOf(regionOf({ d, rule: "evenodd" }, 0.1)), 200);
  });

  it("an open path is filled as if it were closed; a line fills nothing", () => {
    assert.strictEqual(areaOf(regionOf({ d: "M0 0 L10 0 L10 10", rule: "nonzero" }, 0.1)), 50);

    assert.deepStrictEqual(regionOf({ d: "M0 0 L10 0", rule: "nonzero" }, 0.1), []);
  });

  it("B5: a circle has the area of a circle, the closer the finer it is followed", () => {
    const exact = Math.PI * 100;

    const rough = areaOf(regionOf(circle(0, 0, 10), 1));

    const fine = areaOf(regionOf(circle(0, 0, 10), 0.01));

    close(fine, exact, 0.5);

    assert.ok(Math.abs(exact - fine) < Math.abs(exact - rough));

    // a polygon inside of the circle is never bigger than it
    assert.ok(rough <= exact && fine <= exact);
  });
});

describe("boolean.lib.test.ts: operations", () => {
  // two squares of 10, overlapping in a square of 5
  const a = square(0, 0, 10);

  const b = square(5, 5, 10);

  it("union, intersection, difference, exclusion of two squares", () => {
    assert.strictEqual(area("union", [a, b]), 175);

    assert.strictEqual(area("intersection", [a, b]), 25);

    assert.strictEqual(area("difference", [a, b]), 75);

    assert.strictEqual(area("exclusion", [a, b]), 150);
  });

  it("the union as path data: one outline", () => {
    const d = booleanPaths("union", [a, b], 0.1, 2);

    assert.match(d, /^M[-\d. ]+( L[-\d. ]+){7} Z$/);

    for (const corner of ["0 0", "10 0", "10 5", "15 5", "15 15", "5 15", "5 10", "0 10"]) {
      assert.ok(d.includes(corner), `${corner} in ${d}`);
    }
  });

  it("B3: difference is the bottom one without the others; the order matters", () => {
    const first = booleanPaths("difference", [a, b], 0.1, 2);

    const second = booleanPaths("difference", [b, a], 0.1, 2);

    assert.notStrictEqual(first, second);

    assert.ok(first.includes("0 0") && !first.includes("15 15"));

    assert.ok(second.includes("15 15") && !second.includes("M0 0"));
  });

  it("a hole cut into a shape: outer ring and hole go opposite ways round", () => {
    const d = booleanPaths("difference", [square(0, 0, 10), square(3, 3, 4)], 0.1, 2);

    assert.match(d, /^M[-\d. ]+( L[-\d. ]+){3} Z M[-\d. ]+( L[-\d. ]+){3} Z$/);

    // read back under either fill rule it is the same region
    assert.strictEqual(areaOf(regionOf({ d, rule: "nonzero" }, 0.1)), 84);

    assert.strictEqual(areaOf(regionOf({ d, rule: "evenodd" }, 0.1)), 84);
  });

  it("three shapes", () => {
    const c = square(-5, -5, 10);

    assert.strictEqual(area("union", [a, b, c]), 250);

    assert.strictEqual(area("intersection", [a, b, c]), 0);

    assert.strictEqual(area("difference", [a, b, c]), 50);
  });

  it("B4: nothing in common", () => {
    const far = square(50, 50, 10);

    assert.strictEqual(area("union", [a, far]), 200);

    assert.strictEqual(booleanPaths("intersection", [a, far], 0.1, 2), "");

    assert.strictEqual(area("difference", [a, far]), 100);

    // two separate outlines
    assert.match(booleanPaths("union", [a, far], 0.1, 2), /Z M/);
  });

  it("B4: squares sharing an edge become one rectangle", () => {
    const d = booleanPaths("union", [square(0, 0, 10), square(10, 0, 10)], 0.1, 2);

    assert.strictEqual(areaOf(regionOf({ d, rule: "nonzero" }, 0.1)), 200);

    assert.doesNotMatch(d, /Z M/);

    assert.strictEqual(booleanPaths("intersection", [square(0, 0, 10), square(10, 0, 10)], 0.1, 2), "");
  });

  it("B6: a shape cut away completely leaves nothing", () => {
    assert.strictEqual(booleanPaths("difference", [square(2, 2, 4), square(0, 0, 10)], 0.1, 2), "");

    assert.strictEqual(regionToPath([], 2), "");
  });

  it("B2: transforms are applied before the shapes meet", () => {
    // the second square is moved onto the first by its transform: they are the same square on screen
    const moved: Shape = { ...square(100, 100, 10), matrix: translate(-100, -100) };

    assert.strictEqual(area("intersection", [a, moved]), 100);

    assert.strictEqual(area("difference", [a, moved]), 0);

    // turned by 45 degrees around its centre: an octagon is what both cover
    const turned: Shape = { ...a, matrix: rotate(45, 5, 5) };

    close(area("intersection", [a, turned]), 200 * (Math.SQRT2 - 1), 1e-6);
  });

  it("two circles: the lens they share has the area the formula gives", () => {
    // radius 10, centres 10 apart: 2 r^2 acos(d / 2r) - d/2 sqrt(4 r^2 - d^2)
    const lens = 2 * 100 * Math.acos(0.5) - 5 * Math.sqrt(300);

    close(area("intersection", [circle(0, 0, 10), circle(10, 0, 10)], 0.005), lens, 0.3);

    close(area("union", [circle(0, 0, 10), circle(10, 0, 10)], 0.005), 2 * Math.PI * 100 - lens, 0.6);
  });

  it("one shape alone is its own region", () => {
    assert.strictEqual(area("union", [a]), 100);

    assert.strictEqual(booleanPaths("union", [], 0.1, 2), "");
  });
});
