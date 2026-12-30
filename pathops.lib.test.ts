// Unit tests of pathops.lib.ts and intersect.lib.ts. Run only this file: node --test pathops.lib.test.ts
import { describe, it } from "node:test";
import assert from "node:assert";
import { curvesTo, fromAbsolute, toAbsoluteSegments, type BezierPath } from "./bezier.lib.ts";
import { cubicAt, distance, flattenCubic, nearestOnCubic, type Cubic, type Point } from "./geometry.lib.ts";
import { addPointsAt, crossCurves, crossPaths } from "./intersect.lib.ts";
import { parsePath, toAbsolute, writePath } from "./pathdata.lib.ts";
import { extendSubpath, flattenPath, joinSubpaths, simplifyPath, splitAt, trimSubpath } from "./pathops.lib.ts";
import { closeTo, pointCloseTo, randomFrom } from "./testing.helpers.ts";

const load = (d: string) => fromAbsolute(toAbsolute(parsePath(d)), { angleToleranceDeg: 2, lengthTolerancePct: 2 });

const save = (path: BezierPath, decimals = 2) => writePath(toAbsoluteSegments(path), decimals).d;

const outline = (path: BezierPath): Cubic[] =>
  path.flatMap(({ anchors }, sub) => anchors.flatMap((_, index) => curvesTo(path, { sub, index })));

const apart = (one: Cubic[], two: Cubic[]): number => {
  const points = (list: Cubic[]) => list.flatMap((c) => [0, 0.2, 0.4, 0.6, 0.8, 1].map((t) => cubicAt(c, t)));
  const far = (from: Point[], to: Cubic[]) =>
    Math.max(...from.map((p) => Math.min(...to.map((c) => nearestOnCubic(c, p).distance))));
  return Math.max(far(points(one), two), far(points(two), one));
};

const total = (path: BezierPath): number =>
  outline(path).reduce((sum, c) => {
    let from = c[0];
    return sum + flattenCubic(c, 0.001).reduce((s, p) => ((s += distance(from, p)), (from = p), s), 0);
  }, 0);

describe("pathops", () => {
  it("split", () => {
    assert.strictEqual(save(splitAt(load("M0 0 L5 0 L9 9"), { sub: 0, index: 1 })), "M0 0L5 0M5 0L9 9");
    assert.strictEqual(save(splitAt(load("M0 0 L5 0 L9 9 z"), { sub: 0, index: 1 })), "M5 0L9 9L0 0L5 0");
    const curved = load("M0 0 C0 30 40 30 40 0 A20 10 0 0 0 0 0 Z");
    for (const index of [0, 1]) {
      assert.ok(apart(outline(curved), outline(splitAt(curved, { sub: 0, index }))) < 1e-6);
    }
  });

  it("join: nearest ends, in one place or with a line", () => {
    assert.strictEqual(save(joinSubpaths(load("M0 0 L5 0 M5 0 L9 9"), 0, 1)), "M0 0L5 0L9 9");
    assert.strictEqual(save(joinSubpaths(load("M0 0 L5 0 M9 9 L6 0"), 0, 1)), "M0 0L5 0L6 0L9 9");
    assert.strictEqual(save(joinSubpaths(load("M5 0 L0 0 M6 0 L9 9"), 0, 1)), "M0 0L5 0L6 0L9 9");
    const closed = load("M0 0 L5 0 L5 5 z M9 9 h1");
    assert.strictEqual(joinSubpaths(closed, 0, 1), closed);
  });

  it("flatten: only lines, within tolerance, straight parts have no new points", () => {
    const path = load("M0 0 H50 C60 0 60 30 50 30 A20 20 0 0 1 10 30 Q0 20 0 0 Z");
    const flat = flattenPath(path, 0.3);
    assert.ok(!/[CAQ]/i.test(save(flat)));
    assert.ok(apart(outline(path), outline(flat)) < 0.35);
    assert.strictEqual(save(flattenPath(load("M0 0 h10 v10 z"), 0.1)), "M0 0L10 0L10 10Z");
  });

  it("simplify: fewer points, the shape within tolerance", () => {
    const line = load("M0 0 L10 0.01 L20 0 L30 0 L30 30");
    assert.strictEqual(save(simplifyPath(line, 0.1)), "M0 0L30 0L30 30");
    // a curve cut to many pieces comes back as one
    let cut = load("M0 0 C0 50 100 50 100 0");
    const original = outline(cut);
    cut = addPointsAt(
      cut,
      [0.2, 0.35, 0.5, 0.8].map((t) => ({ ref: { sub: 0, index: 1 }, t })),
    );
    assert.strictEqual(cut[0].anchors.length, 6);
    const simple = simplifyPath(cut, 0.05);
    assert.strictEqual(simple[0].anchors.length, 2);
    assert.ok(apart(original, outline(simple)) < 0.1);
    const random = randomFrom(120);
    for (let i = 0; i < 60; i += 1) {
      const d = `M0 0 ${Array.from({ length: 8 }, () => `S${random.integer(0, 99)} ${random.integer(0, 99)} ${random.integer(0, 99)} ${random.integer(0, 99)}`).join(" ")} z`;
      const path = load(d);
      const result = simplifyPath(path, 1);
      assert.ok(apart(outline(path), outline(result)) < 1.7, d);
    }
  });

  it("trim and extend", () => {
    assert.strictEqual(save(trimSubpath(load("M0 0 H100"), 0, 0.25, 0.75)), "M25 0L75 0");
    const path = load("M0 0 C0 50 100 50 100 0 H200 A30 30 0 0 1 260 0");
    const size = total(path);
    for (const [from, to] of [
      [0, 0.5],
      [0.3, 1],
      [0.1, 0.35],
      [0.45, 0.97],
    ]) {
      const part = trimSubpath(path, 0, from, to);
      closeTo(total(part), size * (to - from), size * 0.004, `${from} ${to}`);
      assert.ok(
        outline(part).every(
          (c) => Math.min(...outline(path).map((o) => nearestOnCubic(o, cubicAt(c, 0.5)).distance)) < 0.05,
        ),
      );
    }
    assert.strictEqual(save(extendSubpath(load("M10 0 H20 V10"), 0, 5)), "M5 0L10 0L20 0L20 10L20 15");
  });
});

