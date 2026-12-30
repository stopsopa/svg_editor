/**
 * Unit tests of the pure core of coords.lib.ts: conversion both ways, hit test in screen pixels,
 * snapping in screen space, derived precision. The controller part (reading matrix from the browser)
 * is tested by coords.e2e.ts.
 *
 * Run only this file:
 *   NODE_OPTIONS= node --test coords.lib.test.ts
 */
import { describe, it } from "node:test";
import assert from "node:assert";

import { formatLocal, hitTest, localToScreenPoint, precisionOf, screenToLocalPoint, snapInScreen } from "./coords.lib.ts";
import { angleDeg, multiply, parseTransform, rotate, scale, skewX, translate } from "./geometry.lib.ts";
import type { Point } from "./geometry.lib.ts";

function near(actual: number, expected: number, epsilon: number = 1e-9): void {
  assert.ok(Math.abs(actual - expected) <= epsilon, `expected ${expected}, got ${actual}`);
}

function createRandom(seed: number): () => number {
  let state = seed;

  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;

    return state / 4294967296;
  };
}

const planExample = parseTransform("translate(100,50) scale(2)");

describe("coords.lib.test.ts: conversion", () => {
  it("E1: local point of the plan example lands where it is drawn", () => {
    assert.deepStrictEqual(localToScreenPoint(planExample, { x: 10, y: 10 }), { x: 120, y: 70 });
  });

  it("E2: mouse moved 30px right means 15 local units, not 30", () => {
    assert.deepStrictEqual(screenToLocalPoint(planExample, { x: 150, y: 70 }), { x: 25, y: 10 });
  });

  it("E3: under rotate(90) dragging right on screen changes local y, not x", () => {
    const matrix = rotate(90);

    const start = screenToLocalPoint(matrix, { x: 0, y: 0 }) as Point;

    const end = screenToLocalPoint(matrix, { x: 30, y: 0 }) as Point;

    near(end.x - start.x, 0);

    near(end.y - start.y, -30);
  });

  it("E6: no inverse gives null, never NaN", () => {
    assert.strictEqual(screenToLocalPoint(scale(0), { x: 5, y: 5 }), null);

    assert.strictEqual(screenToLocalPoint(scale(1, 0), { x: 5, y: 5 }), null);
  });

  it("not finite input gives null", () => {
    assert.strictEqual(localToScreenPoint(planExample, { x: NaN, y: 1 }), null);

    assert.strictEqual(screenToLocalPoint(planExample, { x: Infinity, y: 1 }), null);
  });

  it("random matrices: there and back gives the same point", () => {
    const random = createRandom(3);

    for (let i = 0; i < 3000; i += 1) {
      const matrix = multiply(
        multiply(translate(random() * 500, random() * 500), rotate(random() * 360)),
        multiply(skewX(random() * 100 - 50), scale(0.1 + random() * 10, 0.1 + random() * 10)),
      );

      const local = { x: random() * 200 - 100, y: random() * 200 - 100 };

      const screen = localToScreenPoint(matrix, local) as Point;

      const back = screenToLocalPoint(matrix, screen) as Point;

      near(back.x, local.x, 1e-6);

      near(back.y, local.y, 1e-6);
    }
  });
});

describe("coords.lib.test.ts: hit test", () => {
  const points = [
    { x: 10, y: 10 },
    { x: 50, y: 10 },
  ];

  it("E4: click where the point is drawn hits it", () => {
    assert.strictEqual(hitTest(planExample, points, { x: 120, y: 70 }, 6), 0);

    assert.strictEqual(hitTest(planExample, points, { x: 203, y: 72 }, 6), 1);
  });

  it("E4: click at the raw local numbers hits nothing", () => {
    assert.strictEqual(hitTest(planExample, points, { x: 10, y: 10 }, 6), -1);
  });

  it("tolerance is in screen pixels, whatever the scale", () => {
    const zoomedOut = scale(0.1);

    assert.strictEqual(hitTest(zoomedOut, [{ x: 100, y: 100 }], { x: 15, y: 10 }, 6), 0);

    assert.strictEqual(hitTest(zoomedOut, [{ x: 100, y: 100 }], { x: 17, y: 10 }, 6), -1);
  });

  it("the nearest one wins", () => {
    const close = [
      { x: 0, y: 0 },
      { x: 2, y: 0 },
    ];

    assert.strictEqual(hitTest(scale(1), close, { x: 1.6, y: 0 }, 6), 1);
  });
});

describe("coords.lib.test.ts: snapping and precision", () => {
  it("E5: snapped segment is a multiple of 45 degrees on screen, also under uneven scale", () => {
    const random = createRandom(11);

    for (let i = 0; i < 500; i += 1) {
      const matrix = multiply(rotate(random() * 360), multiply(skewX(random() * 60 - 30), scale(0.5 + random() * 5, 0.5 + random() * 5)));

      const originLocal = { x: random() * 50, y: random() * 50 };

      const targetScreen = { x: random() * 400, y: random() * 400 };

      const snappedLocal = snapInScreen(matrix, originLocal, targetScreen, 45) as Point;

      const originScreen = localToScreenPoint(matrix, originLocal) as Point;

      const snappedScreen = localToScreenPoint(matrix, snappedLocal) as Point;

      const angle = angleDeg(originScreen, snappedScreen);

      const remainder = Math.abs(angle / 45 - Math.round(angle / 45));

      assert.ok(remainder < 1e-6, `angle ${angle} is not a multiple of 45`);
    }
  });

  it("snap without inverse gives null", () => {
    assert.strictEqual(snapInScreen(scale(0), { x: 1, y: 1 }, { x: 5, y: 5 }, 45), null);
  });

  it("E7: value is written rounded to precision derived from the scale", () => {
    const options = { stepsPerPx: 10, max: 3 };

    assert.strictEqual(precisionOf(scale(1), options), 1);

    assert.strictEqual(precisionOf(scale(8), options), 2);

    assert.strictEqual(precisionOf(scale(20), options), 3);

    assert.strictEqual(precisionOf(scale(1000), options), 3);

    assert.strictEqual(formatLocal(scale(1), 24.999999999, options), "25");

    assert.strictEqual(formatLocal(scale(3), 10 / 3, options), "3.33");

    assert.strictEqual(formatLocal(scale(0.01), 1234.5678, options), "1235");
  });
});
