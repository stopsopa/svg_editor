/**
 * Intersections: where two paths cross, and where a path crosses itself
 * (PLAN.md section 4, "Path operations"). The boolean operations are built on it.
 *
 * Curves and arcs are followed by straight pieces which stay within a tolerance of them (pathops.lib.ts),
 * and the straight pieces are intersected exactly. So a crossing is found within that tolerance of where
 * the true curves cross: the tolerance is the precision of the answer, chosen by the caller.
 *
 * What goes wrong (gallery of intersect.html):
 *   I1  a crossing exactly at the end of a piece is reported twice (once for each piece meeting there)
 *       or not at all
 *   I2  paths which only touch (a corner on a line) are missed, because nothing "crosses"
 *   I3  pieces lying on each other give endless crossings: they share a whole stretch, not points
 *   I4  the closing line of a closed path is forgotten: a line going through that side crosses nothing
 *   I5  crossings of curves are found too few or too many when the curve is cut too roughly
 *
 * Pure. Tested in node (intersect.lib.test.ts) and against the browser by intersect.e2e.ts.
 *
 * Usage:
 *
 *   intersections("M0 0 L10 10", "M0 10 L10 0", 0.01)   // [{ x: 5, y: 5 }]
 *   selfIntersections("M0 0 L10 10 L10 0 L0 10", 0.01)   // [{ x: 5, y: 5 }]
 */
import type { Point } from "./geometry.lib.ts";
import { flattenSubpath, subpathsOf } from "./pathops.lib.ts";

export type Segment = { a: Point; b: Point };

/**
 * The straight pieces a path is followed by, the closing line of closed subpaths included (I4).
 */
export function segmentsOf(d: string, tolerance: number): Segment[] {
  const segments: Segment[] = [];

  for (const subpath of subpathsOf(d)) {
    const points = flattenSubpath(subpath, tolerance);

    for (let index = 0; index + 1 < points.length; index += 1) {
      segments.push({ a: points[index], b: points[index + 1] });
    }

    const last = points[points.length - 1];

    if (subpath.closed && (last.x !== points[0].x || last.y !== points[0].y)) {
      segments.push({ a: last, b: points[0] });
    }
  }

  // pieces of no length cross nothing
  return segments.filter((segment) => segment.a.x !== segment.b.x || segment.a.y !== segment.b.y);
}

/**
 * Where two straight pieces meet: nothing, one point, or (when they lie on each other) the two ends of
 * the stretch they share (I3). eps: how close counts as touching (I2).
 */
export function segmentCrossing(p: Segment, q: Segment, eps: number): Point[] {
  const rx = p.b.x - p.a.x;

  const ry = p.b.y - p.a.y;

  const sx = q.b.x - q.a.x;

  const sy = q.b.y - q.a.y;

  const cross = rx * sy - ry * sx;

  const qpx = q.a.x - p.a.x;

  const qpy = q.a.y - p.a.y;

  const lengthP = Math.hypot(rx, ry);

  const lengthQ = Math.hypot(sx, sy);

  // parallel: either apart, or on one line
  if (Math.abs(cross) <= 1e-12 * lengthP * lengthQ) {
    // distance of q.a from the line of p
    if (Math.abs(qpx * ry - qpy * rx) / lengthP > eps) {
      return [];
    }

    // positions of the ends of q along p, as parts of p
    const t0 = (qpx * rx + qpy * ry) / (lengthP * lengthP);

    const t1 = t0 + (sx * rx + sy * ry) / (lengthP * lengthP);

    const low = Math.max(0, Math.min(t0, t1));

    const high = Math.min(1, Math.max(t0, t1));

    const slack = eps / lengthP;

    if (low > high + slack) {
      return [];
    }

    const at = (t: number): Point => ({ x: p.a.x + rx * t, y: p.a.y + ry * t });

    // touching end to end is one point, a shared stretch is its two ends
    return high - low <= slack ? [at((low + high) / 2)] : [at(low), at(high)];
  }

  const t = (qpx * sy - qpy * sx) / cross;

  const u = (qpx * ry - qpy * rx) / cross;

  // a little past an end still counts: an end lying on the other piece is a meeting (I2)
  const slackT = eps / lengthP;

  const slackU = eps / lengthQ;

  if (t < -slackT || t > 1 + slackT || u < -slackU || u > 1 + slackU) {
    return [];
  }

  const clamped = Math.min(1, Math.max(0, t));

  return [{ x: p.a.x + rx * clamped, y: p.a.y + ry * clamped }];
}

/**
 * Points which are nearer to each other than eps are one point (I1).
 */
export function mergeNear(points: Point[], eps: number): Point[] {
  const result: Point[] = [];

  for (const point of points) {
    if (!result.some((other) => Math.hypot(other.x - point.x, other.y - point.y) <= eps)) {
      result.push(point);
    }
  }

  return result;
}

/**
 * Where two paths meet. tolerance: how closely curves are followed, and how near points are one point.
 */
export function intersections(a: string, b: string, tolerance: number): Point[] {
  const first = segmentsOf(a, tolerance / 4);

  const second = segmentsOf(b, tolerance / 4);

  const found: Point[] = [];

  for (const p of first) {
    // boxes which are apart need no arithmetic
    const left = Math.min(p.a.x, p.b.x) - tolerance;

    const right = Math.max(p.a.x, p.b.x) + tolerance;

    const top = Math.min(p.a.y, p.b.y) - tolerance;

    const bottom = Math.max(p.a.y, p.b.y) + tolerance;

    for (const q of second) {
      if (Math.max(q.a.x, q.b.x) < left || Math.min(q.a.x, q.b.x) > right || Math.max(q.a.y, q.b.y) < top || Math.min(q.a.y, q.b.y) > bottom) {
        continue;
      }

      found.push(...segmentCrossing(p, q, tolerance / 100));
    }
  }

  return mergeNear(found, tolerance);
}

/**
 * Where a path crosses itself. Pieces which follow each other meet at their shared end by construction:
 * that is not a crossing.
 */
export function selfIntersections(d: string, tolerance: number): Point[] {
  const segments = segmentsOf(d, tolerance / 4);

  const found: Point[] = [];

  for (let i = 0; i < segments.length; i += 1) {
    for (let j = i + 1; j < segments.length; j += 1) {
      const p = segments[i];

      const q = segments[j];

      const shared = [p.a, p.b].some((end) => [q.a, q.b].some((other) => Math.hypot(end.x - other.x, end.y - other.y) <= tolerance / 100));

      const crossings = segmentCrossing(p, q, tolerance / 100);

      // neighbours share an end and nothing else, unless they fold back onto each other
      if (shared && crossings.length <= 1) {
        continue;
      }

      found.push(...crossings);
    }
  }

  return mergeNear(found, tolerance);
}
