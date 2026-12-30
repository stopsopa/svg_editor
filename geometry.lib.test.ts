/**
 * Unit tests of geometry.lib.ts: matrices (also thousands of random round trips), parsing of transform
 * attribute against hand computed matrices, number precision table from PLAN.md 4.7, bezier split.
 *
 * Run only this file:
 *   NODE_OPTIONS= node --test geometry.lib.test.ts
 */
import { describe, it } from "node:test";
import assert from "node:assert";

import {
  apply,
  applyToVector,
  cubicAt,
  distance,
  formatNumber,
  identity,
  invert,
  multiply,
  nearestOnCubic,
  nearestOnSegment,
  parseTransform,
  precisionFor,
  rotate,
  roundTo,
  scale,
  skewX,
  snapAngle,
  splitCubic,
  translate,
  unitsPerPx,
} from "./geometry.lib.ts";
import type { Cubic, Matrix, Point } from "./geometry.lib.ts";

// deterministic random numbers, so a failing case can be reproduced
function createRandom(seed: number): () => number {
  let state = seed;

  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;

    return state / 4294967296;
  };
}

function near(actual: number, expected: number, epsilon: number = 1e-9): void {
  assert.ok(Math.abs(actual - expected) <= epsilon, `expected ${expected}, got ${actual}`);
}

function nearPoint(actual: Point, expected: Point, epsilon: number = 1e-9): void {
  near(actual.x, expected.x, epsilon);

  near(actual.y, expected.y, epsilon);
}

function nearMatrix(actual: Matrix, expected: Matrix, epsilon: number = 1e-9): void {
  for (const key of ["a", "b", "c", "d", "e", "f"] as const) {
    near(actual[key], expected[key], epsilon);
  }
}

describe("geometry.lib.test.ts: matrix", () => {
  it("example from the plan: translate(100,50) scale(2)", () => {
    const m = parseTransform("translate(100,50) scale(2)");

    assert.deepStrictEqual(m, { a: 2, b: 0, c: 0, d: 2, e: 100, f: 50 });

    assert.deepStrictEqual(apply(m, { x: 10, y: 10 }), { x: 120, y: 70 });

    assert.deepStrictEqual(apply(m, { x: 50, y: 10 }), { x: 200, y: 70 });
  });

  it("multiply applies the right one first, like nested groups", () => {
    const m = multiply(translate(100, 50), scale(2));

    assert.deepStrictEqual(apply(m, { x: 10, y: 10 }), { x: 120, y: 70 });

    const other = multiply(scale(2), translate(100, 50));

    assert.deepStrictEqual(apply(other, { x: 10, y: 10 }), { x: 220, y: 120 });
  });

  it("rotate 90 turns x into y", () => {
    nearPoint(apply(rotate(90), { x: 1, y: 0 }), { x: 0, y: 1 });

    nearPoint(apply(rotate(90, 10, 10), { x: 20, y: 10 }), { x: 10, y: 20 });
  });

  it("vector ignores translation", () => {
    assert.deepStrictEqual(applyToVector(parseTransform("translate(100,50) scale(2)"), { x: 15, y: 0 }), { x: 30, y: 0 });
  });

  it("invert of singular matrix is null", () => {
    assert.strictEqual(invert(scale(0)), null);

    assert.strictEqual(invert(scale(1, 0)), null);

    assert.strictEqual(invert({ a: 1, b: 2, c: 2, d: 4, e: 0, f: 0 }), null);

    assert.strictEqual(invert({ a: NaN, b: 0, c: 0, d: 1, e: 0, f: 0 }), null);
  });

  it("random invertible matrices: apply(invert(m), apply(m, p)) = p", () => {
    const random = createRandom(1);

    let checked = 0;

    for (let i = 0; i < 5000; i += 1) {
      const m = multiply(
        multiply(translate(random() * 400 - 200, random() * 400 - 200), rotate(random() * 360)),
        multiply(skewX(random() * 120 - 60), scale(0.05 + random() * 20, 0.05 + random() * 20)),
      );

      const inverse = invert(m);

      assert.ok(inverse, "matrix should be invertible");

      const p = { x: random() * 1000 - 500, y: random() * 1000 - 500 };

      nearPoint(apply(inverse, apply(m, p)), p, 1e-6);

      nearMatrix(multiply(m, inverse), identity, 1e-6);

      checked += 1;
    }

    assert.strictEqual(checked, 5000);
  });
});

describe("geometry.lib.test.ts: parseTransform", () => {
  it("every function against hand computed matrix", () => {
    assert.deepStrictEqual(parseTransform(""), identity);

    assert.deepStrictEqual(parseTransform("translate(5)"), { a: 1, b: 0, c: 0, d: 1, e: 5, f: 0 });

    assert.deepStrictEqual(parseTransform("translate(5 -7)"), { a: 1, b: 0, c: 0, d: 1, e: 5, f: -7 });

    assert.deepStrictEqual(parseTransform("scale(3)"), { a: 3, b: 0, c: 0, d: 3, e: 0, f: 0 });

    assert.deepStrictEqual(parseTransform("scale(3,1)"), { a: 3, b: 0, c: 0, d: 1, e: 0, f: 0 });

    assert.deepStrictEqual(parseTransform("matrix(1 2 3 4 5 6)"), { a: 1, b: 2, c: 3, d: 4, e: 5, f: 6 });

    nearMatrix(parseTransform("rotate(90)"), { a: 0, b: 1, c: -1, d: 0, e: 0, f: 0 });

    nearMatrix(parseTransform("skewX(45)"), { a: 1, b: 0, c: 1, d: 1, e: 0, f: 0 });

    nearMatrix(parseTransform("skewY(45)"), { a: 1, b: 1, c: 0, d: 1, e: 0, f: 0 });
  });

  it("separators: commas, spaces, new lines", () => {
    assert.deepStrictEqual(parseTransform(" translate( 100 , 50 ),\n scale(2) "), { a: 2, b: 0, c: 0, d: 2, e: 100, f: 50 });
  });

  it("combination equals multiplication in order", () => {
    nearMatrix(
      parseTransform("translate(10,20) rotate(30) scale(2,3) skewX(10)"),
      multiply(multiply(translate(10, 20), rotate(30)), multiply(scale(2, 3), skewX(10))),
    );
  });

  it("garbage is an error", () => {
    assert.throws(() => parseTransform("shear(2)"), /unknown or malformed/);

    assert.throws(() => parseTransform("scale(1,2,3)"), /unknown or malformed/);

    assert.throws(() => parseTransform("translate(a)"), /not a number/);

    assert.throws(() => parseTransform("translate(1) foo"), /unexpected >foo</);
  });
});