describe("intersect", () => {
  it("known crossings", () => {
    const [cross] = crossPaths(load("M0 0 L10 10"), load("M0 10 L10 0"));
    pointCloseTo(cross.point, { x: 5, y: 5 }, 1e-4);
    // circle and a line through its middle
    const circle = load("M10 0 A10 10 0 0 1 -10 0 A10 10 0 0 1 10 0 Z");
    const hits = crossPaths(circle, load("M-20 0 H20 M0 -20 V20")).map((c) => c.point);
    assert.strictEqual(hits.length, 4);
    hits.forEach((p) => closeTo(Math.hypot(p.x, p.y), 10, 0.01));
    assert.deepStrictEqual(crossPaths(load("M0 0 H10"), load("M0 1 H10")), []);
  });

  it("random curves: nothing is missed, compared with dense polylines", () => {
    const random = randomFrom(130);
    for (let i = 0; i < 150; i += 1) {
      const curve = (): Cubic => [random.point(), random.point(), random.point(), random.point()];
      const [a, b] = [curve(), curve()];
      const found = crossCurves(a, b);
      found.forEach(({ t, u }) => assert.ok(distance(cubicAt(a, t), cubicAt(b, u)) < 1e-3));
      const line = (c: Cubic) => Array.from({ length: 201 }, (_, k) => cubicAt(c, k / 200));
      const [p, q] = [line(a), line(b)];
      const side = (o: Point, x: Point, y: Point) => (x.x - o.x) * (y.y - o.y) - (x.y - o.y) * (y.x - o.x);
      for (let k = 1; k < p.length; k += 1) {
        for (let m = 1; m < q.length; m += 1) {
          const crossing =
            side(p[k - 1], p[k], q[m - 1]) * side(p[k - 1], p[k], q[m]) < 0 &&
            side(q[m - 1], q[m], p[k - 1]) * side(q[m - 1], q[m], p[k]) < 0;
          if (crossing) {
            assert.ok(
              found.some((f) => distance(f.point, p[k]) < 3),
              `${i}: missed near ${p[k].x} ${p[k].y}`,
            );
          }
        }
      }
    }
  });

  it("points added in crossings keep the shape", () => {
    const one = load("M0 0 C40 60 60 -60 100 0 z");
    const two = load("M50 -30 V30 M20 -30 L25 30 M0 5 H100");
    const list = crossPaths(one, two);
    assert.ok(list.length >= 5);
    const result = addPointsAt(
      one,
      list.map((c) => c.one),
    );
    assert.strictEqual(result[0].anchors.length, one[0].anchors.length + list.length);
    assert.ok(apart(outline(one), outline(result)) < 0.01);
    list.forEach((c) => assert.ok(result[0].anchors.some((a) => distance(a, c.point) < 0.05)));
  });
});
