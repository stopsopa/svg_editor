// Unit tests of geometry.lib.ts. Run only this file: node --test geometry.lib.test.ts
import { describe, it } from "node:test";
import assert from "node:assert";
import * as g from "./geometry.lib.ts";
import { closeTo, pointCloseTo, randomFrom } from "./testing.helpers.ts";

describe("geometry", () => {
  it("parseTransform: every function and order of a list", () => {
    const p = { x: 10, y: 10 };
    const cases: [string, g.Point][] = [
      ["", { x: 10, y: 10 }],
      ["translate(5)", { x: 15, y: 10 }],
      ["translate(5, 7)", { x: 15, y: 17 }],
      ["scale(2)", { x: 20, y: 20 }],
      ["scale(2 3)", { x: 20, y: 30 }],
      ["rotate(90)", { x: -10, y: 10 }],
      ["rotate(90 10 0)", { x: 0, y: 0 }],
      ["skewX(45)", { x: 20, y: 10 }],
      ["skewY(45)", { x: 10, y: 20 }],
      ["matrix(1 0 0 1 -1.5-2)", { x: 8.5, y: 8 }],
      ["translate(100,50) scale(2)", { x: 120, y: 70 }],
      ["scale(2),translate(100,50)", { x: 220, y: 120 }],
    ];
    for (const [value, expected] of cases) {
      pointCloseTo(g.apply(g.parseTransform(value), p), expected, 1e-9, value);
    }
    assert.throws(() => g.parseTransform("spin(4)"));
    assert.throws(() => g.parseTransform("scale(2) oops"));
  });

  it("invert is the way back, for thousands of random matrices", () => {
    const random = randomFrom(1);
    for (let i = 0; i < 5000; i += 1) {
      const m = g.multiply(
        g.multiply(
          g.translation(random.between(-500, 500), random.between(-500, 500)),
          g.rotation(random.between(0, 360)),
        ),
        g.multiply(
          g.parseTransform(`skewX(${random.between(-60, 60)})`),
          g.scaling(random.between(0.01, 50), random.between(0.01, 50)),
        ),
      );
      const p = random.point();
      pointCloseTo(g.apply(g.invert(m) as g.Matrix, g.apply(m, p)), p, 1e-4);
    }
  });

  it("invert gives null when there is no way back", () => {
    assert.strictEqual(g.invert(g.scaling(0)), null);
    assert.strictEqual(g.invert(g.scaling(1, 0)), null);
    assert.ok(g.invert(g.scaling(0.0001)) !== null);
  });

  it("precisionFor: table from the plan", () => {
    const options = { stepsPerPx: 10, max: 3 };
    assert.deepStrictEqual(
      [1, 0.125, 0.05, 5, 0.001, 200].map((u) => g.precisionFor(u, options)),
      [1, 2, 3, 1, 3, 0],
    );
  });

  it("formatNumber", () => {
    assert.strictEqual(g.formatNumber(-0.0001, 3), "0");
    assert.strictEqual(g.formatNumber(1, 3), "1");
    assert.strictEqual(g.formatNumber(100, 0), "100");
    assert.strictEqual(g.formatNumber(0.1 + 0.2, 3), "0.3");
    assert.strictEqual(g.formatNumber(24.999999999, 3), "25");
    assert.strictEqual(g.formatNumber(1234567.891, 2), "1234567.89");
    assert.throws(() => g.formatNumber(NaN, 2));
  });

  it("splitCubic doesn't change the shape", () => {
    const random = randomFrom(2);
    for (let i = 0; i < 1000; i += 1) {
      const curve: g.Cubic = [random.point(), random.point(), random.point(), random.point()];
      const t = random.next();
      const [left, right] = g.splitCubic(curve, t);
      const u = random.next();
      pointCloseTo(g.cubicAt(left, u), g.cubicAt(curve, u * t), 1e-9);
      pointCloseTo(g.cubicAt(right, u), g.cubicAt(curve, t + u * (1 - t)), 1e-9);
    }
  });

  it("nearestOnCubic finds a point lying on the curve", () => {
    const random = randomFrom(3);
    for (let i = 0; i < 500; i += 1) {
      const curve: g.Cubic = [random.point(), random.point(), random.point(), random.point()];
      assert.ok(g.nearestOnCubic(curve, g.cubicAt(curve, random.next())).distance < 0.01);
    }
  });

  it("cubicBox contains the curve and touches it", () => {
    const random = randomFrom(4);
    for (let i = 0; i < 300; i += 1) {
      const curve: g.Cubic = [random.point(), random.point(), random.point(), random.point()];
      const box = g.cubicBox(curve);
      const sampled = g.boxOf(Array.from({ length: 2001 }, (_, k) => g.cubicAt(curve, k / 2000))) as g.Rect;
      closeTo(box.x, sampled.x, 0.01);
      closeTo(box.y, sampled.y, 0.01);
      closeTo(box.width, sampled.width, 0.01);
      closeTo(box.height, sampled.height, 0.01);
    }
  });

  it("flattenCubic stays within tolerance", () => {
    const random = randomFrom(5);
    for (let i = 0; i < 100; i += 1) {
      const curve: g.Cubic = [random.point(), random.point(), random.point(), random.point()];
      const line = [curve[0], ...g.flattenCubic(curve, 0.5)];
      for (let k = 0; k <= 50; k += 1) {
        const p = g.cubicAt(curve, k / 50);
        const d = Math.min(
          ...line
            .slice(1)
            .map(
              (q, j) =>
                g.nearestOnCubic([line[j], g.lerp(line[j], q, 1 / 3), g.lerp(line[j], q, 2 / 3), q], p).distance,
            ),
        );
        assert.ok(d <= 0.51, `${d}`);
      }
    }
  });

  it("arcToCubics: points lie on the circle, the right one of four arcs is taken", () => {
    for (const large of [false, true]) {
      for (const sweep of [false, true]) {
        const from = { x: 10, y: 0 };
        const to = { x: 0, y: 10 };
        const curves = g.arcToCubics(from, { x: 10, y: 10 }, 0, large, sweep, to);
        const centre = large === sweep ? { x: 10, y: 10 } : { x: 0, y: 0 };
        for (const curve of curves) {
          for (const t of [0, 0.25, 0.5, 0.75, 1]) {
            closeTo(g.distance(g.cubicAt(curve, t), centre), 10, 0.01, `${large} ${sweep}`);
          }
        }
        assert.strictEqual(curves.length, large ? 3 : 1);
        assert.deepStrictEqual(curves.at(-1)?.[3], to);
      }
    }
    assert.deepStrictEqual(g.arcToCubics({ x: 1, y: 1 }, { x: 5, y: 5 }, 0, false, false, { x: 1, y: 1 }), []);
  });

  it("snapAngle", () => {
    pointCloseTo(g.snapAngle({ x: 0, y: 0 }, { x: 10, y: 1 }, 45), { x: 10, y: 0 }, 1e-9);
    pointCloseTo(g.snapAngle({ x: 0, y: 0 }, { x: 10, y: 9 }, 45), { x: 9.5, y: 9.5 }, 1e-9);
  });
});
