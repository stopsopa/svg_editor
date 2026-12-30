/**
 * Unit tests of transform.lib.ts (pure core): a change seen on screen written as transform text in the
 * coordinates of a parent, merging with an existing transform, scale and angle from a drag of a handle,
 * a matrix applied to path data and points.
 *
 * Run only this file:
 *   NODE_OPTIONS= node --test transform.lib.test.ts
 */
import { describe, it } from "node:test";
import assert from "node:assert";

import { apply, multiply, parseTransform, rotate, scale, translate } from "./geometry.lib.ts";
import type { Matrix, Point } from "./geometry.lib.ts";
import { angleFromDrag, applyMatrixToPath, applyMatrixToPoints, handlePoint, matrixToText, prependTransform, scaleAbout, scaleFromDrag, toParentSpace, uniformScale } from "./transform.lib.ts";

const close = (a: Point, b: Point, eps = 1e-6): void => {
  assert.ok(Math.abs(a.x - b.x) < eps && Math.abs(a.y - b.y) < eps, `${JSON.stringify(a)} != ${JSON.stringify(b)}`);
};

const sameMatrix = (a: Matrix, b: Matrix, eps = 1e-4): void => {
  for (const key of ["a", "b", "c", "d", "e", "f"] as const) {
    assert.ok(Math.abs(a[key] - b[key]) < eps, `${key}: ${a[key]} != ${b[key]}`);
  }
};

describe("transform.lib.test.ts: text of a matrix", () => {
  it("no change is no text", () => {
    assert.strictEqual(matrixToText(translate(0, 0), 2), "");

    assert.strictEqual(matrixToText(translate(0.001, 0), 2), "");
  });

  it("move, scale, scale around a point", () => {
    assert.strictEqual(matrixToText(translate(5, -2.5), 2), "translate(5,-2.5)");

    assert.strictEqual(matrixToText(scale(2, 2), 2), "scale(2)");

    assert.strictEqual(matrixToText(scale(2, 0.5), 2), "scale(2,0.5)");

    assert.strictEqual(matrixToText(scaleAbout({ x: 10, y: 10 }, 2, 2), 2), "translate(-10,-10) scale(2)");

    assert.strictEqual(matrixToText(scaleAbout({ x: 10, y: 0 }, -1, 1), 2), "translate(20,0) scale(-1,1)");
  });

  it("rotation around a point", () => {
    assert.strictEqual(matrixToText(rotate(30), 2), "rotate(30)");

    assert.strictEqual(matrixToText(rotate(90, 10, 20), 2), "rotate(90 10 20)");

    assert.strictEqual(matrixToText(rotate(-45, 3.5, 7), 2), "rotate(-45 3.5 7)");

    // half a turn is the same matrix as a mirror in both directions: the first reading which fits is written
    assert.strictEqual(matrixToText(rotate(180, 5, 5), 2), "translate(10,10) scale(-1)");
  });

  it("anything else is a matrix", () => {
    assert.strictEqual(matrixToText(multiply(rotate(30), scale(2, 1)), 2), "matrix(1.73205 1 -0.5 0.86603 0 0)");
  });

  it("the text means the same matrix (within the written precision)", () => {
    const samples = [translate(3.25, -8), scaleAbout({ x: 12, y: 7 }, 1.5, 0.75), rotate(33, 40, 20), multiply(rotate(10), scale(2, 3)), scaleAbout({ x: 5, y: 5 }, -1, 1)];

    for (const sample of samples) {
      sameMatrix(parseTransform(matrixToText(sample, 3)), sample, 1e-2);
    }
  });
});

describe("transform.lib.test.ts: into the coordinates of the parent", () => {
  it("X1: a move on screen inside of a rotated and scaled parent", () => {
    // parent: scaled 2 and turned 90 degrees
    const parent = multiply(rotate(90), scale(2, 2));

    const change = toParentSpace(parent, translate(10, 0)) as Matrix;

    // 10 pixels to the right on screen is 5 units "up" for the parent
    assert.strictEqual(matrixToText(change, 2), "translate(0,-5)");

    // proof: a point of the parent, changed and then shown, lands 10 pixels to the right of where it was
    const point = { x: 3, y: 4 };

    close(apply(parent, apply(change, point)), { x: apply(parent, point).x + 10, y: apply(parent, point).y });
  });

  it("a scale around a point of the screen, inside of a moved parent", () => {
    const parent = multiply(translate(100, 50), scale(3, 3));

    const change = toParentSpace(parent, scaleAbout({ x: 130, y: 80 }, 2, 2)) as Matrix;

    // the pivot (130,80) on screen is (10,10) for the parent
    assert.strictEqual(matrixToText(change, 2), "translate(-10,-10) scale(2)");
  });

  it("a parent which cannot be inverted gives nothing", () => {
    assert.strictEqual(toParentSpace(scale(0, 0), translate(1, 1)), null);
  });
});

