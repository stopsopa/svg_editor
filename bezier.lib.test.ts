// Unit tests of bezier.lib.ts. Run only this file: node --test bezier.lib.test.ts
import { describe, it } from "node:test";
import assert from "node:assert";
import * as b from "./bezier.lib.ts";
import { distance, flattenCubic, lerp, nearestOnCubic, type Cubic, type Point } from "./geometry.lib.ts";
import { parsePath, toAbsolute, writePath } from "./pathdata.lib.ts";
import { closeTo, pointCloseTo, randomFrom } from "./testing.helpers.ts";

const TOLERANCE = { angleToleranceDeg: 2, lengthTolerancePct: 2 };

const load = (d: string) => b.fromAbsolute(toAbsolute(parsePath(d)), TOLERANCE);

const save = (path: b.BezierPath, decimals = 3) => writePath(b.toAbsoluteSegments(path), decimals).d;

const at = (index: number, sub = 0): b.Ref => ({ sub, index });

/** one of 7 allowed states, and no handles where they mean nothing */
function assertValid(path: b.BezierPath, message = ""): void {
  path.forEach(({ anchors }, sub) =>
    anchors.forEach((a, index) => {
      assert.ok(a.type === "corner" || (a.in !== null && a.out !== null), `${message} ${a.type} without a handle`);
      for (const side of ["in", "out"] as const) {
        assert.ok(a[side] === null || b.canHaveHandle(path, { sub, index }, side), `${message} useless handle`);
      }
    }),
  );
}

function outline(path: b.BezierPath): Cubic[] {
  return path.flatMap(({ anchors }, sub) => anchors.flatMap((_, index) => b.curvesTo(path, { sub, index })));
}

/** biggest distance between two outlines */
function difference(one: Cubic[], two: Cubic[]): number {
  const samples = (list: Cubic[]) => list.flatMap((c) => [c[0], ...flattenCubic(c, 0.05)]);
  const from = (points: Point[], curves: Cubic[]) =>
    Math.max(...points.map((p) => Math.min(...curves.map((c) => nearestOnCubic(c, p).distance))));
  return Math.max(from(samples(one), two), from(samples(two), one));
}

const PATHS = [
  "M10 10 h80 v30 a10 10 0 0 1 -10 10 H10 z",
  "M0 0 C10 0 20 10 20 20 S30 40 40 40",
  "M0 0 Q10 20 20 0 T40 0 T60 10",
  "M0 0 L50 0 L50 50 L0 0 Z M10 5 L20 5 L20 15 z l-5 -5 l-5 5",
  "M0 0 C0 30 40 30 40 0 C40 -30 0 -30 0 0 Z",
  "M5 5 A20 10 30 1 0 40 30 L0 50",
  "M10 10 L20 20",
];

