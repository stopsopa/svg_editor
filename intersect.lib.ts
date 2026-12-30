/**
 * Places where paths cross. Pure.
 *
 * Two curves are halved again and again, and only pairs of pieces whose boxes touch are kept. Pieces almost straight
 * are crossed as lines, the result is polished with a few steps of Newton's method.
 */
import { curvesTo, insertAnchor, type BezierPath, type Ref } from "./bezier.lib.ts";
import { boxOf, cubicAt, distance, splitCubic, type Cubic, type Point } from "./geometry.lib.ts";

export type Crossing = { t: number; u: number; point: Point };

const touching = (a: Cubic, b: Cubic): boolean => {
  const [p, q] = [boxOf(a), boxOf(b)] as NonNullable<ReturnType<typeof boxOf>>[];

  return p.x <= q.x + q.width && q.x <= p.x + p.width && p.y <= q.y + q.height && q.y <= p.y + p.height;
};

const size = (c: Cubic): number => {
  const box = boxOf(c) as NonNullable<ReturnType<typeof boxOf>>;

  return Math.max(box.width, box.height);
};

const slope = ([a, b, c, d]: Cubic, t: number): Point => {
  const u = 1 - t;

  const f = (k: "x" | "y"): number => 3 * u * u * (b[k] - a[k]) + 6 * u * t * (c[k] - b[k]) + 3 * t * t * (d[k] - c[k]);

  return { x: f("x"), y: f("y") };
};

function polish(a: Cubic, b: Cubic, t: number, u: number): [number, number] {
  let [s, v] = [t, u];

  for (let i = 0; i < 8; i += 1) {
    const [p, q] = [cubicAt(a, s), cubicAt(b, v)];

    const [f, g] = [slope(a, s), slope(b, v)];

    const det = f.x * -g.y + g.x * f.y;

    if (Math.abs(det) < 1e-12) {
      break;
    }

    const [dx, dy] = [q.x - p.x, q.y - p.y];

    s = Math.min(1, Math.max(0, s + (dx * -g.y + g.x * dy) / det));

    v = Math.min(1, Math.max(0, v + (f.x * dy - f.y * dx) / det));
  }

  return [s, v];
}

export function crossCurves(a: Cubic, b: Cubic, tolerance = 1e-4): Crossing[] {
  const found: Crossing[] = [];

  let budget = 20000; // curves lying on each other touch everywhere, there is no list of points for them

  const visit = (p: Cubic, q: Cubic, t0: number, t1: number, u0: number, u1: number): void => {
    budget -= 1;

    if (budget < 0 || !touching(p, q)) {
      return;
    }

    if (size(p) < tolerance * 10 && size(q) < tolerance * 10) {
      const [t, u] = polish(a, b, (t0 + t1) / 2, (u0 + u1) / 2);

      const point = cubicAt(a, t);

      if (
        distance(point, cubicAt(b, u)) <= tolerance &&
        !found.some((f) => distance(f.point, point) <= tolerance * 50)
      ) {
        found.push({ t, u, point });
      }

      return;
    }

    const [tm, um] = [(t0 + t1) / 2, (u0 + u1) / 2];

    const [p1, p2] = splitCubic(p, 0.5);

    const [q1, q2] = splitCubic(q, 0.5);

    visit(p1, q1, t0, tm, u0, um);

    visit(p1, q2, t0, tm, um, u1);

    visit(p2, q1, tm, t1, u0, um);

    visit(p2, q2, tm, t1, um, u1);
  };

  visit(a, b, 0, 1, 0, 1);

  return budget < 0 ? [] : found.sort((x, y) => x.t - y.t);
}

export type PathCrossing = { point: Point; one: { ref: Ref; t: number }; two: { ref: Ref; t: number } };

function segments(path: BezierPath): { ref: Ref; curves: Cubic[] }[] {
  return path.flatMap(({ anchors }, sub) =>
    anchors.map((_, index) => ({ ref: { sub, index }, curves: curvesTo(path, { sub, index }) })),
  );
}

export function crossPaths(one: BezierPath, two: BezierPath): PathCrossing[] {
  const result: PathCrossing[] = [];

  for (const a of segments(one)) {
    for (const b of segments(two)) {
      a.curves.forEach((p, i) =>
        b.curves.forEach((q, k) => {
          for (const { t, u, point } of crossCurves(p, q)) {
            // a crossing in an anchor is found by both segments which meet there
            if (!result.some((r) => distance(r.point, point) < 1e-3)) {
              result.push({
                point,
                one: { ref: a.ref, t: (i + t) / a.curves.length },
                two: { ref: b.ref, t: (k + u) / b.curves.length },
              });
            }
          }
        }),
      );
    }
  }

  return result;
}

/** Points added in the places of crossings, the shape stays the same */
export function addPointsAt(path: BezierPath, places: { ref: Ref; t: number }[]): BezierPath {
  // from the end: adding a point changes numbers of the following ones and lengths of the rest of the segment
  const order = [...places]
    .filter(({ t }) => t > 1e-4 && t < 1 - 1e-4)
    .sort((a, b) => b.ref.sub - a.ref.sub || (b.ref.index || 1e9) - (a.ref.index || 1e9) || b.t - a.t);

  let result = path;

  let last: { ref: Ref; t: number } | null = null;

  for (const place of order) {
    const same = last !== null && last.ref.sub === place.ref.sub && last.ref.index === place.ref.index;

    const t = same ? place.t / (last as { t: number }).t : place.t;

    // after inserting into the closing segment, its beginning part arrives at the new last anchor
    const ref =
      same && place.ref.index === 0 ? { ...place.ref, index: result[place.ref.sub].anchors.length - 1 } : place.ref;

    result = insertAnchor(result, ref, t).path;

    last = place;
  }

  return result;
}