describe("transform.lib.test.ts: merging with what is there", () => {
  it("X2: the change goes in front of the old transform", () => {
    assert.strictEqual(prependTransform("rotate(30)", translate(5, 0), 2), "translate(5,0) rotate(30)");

    assert.strictEqual(prependTransform("scale(2)", rotate(90, 1, 1), 2), "rotate(90 1 1) scale(2)");

    // the picture: old transform first, then the change
    const before = parseTransform("rotate(30)");

    sameMatrix(parseTransform(prependTransform("rotate(30)", translate(5, 0), 2)), multiply(translate(5, 0), before));
  });

  it("X3: moves are added up instead of piling up", () => {
    let text = "";

    for (let index = 0; index < 10; index += 1) {
      text = prependTransform(text, translate(1, 0), 2);
    }

    assert.strictEqual(text, "translate(10,0)");

    assert.strictEqual(prependTransform("translate(10,5) rotate(30)", translate(-4, 1), 2), "translate(6,6) rotate(30)");

    assert.strictEqual(prependTransform("translate(10) scale(2)", translate(1, 1), 2), "translate(11,1) scale(2)");
  });

  it("a move back to where it was removes the transform", () => {
    assert.strictEqual(prependTransform("translate(5,5)", translate(-5, -5), 2), "");

    assert.strictEqual(prependTransform("translate(5,5) rotate(10)", translate(-5, -5), 2), "rotate(10)");
  });

  it("only a leading move is merged, and only with a move", () => {
    assert.strictEqual(prependTransform("rotate(10) translate(5,5)", translate(1, 1), 2), "translate(1,1) rotate(10) translate(5,5)");

    assert.strictEqual(prependTransform("translate(5,5)", scale(2, 2), 2), "scale(2) translate(5,5)");

    assert.strictEqual(prependTransform("", translate(0, 0), 2), "");
  });
});

describe("transform.lib.test.ts: handles", () => {
  const box = { left: 100, top: 100, right: 200, bottom: 150 };

  it("where the handles sit", () => {
    assert.deepStrictEqual(handlePoint(box, "nw"), { x: 100, y: 100 });

    assert.deepStrictEqual(handlePoint(box, "n"), { x: 150, y: 100 });

    assert.deepStrictEqual(handlePoint(box, "se"), { x: 200, y: 150 });

    assert.deepStrictEqual(handlePoint(box, "w"), { x: 100, y: 125 });
  });

  it("corner: the opposite corner stays", () => {
    assert.deepStrictEqual(scaleFromDrag(box, "se", { x: 300, y: 175 }), { sx: 2, sy: 1.5, pivot: { x: 100, y: 100 } });

    assert.deepStrictEqual(scaleFromDrag(box, "nw", { x: 150, y: 125 }), { sx: 0.5, sy: 0.5, pivot: { x: 200, y: 150 } });
  });

  it("side: one direction only", () => {
    assert.deepStrictEqual(scaleFromDrag(box, "e", { x: 250, y: 999 }), { sx: 1.5, sy: 1, pivot: { x: 100, y: 125 } });

    assert.deepStrictEqual(scaleFromDrag(box, "n", { x: 999, y: 50 }), { sx: 1, sy: 2, pivot: { x: 150, y: 150 } });
  });

  it("shift keeps proportions, the bigger change wins", () => {
    assert.deepStrictEqual(scaleFromDrag(box, "se", { x: 300, y: 160 }, { proportional: true }), { sx: 2, sy: 2, pivot: { x: 100, y: 100 } });

    assert.deepStrictEqual(scaleFromDrag(box, "e", { x: 250, y: 0 }, { proportional: true }), { sx: 1.5, sy: 1.5, pivot: { x: 100, y: 125 } });
  });

  it("alt scales around the centre", () => {
    assert.deepStrictEqual(scaleFromDrag(box, "se", { x: 250, y: 175 }, { fromCentre: true }), { sx: 2, sy: 2, pivot: { x: 150, y: 125 } });
  });

  it("X5: through the fixed point the object is flipped, never of no size", () => {
    const through = scaleFromDrag(box, "e", { x: 50, y: 125 });

    assert.strictEqual(through.sx, -0.5);

    const exactly = scaleFromDrag(box, "e", { x: 100, y: 125 });

    assert.strictEqual(exactly.sx, 0.01);

    const corner = scaleFromDrag(box, "se", { x: 100, y: 100 });

    assert.ok(Number.isFinite(corner.sx) && Number.isFinite(corner.sy) && corner.sx !== 0 && corner.sy !== 0);
  });

  it("a box of no width does not divide by zero", () => {
    const flat = { left: 100, top: 100, right: 100, bottom: 150 };

    assert.deepStrictEqual(scaleFromDrag(flat, "se", { x: 180, y: 200 }), { sx: 1, sy: 2, pivot: { x: 100, y: 100 } });
  });

  it("angle of a drag around the centre, the short way, in steps with a constraint", () => {
    const centre = { x: 0, y: 0 };

    assert.strictEqual(Math.round(angleFromDrag(centre, { x: 10, y: 0 }, { x: 0, y: 10 })), 90);

    assert.strictEqual(Math.round(angleFromDrag(centre, { x: 10, y: 0 }, { x: 0, y: -10 })), -90);

    // from 170 to -170 degrees is 20 degrees, not -340
    assert.strictEqual(Math.round(angleFromDrag(centre, { x: -10, y: 1.763 }, { x: -10, y: -1.763 })), 20);

    assert.strictEqual(angleFromDrag(centre, { x: 10, y: 0 }, { x: 10, y: 4 }, 15), 15);

    assert.strictEqual(angleFromDrag(centre, { x: 10, y: 0 }, { x: 10, y: 1 }, 15), 0);
  });
});