describe("geometry.lib.test.ts: precision", () => {
  const options = { stepsPerPx: 10, max: 3 };

  it("table from the plan", () => {
    assert.strictEqual(precisionFor(1, options), 1);

    assert.strictEqual(precisionFor(0.125, options), 2);

    assert.strictEqual(precisionFor(0.05, options), 3);

    assert.strictEqual(precisionFor(5, options), 1);

    assert.strictEqual(precisionFor(0.001, options), 3);
  });

  it("edges", () => {
    assert.strictEqual(precisionFor(10, options), 0);

    assert.strictEqual(precisionFor(1000, options), 0);

    assert.strictEqual(precisionFor(0, options), 3);

    assert.strictEqual(precisionFor(Infinity, options), 3);
  });

  it("unitsPerPx from matrix", () => {
    near(unitsPerPx(scale(2)), 0.5);

    near(unitsPerPx(multiply(rotate(33), scale(4))), 0.25);

    near(unitsPerPx(scale(3, 1)), 1);

    assert.strictEqual(unitsPerPx(scale(0)), Infinity);
  });

  it("formatNumber", () => {
    assert.strictEqual(formatNumber(24.999999999, 3), "25");

    assert.strictEqual(formatNumber(0.30000000000000004, 3), "0.3");

    assert.strictEqual(formatNumber(1.0, 2), "1");

    assert.strictEqual(formatNumber(-0, 2), "0");

    assert.strictEqual(formatNumber(-0.0001, 2), "0");

    assert.strictEqual(formatNumber(-1.505, 1), "-1.5");

    assert.strictEqual(formatNumber(1.25, 0), "1");

    assert.strictEqual(formatNumber(1234567.891, 2), "1234567.89");

    assert.strictEqual(formatNumber(1e21, 2).includes("e"), true, "documented limit: numbers this big keep exponent of toFixed");

    assert.strictEqual(formatNumber(0.0000001, 3), "0");

    assert.throws(() => formatNumber(NaN, 2), /not finite/);

    assert.strictEqual(roundTo(24.999999999, 3), 25);
  });
});

describe("geometry.lib.test.ts: bezier and segments", () => {
  const curve: Cubic = [
    { x: 0, y: 0 },
    { x: 0, y: 100 },
    { x: 100, y: 100 },
    { x: 100, y: 0 },
  ];

  it("cubicAt ends and middle", () => {
    assert.deepStrictEqual(cubicAt(curve, 0), { x: 0, y: 0 });

    assert.deepStrictEqual(cubicAt(curve, 1), { x: 100, y: 0 });

    assert.deepStrictEqual(cubicAt(curve, 0.5), { x: 50, y: 75 });
  });

  it("split keeps the shape: random curves and parameters", () => {
    const random = createRandom(7);

    for (let i = 0; i < 2000; i += 1) {
      const c: Cubic = [
        { x: random() * 200, y: random() * 200 },
        { x: random() * 200, y: random() * 200 },
        { x: random() * 200, y: random() * 200 },
        { x: random() * 200, y: random() * 200 },
      ];

      const t = 0.05 + random() * 0.9;

      const [left, right] = splitCubic(c, t);

      const s = random();

      nearPoint(cubicAt(left, s), cubicAt(c, s * t), 1e-9);

      nearPoint(cubicAt(right, s), cubicAt(c, t + s * (1 - t)), 1e-9);

      nearPoint(left[3], right[0]);
    }
  });

  it("nearestOnCubic finds a point of the curve", () => {
    const target = cubicAt(curve, 0.37);

    const found = nearestOnCubic(curve, target);

    near(found.t, 0.37, 1e-4);

    near(found.distance, 0, 1e-4);
  });

  it("nearestOnSegment clamps to the ends", () => {
    const a = { x: 0, y: 0 };

    const b = { x: 10, y: 0 };

    assert.deepStrictEqual(nearestOnSegment(a, b, { x: 5, y: 3 }), { t: 0.5, point: { x: 5, y: 0 }, distance: 3 });

    assert.strictEqual(nearestOnSegment(a, b, { x: -5, y: 0 }).t, 0);

    assert.strictEqual(nearestOnSegment(a, b, { x: 50, y: 0 }).t, 1);

    assert.strictEqual(nearestOnSegment(a, a, { x: 3, y: 4 }).distance, 5);
  });

  it("snapAngle keeps length and snaps to step", () => {
    const origin = { x: 0, y: 0 };

    const snapped = snapAngle(origin, { x: 10, y: 1 }, 45);

    near(snapped.y, 0);

    near(distance(origin, snapped), Math.hypot(10, 1));

    const diagonal = snapAngle(origin, { x: 10, y: 8 }, 45);

    near(diagonal.x, diagonal.y);

    assert.deepStrictEqual(snapAngle(origin, origin, 45), origin);
  });
});