describe("bezier", () => {
  it("path which was not edited is written the same", () => {
    for (const d of [...PATHS, "M0 0C0 0 10 10 10 10L5 5", "M0 0zz", "M1 1M2 2h3"]) {
      assert.strictEqual(save(load(d)), d.replace("zz", "z"));
    }
  });

  it("closing point written explicitly is one anchor", () => {
    const [subpath] = load("M0 0 C0 30 40 30 40 0 C40 -30 0 -30 0 0 Z");
    assert.strictEqual(subpath.anchors.length, 2);
    assert.strictEqual(subpath.anchors[0].type, "symmetric");
    const moved = save(b.moveAnchors(load("M0 0 L9 0 L9 9 L0 0 Z"), [at(0)], { x: 1, y: 2 }));
    assert.strictEqual(moved, "M1 2 L9 0 L9 9 L1 2 Z");
  });

  it("node type is estimated from positions", () => {
    const type = (inside: Point | null, out: Point | null) =>
      b.inferNodeType({ x: 0, y: 0, in: inside, out, arc: null, origin: null }, TOLERANCE);
    assert.strictEqual(type({ x: -10, y: 0 }, { x: 10, y: 0 }), "symmetric");
    assert.strictEqual(type({ x: -10, y: 0 }, { x: 10.1, y: 0 }), "symmetric");
    assert.strictEqual(type({ x: -10, y: 0 }, { x: 10.5, y: 0 }), "smooth");
    assert.strictEqual(type({ x: -10, y: 0 }, { x: 20, y: 0.6 }), "smooth"); // 1.7 degrees
    assert.strictEqual(type({ x: -10, y: 0 }, { x: 20, y: 0.8 }), "corner"); // 2.3 degrees
    assert.strictEqual(type({ x: 10, y: 0 }, { x: 10, y: 0 }), "corner");
    assert.strictEqual(type(null, { x: 10, y: 0 }), "corner");
    assert.strictEqual(type(null, null), "corner");
  });

  it("moveHandle respects the type", () => {
    const base = load("M0 0 C0 10 -10 20 0 20 C10 20 20 10 20 0");
    const move = (type: b.NodeType, alone = false) =>
      b.anchorOf(b.moveHandle(b.setNodeType(base, at(1), type), at(1), "out", { x: 0, y: 40 }, alone), at(1));
    assert.deepStrictEqual(move("symmetric").in, { x: 0, y: 0 });
    pointCloseTo(move("smooth").in as Point, { x: 0, y: 10 });
    assert.deepStrictEqual(move("corner").in, { x: -10, y: 20 });
    const alone = move("symmetric", true);
    assert.deepStrictEqual([alone.in, alone.type], [{ x: -10, y: 20 }, "corner"]);
  });

  it("chosen type is the one estimated after saving, also with rounded numbers", () => {
    const random = randomFrom(40);
    for (let n = 0; n < 5000; n += 1) {
      const decimals = random.integer(1, 3);
      // handles have at least 10 pixels on the screen when one rounding step is a tenth of a pixel
      const reach = () => 100 * 10 ** -decimals * random.between(1, 8);
      const polar = (r: number) => {
        const angle = random.between(0, 7);
        return { x: 50 + r * Math.cos(angle), y: 50 + r * Math.sin(angle) };
      };
      const start = load("M0 0 C1 1 40 50 50 50 C60 50 99 99 100 100");
      Object.assign(start[0].anchors[1], { in: polar(reach()), out: polar(reach()), type: "corner" });
      for (const type of ["symmetric", "smooth"] as const) {
        const path = b.setNodeType(start, at(1), type, random.pick(["in", "out", null]));
        const again = b.anchorOf(load(save(path, decimals)), at(1)).type;
        // lengths can be equal by chance, then smooth is read as symmetric: documented limit
        assert.ok(again === type || (type === "smooth" && again === "symmetric"), `${type} -> ${again}`);
      }
    }
  });

  it("documented limit: corner with handles in one line comes back as smooth", () => {
    const corner = b.setNodeType(load("M0 0 C0 0 -5 20 0 20 C10 20 20 10 20 0"), at(1), "corner");
    assert.strictEqual(b.anchorOf(corner, at(1)).type, "corner");
    assert.strictEqual(b.anchorOf(load(save(corner)), at(1)).type, "smooth");
  });

  it("insertAnchor doesn't change the shape: lines, curves, arcs, closing segment", () => {
    const random = randomFrom(50);
    for (const d of PATHS) {
      const path = load(d);
      path.forEach(({ anchors }, sub) =>
        anchors.forEach((_, index) => {
          if (b.curvesTo(path, { sub, index }).length > 0) {
            const t = random.between(0.1, 0.9);
            const inserted = b.insertAnchor(path, { sub, index }, t);
            assertValid(inserted.path, d);
            const written = load(save(inserted.path, 5));
            assert.strictEqual(written[sub].anchors.length, anchors.length + 1, d);
            const off = difference(outline(path), outline(written));
            // cubic approximation of an arc depends on where the arc is cut
            assert.ok(off < 0.02, `${d} [${sub}.${index}] ${off} ${save(inserted.path)}`);
          }
        }),
      );
    }
  });

  it("insert on a straight segment writes a line, arc stays an arc", () => {
    const h = b.insertAnchor(load("M0 0 h10 v5"), at(1), 0.5);
    assert.strictEqual(save(h.path), "M0 0 L5 0 h5 v5");
    const arc = b.insertAnchor(load("M0 0 A10 10 0 0 1 20 0"), at(1), 0.5);
    assert.strictEqual(save(arc.path), "M0 0 A10 10 0 0 1 10 -10 A10 10 0 0 1 20 0");
  });

  it("removeAnchors", () => {
    assert.strictEqual(save(b.removeAnchors(load("M0 0 L5 0 h5 v5"), [at(1)])), "M0 0 h10 v5");
    assert.strictEqual(save(b.removeAnchors(load("M0 0 L5 1 L9 9"), [at(0)])), "M5 1 L9 9");
    assert.strictEqual(save(b.removeAnchors(load("M0 0 L5 1 L9 9 z"), [at(0)])), "M5 1 L9 9 z");
    assert.strictEqual(save(b.removeAnchors(load("M0 0 L5 1"), [at(0)])), "");
    assert.strictEqual(save(b.removeAnchors(load("M0 0 L5 1 M1 1 h2 v2"), [at(0), at(1)])), "M1 1 h2 v2");
  });

  it("sharp and curved", () => {
    const curved = b.toggleSharp(load("M0 0 L10 10 L20 0"), at(1));
    const a = b.anchorOf(curved, at(1));
    assert.strictEqual(a.type, "symmetric");
    closeTo((a.in as Point).y, 10); // parallel to the line between neighbours
    assert.strictEqual(save(b.toggleSharp(curved, at(1))), "M0 0 L10 10 L20 0");
    // end of an open path has no second side
    assert.strictEqual(save(b.toggleSharp(load("M0 0 L10 10 L20 0"), at(0))), "M0 0 L10 10 L20 0");
  });

  it("closing, opening, arc to curves, reversing", () => {
    assert.strictEqual(save(b.closeSubpath(load("M0 0 L9 0 L9 9"), 0)), "M0 0 L9 0 L9 9Z");
    assert.strictEqual(save(b.openSubpath(load("M0 0 L9 0 L9 9 z"), 0)).trim(), "M0 0 L9 0 L9 9");
    for (const d of PATHS) {
      const path = load(d);
      const reversed = path.reduce((all, _, sub) => b.reverse(all, sub), path);
      assertValid(reversed, d);
      assert.ok(difference(outline(path), outline(load(save(reversed, 5)))) < 0.02, d);
      path.forEach(({ anchors }, sub) =>
        anchors.forEach(({ arc }, index) => {
          if (arc) {
            const converted = b.arcToCurves(path, { sub, index });
            assertValid(converted, d);
            assert.ok(!/a/i.test(save(converted)), save(converted));
            assert.ok(difference(outline(path), outline(converted)) < 0.001);
          }
        }),
      );
    }
  });

  it("nearestSegment", () => {
    const hit = b.nearestSegment(load("M0 0 L10 0 L10 10 z"), { x: 5, y: 6 });
    assert.deepStrictEqual(hit?.ref, at(0)); // closing segment
    const middle = lerp({ x: 10, y: 10 }, { x: 0, y: 0 }, hit?.t as number);
    pointCloseTo(middle, { x: 5.5, y: 5.5 }, 1e-3);
  });

  it("any sequence of operations gives a valid path which survives saving", () => {
    const random = randomFrom(60);
    for (let n = 0; n < 3000; n += 1) {
      let path = load(random.pick(PATHS));
      const history: string[] = [save(path)];
      for (let k = 0; k < 12 && path.length > 0; k += 1) {
        const sub = random.integer(0, path.length - 1);
        const ref = { sub, index: random.integer(0, path[sub].anchors.length - 1) };
        const side = random.pick(["in", "out"] as const);
        const operations: Record<string, () => b.BezierPath> = {
          move: () => b.moveAnchors(path, [ref], random.point(20)),
          handle: () => b.moveHandle(path, ref, side, random.point(50), random.next() < 0.3),
          type: () =>
            b.setNodeType(path, ref, random.pick(["symmetric", "smooth", "corner"]), random.pick([side, null])),
          unhandle: () => b.removeHandle(path, ref, side),
          toggle: () => b.toggleSharp(path, ref),
          insert: () =>
            b.curvesTo(path, ref).length ? b.insertAnchor(path, ref, random.between(0.05, 0.95)).path : path,
          remove: () => b.removeAnchors(path, [ref]),
          close: () => (path[sub].anchors.length > 2 ? b.closeSubpath(path, sub) : path),
          open: () => (path[sub].closed ? b.openSubpath(path, sub) : path),
          arc: () => b.arcToCurves(path, ref),
          reverse: () => b.reverse(path, sub),
          reload: () => load(save(path)),
        };
        const name = random.pick(Object.keys(operations));
        path = operations[name]();
        history.push(`${name} ${sub}.${ref.index} ${save(path)}`);
        const message = history.join("\n");
        assertValid(path, message);
        const again = load(save(path));
        assert.strictEqual(again.length, path.length, message);
        path.forEach(({ anchors, closed }, i) => {
          assert.strictEqual(again[i].closed, closed, message);
          // anchors in one place at the closing point get merged by loading
          if (again[i].anchors.length === anchors.length) {
            anchors.forEach((a, j) => assert.ok(distance(a, again[i].anchors[j]) < 0.01, message));
          }
        });
      }
    }
  });
});