describe("transform.lib.test.ts: into the coordinates", () => {
  it("every point of the path is moved; relative commands, H and V become absolute", () => {
    const result = applyMatrixToPath("M10 10 h20 v10 l-5 5 c1 1 2 2 3 3 q1 0 2 2 z", translate(100, 0), 2);

    assert.deepStrictEqual(result, { ok: true, value: "M110 10 L130 10 L130 20 L125 25 C126 26 127 27 128 28 Q129 28 130 30 Z" });
  });

  it("the path drawn without the transform is the picture it was with it", () => {
    const m = multiply(rotate(90, 10, 10), scale(2, 2));

    const result = applyMatrixToPath("M10 10 L20 10 L20 20", m, 3);

    const expected = [
      { x: 10, y: 10 },
      { x: 20, y: 10 },
      { x: 20, y: 20 },
    ]
      .map((point) => apply(m, point))
      .map((point, index) => `${index === 0 ? "M" : "L"}${Number(point.x.toFixed(3))} ${Number(point.y.toFixed(3))}`)
      .join(" ");

    assert.deepStrictEqual(result, { ok: true, value: expected });
  });

  it("X6: a path with arcs is refused", () => {
    const result = applyMatrixToPath("M0 0 A5 5 0 0 1 10 0", scale(2, 1), 2);

    assert.deepStrictEqual(result, { ok: false, reason: "the path has arcs: convert them to curves first" });
  });

  it("path data which cannot be read is refused", () => {
    const result = applyMatrixToPath("M0 0 L", translate(1, 1), 2);

    assert.strictEqual(result.ok, false);
  });

  it("points", () => {
    assert.strictEqual(
      applyMatrixToPoints(
        [
          { x: 0, y: 0 },
          { x: 10, y: 0 },
          { x: 5, y: 8 },
        ],
        scaleAbout({ x: 0, y: 0 }, 2, 0.5),
        2,
      ),
      "0,0 20,0 10,4",
    );
  });

  it("how much bigger: one number, or none when uneven", () => {
    assert.strictEqual(uniformScale(scale(2, 2)), 2);

    assert.ok(Math.abs((uniformScale(multiply(rotate(30), scale(3, 3))) as number) - 3) < 1e-9);

    assert.strictEqual(uniformScale(translate(5, 5)), 1);

    // a mirror is as big as the original
    assert.strictEqual(uniformScale(scale(-1, 1)), 1);

    assert.strictEqual(uniformScale(scale(2, 1)), null);

    assert.strictEqual(uniformScale({ a: 1, b: 0, c: 0.5, d: 1, e: 0, f: 0 }), null);
  });
});
