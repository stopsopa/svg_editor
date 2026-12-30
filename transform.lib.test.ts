// Unit tests of the pure part of transform.lib.ts. Run only this file: node --test transform.lib.test.ts
import { describe, it } from "node:test";
import assert from "node:assert";
import {
  apply,
  cubicAt,
  multiply,
  parseTransform,
  rotation,
  scaling,
  translation,
  type Matrix,
} from "./geometry.lib.ts";
import { curvesOf, parsePath, toAbsolute } from "./pathdata.lib.ts";
import { closeTo, pointCloseTo, randomFrom } from "./testing.helpers.ts";
import {
  around,
  formatMatrix,
  rotationAngle,
  scaleFromHandle,
  transformSegments,
  translateText,
} from "./transform.lib.ts";

describe("transform", () => {
  it("matrix is written in the simplest way and means the same", () => {
    assert.strictEqual(formatMatrix(translation(0, 0), 3), "");
    assert.strictEqual(formatMatrix(translation(3, 0), 3), "translate(3 0)");
    assert.strictEqual(formatMatrix(scaling(2), 3), "scale(2)");
    assert.strictEqual(formatMatrix(multiply(translation(1, 2), scaling(2, -1)), 3), "translate(1 2) scale(2 -1)");
    assert.strictEqual(formatMatrix(rotation(30), 3), "rotate(30)");
    assert.strictEqual(formatMatrix(multiply(rotation(-90), scaling(3)), 3), "rotate(-90) scale(3)");
    const random = randomFrom(90);
    for (let i = 0; i < 2000; i += 1) {
      const m = multiply(
        multiply(translation(random.between(-99, 99), random.between(-99, 99)), rotation(random.between(-180, 180))),
        random.next() < 0.5
          ? scaling(random.between(0.1, 9))
          : scaling(random.between(0.1, 9), random.between(-9, -0.1)),
      );
      const p = random.point(50);
      pointCloseTo(apply(parseTransform(formatMatrix(m, 4)), p), apply(m, p), 0.02, formatMatrix(m, 4));
    }
  });

  it("moving keeps the rest of the text", () => {
    assert.strictEqual(translateText("", { x: 1, y: 2 }, 1), "translate(1 2)");
    assert.strictEqual(translateText("rotate(45 3,3)", { x: 1, y: 2 }, 1), "translate(1 2) rotate(45 3,3)");
    assert.strictEqual(translateText("translate(5) scale(2)", { x: 1, y: 2 }, 1), "translate(6 2) scale(2)");
    assert.strictEqual(translateText("translate(5,-1),scale(2)", { x: -5, y: 1 }, 1), "scale(2)");
  });

  it("scaling by handles", () => {
    const box = { x: 10, y: 10, width: 20, height: 10 };
    const free = { proportional: false, centred: false };
    const m = scaleFromHandle(box, "se", { x: 50, y: 40 }, free);
    pointCloseTo(apply(m, { x: 30, y: 20 }), { x: 50, y: 40 });
    pointCloseTo(apply(m, { x: 10, y: 10 }), { x: 10, y: 10 });
    const side = scaleFromHandle(box, "w", { x: 0, y: 99 }, free);
    pointCloseTo(apply(side, { x: 10, y: 10 }), { x: 0, y: 10 });
    const same = scaleFromHandle(box, "se", { x: 50, y: 21 }, { proportional: true, centred: false });
    assert.strictEqual(same.a, same.d);
    const middle = scaleFromHandle(box, "ne", { x: 40, y: 5 }, { proportional: false, centred: true });
    pointCloseTo(apply(middle, { x: 20, y: 15 }), { x: 20, y: 15 });
    // squashed to nothing or without width: still can be turned back
    for (const to of [
      { x: 10, y: 10 },
      { x: 10.0001, y: 10 },
    ]) {
      assert.ok(Math.abs(scaleFromHandle(box, "se", to, free).a) >= 0.001);
    }
    assert.strictEqual(scaleFromHandle({ ...box, width: 0 }, "se", { x: 50, y: 40 }, free).a, 1);
  });

  it("rotation", () => {
    closeTo(rotationAngle({ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 0, y: 5 }, 0), 90);
    closeTo(rotationAngle({ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 5, y: 4 }, 15), 45);
    pointCloseTo(apply(around({ x: 5, y: 5 }, rotation(90)), { x: 6, y: 5 }), { x: 5, y: 6 });
  });

  it("path transformed has every point where the matrix puts it, arcs stay arcs when they can", () => {
    const d = "M10 10 h20 q5 5 10 0 a20 10 30 0 1 20 15 A7 7 0 1 0 40 40 C1 2 3 4 5 6 z";
    const outline = (segments: ReturnType<typeof toAbsolute>) => {
      let from = { x: 0, y: 0 };
      return segments.map((s) => {
        const curves = curvesOf(s, from);
        from = s.to;
        return curves;
      });
    };
    const random = randomFrom(91);
    for (let i = 0; i < 300; i += 1) {
      const flip = random.pick([1, -1]);
      const k = random.between(0.2, 4);
      const similar = random.next() < 0.6;
      const m: Matrix = multiply(
        multiply(translation(random.between(-9, 9), 3), rotation(random.between(0, 360))),
        similar ? scaling(k * flip, k) : scaling(k, random.between(0.2, 4) * flip),
      );
      const before = toAbsolute(parsePath(d));
      const after = transformSegments(before, m);
      if (similar) {
        assert.strictEqual(after.map((s) => s.type).join(""), before.map((s) => s.type).join(""));
        outline(before).forEach((curves, n) =>
          curves.forEach((curve, c) =>
            pointCloseTo(cubicAt(outline(after)[n][c], 0.4), apply(m, cubicAt(curve, 0.4)), 0.02, `${n}.${c}`),
          ),
        );
      } else {
        assert.ok(!after.some((s) => s.type === "A"));
      }
    }
  });
});
