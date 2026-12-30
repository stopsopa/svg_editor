/**
 * Operations on whole paths: split, join, flatten, simplify, trim, extend. Pure, on paths of bezier.lib.ts.
 * Closing, opening and reversing are in bezier.lib.ts, they are needed for editing points too.
 */
import {
  curvesTo,
  insertAnchor,
  openSubpath,
  reverse,
  type Anchor,
  type BezierPath,
  type Ref,
  type Subpath,
} from "./bezier.lib.ts";
import {
  add,
  cubicAt,
  distance,
  flattenCubic,
  length,
  lerp,
  nearestOnCubic,
  scale,
  subtract,
  type Cubic,
  type Point,
} from "./geometry.lib.ts";

const corner = (p: Point): Anchor => ({ x: p.x, y: p.y, in: null, out: null, type: "corner", arc: null, origin: null });

const plain = (a: Anchor, change: Partial<Anchor> = {}): Anchor => ({ ...a, origin: null, ...change });

const subpathOf = (anchors: Anchor[], closed = false): Subpath => ({ anchors, closed, move: {}, close: {} });

const cutHandle = (a: Anchor, side: "in" | "out"): Anchor =>
  plain(a, { [side]: null, type: "corner", ...(side === "in" ? { arc: null } : {}) });

/** Closed subpath gets open in this point, open one becomes two */
export function splitAt(path: BezierPath, { sub, index }: Ref): BezierPath {
  const { anchors, closed } = path[sub];

  if (closed) {
    // the point is the beginning and the end of the opened line
    const turned = [...anchors.slice(index), ...anchors.slice(0, index)].map((a) => plain(a));

    const first = turned[0];

    const opened = subpathOf([cutHandle(first, "in"), ...turned.slice(1), cutHandle(first, "out")]);

    opened.anchors[opened.anchors.length - 1].arc = first.arc;

    return path.map((s, i) => (i === sub ? opened : s));
  }

  if (index === 0 || index === anchors.length - 1) {
    return path;
  }

  const left = subpathOf([...anchors.slice(0, index).map((a) => plain(a)), cutHandle(anchors[index], "out")]);

  left.anchors[index].arc = anchors[index].arc;

  const right = subpathOf([cutHandle(anchors[index], "in"), ...anchors.slice(index + 1).map((a) => plain(a))]);

  return [...path.slice(0, sub), left, right, ...path.slice(sub + 1)];
}

/** Connects the two nearest ends of two open subpaths. Ends lying in one place become one point */
export function joinSubpaths(path: BezierPath, one: number, two: number): BezierPath {
  if (one === two || path[one].closed || path[two].closed) {
    return path;
  }

  const ends = (s: Subpath): [Anchor, Anchor] => [s.anchors[0], s.anchors[s.anchors.length - 1]];

  const [a, b] = [ends(path[one]), ends(path[two])];

  // [end of the first one, end of the second one]: 0 beginning, 1 end
  const pairs = ([[1, 0], [1, 1], [0, 0], [0, 1]] as const).map(([i, k]) => ({ i, k, d: distance(a[i], b[k]) })); // prettier-ignore

  const best = pairs.reduce((x, y) => (y.d < x.d ? y : x));

  // after turning: the end of the first one meets the beginning of the second one
  const first = (best.i === 1 ? path : reverse(path, one))[one].anchors.map((x) => plain(x));

  const second = (best.k === 0 ? path : reverse(path, two))[two].anchors.map((x) => plain(x));

  let anchors: Anchor[];

  if (best.d < 1e-6) {
    const meeting = first[first.length - 1];

    const joined = plain(meeting, { out: second[0].out, type: "corner" });

    anchors = [...first.slice(0, -1), joined, ...second.slice(1)];
  } else {
    anchors = [...first, ...second];
  }

  return path.map((s, i) => (i === one ? subpathOf(anchors) : s)).filter((_, i) => i !== two);
}

/** Curves replaced by straight lines, not further from them than tolerance */
export function flattenPath(path: BezierPath, tolerance: number): BezierPath {
  return path.map((subpath, sub) => {
    const anchors: Anchor[] = [];

    subpath.anchors.forEach((anchor, index) => {
      const curves = index === 0 ? [] : curvesTo(path, { sub, index });

      const straight = curves.length === 0 || isStraight(curves);

      if (straight) {
        anchors.push(plain(anchor, { in: null, out: null, arc: null, type: "corner" }));
      } else {
        curves.forEach((c) => anchors.push(...flattenCubic(c, tolerance).map(corner)));
      }
    });

    if (subpath.closed) {
      const closing = curvesTo(path, { sub, index: 0 });

      if (!isStraight(closing)) {
        const points = closing.flatMap((c) => flattenCubic(c, tolerance));

        // the last one is the first point of the path
        anchors.push(...points.slice(0, -1).map(corner));
      }
    }

    return subpathOf(anchors, subpath.closed);
  });
}

function isStraight(curves: Cubic[]): boolean {
  return curves.every(([a, b, c, d]) => {
    const size = distance(a, d) || 1;

    const off = (p: Point): number => Math.abs((d.x - a.x) * (p.y - a.y) - (d.y - a.y) * (p.x - a.x)) / size;

    return off(b) < 1e-6 && off(c) < 1e-6;
  });
}

/** One curve instead of two, null when it would lie further than tolerance from them */
function merge(left: Cubic, right: Cubic, tolerance: number): Cubic | null {
  const straight = isStraight([left]) && isStraight([right]);

  const candidate = (): Cubic => {
    if (straight) {
      const [a, d] = [left[0], right[3]];

      return [a, lerp(a, d, 1 / 3), lerp(a, d, 2 / 3), d];
    }

    // as if both were made by splitting one curve: the ratio of handles at the point tells where it was split
    const l = distance(left[2], left[3]);

    const r = distance(right[0], right[1]);

    const t = l + r < 1e-9 ? 0.5 : Math.min(0.99, Math.max(0.01, l / (l + r)));

    return [
      left[0],
      add(left[0], scale(subtract(left[1], left[0]), 1 / t)),
      add(right[3], scale(subtract(right[2], right[3]), 1 / (1 - t))),
      right[3],
    ];
  };

  const result = candidate();

  const samples = [0.15, 0.3, 0.5, 0.7, 0.85, 1];

  const far = [left, right].some((curve) =>
    samples.some((u) => nearestOnCubic(result, cubicAt(curve, u)).distance > tolerance),
  );

  // and the other way round: the new curve must not make a loop nobody asked for
  const wild =
    !far &&
    [0.1, 0.25, 0.4, 0.6, 0.75, 0.9].some((u) => {
      const p = cubicAt(result, u);

      return Math.min(nearestOnCubic(left, p).distance, nearestOnCubic(right, p).distance) > tolerance;
    });

  return far || wild ? null : result;
}

/** Removes points without which the shape stays the same with given tolerance. Arcs are left as they are */
export function simplifyPath(path: BezierPath, tolerance: number): BezierPath {
  return path.map((subpath, sub) => {
    const { closed } = subpath;

    let anchors = subpath.anchors.map((a) => plain(a));

    // original curves hidden behind each new one: error is always measured from the original, so it can't add up
    let hidden: Cubic[][] = subpath.anchors.map((_, index) => curvesTo(path, { sub, index }));

    // a line gets handles in 1/3 and 2/3, so it can be a piece of a longer curve
    const curve = (from: Anchor, to: Anchor): Cubic =>
      from.out === null && to.in === null
        ? [from, lerp(from, to, 1 / 3), lerp(from, to, 2 / 3), to]
        : [from, from.out || from, to.in || to, to];

    const fits = (candidate: Cubic, originals: Cubic[]): boolean =>
      originals.every((c) =>
        [0.25, 0.5, 0.75, 1].every((u) => nearestOnCubic(candidate, cubicAt(c, u)).distance <= tolerance),
      );

    let changed = true;

    while (changed) {
      changed = false;

      for (let i = closed ? 0 : 1; i < anchors.length - (closed ? 0 : 1) && anchors.length > (closed ? 3 : 2); i += 1) {
        const n = anchors.length;

        const [p, k] = [(i - 1 + n) % n, (i + 1) % n];

        const [previous, current, next] = [anchors[p], anchors[i], anchors[k]];

        if (current.arc || next.arc) {
          continue;
        }

        const merged = merge(curve(previous, current), curve(current, next), tolerance);

        const originals = [...hidden[i], ...hidden[k]];

        if (merged && fits(merged, originals)) {
          const line = isStraight([merged]);

          anchors[p] = {
            ...previous,
            out: line ? null : merged[1],
            type: previous.in && !line ? previous.type : "corner",
          };

          anchors[k] = {
            ...anchors[k],
            in: line ? null : merged[2],
            type: anchors[k].out && !line ? anchors[k].type : "corner",
          };

          hidden[k] = originals;

          anchors = anchors.filter((_, j) => j !== i);

          hidden = hidden.filter((_, j) => j !== i);

          changed = true;

          i -= 1;
        }
      }
    }

    return subpathOf(anchors, closed);
  });
}

/** Lengths of segments of an open subpath, measured on short lines */
function lengths(path: BezierPath, sub: number): number[] {
  return path[sub].anchors.slice(1).map((_, i) => {
    let from = path[sub].anchors[i] as Point;

    return curvesTo(path, { sub, index: i + 1 }).reduce((sum, c) => {
      const points = Array.from({ length: 32 }, (__, k) => cubicAt(c, (k + 1) / 32));

      return (
        sum +
        points.reduce((s, p) => {
          const step = distance(from, p);

          from = p;

          return s + step;
        }, 0)
      );
    }, 0);
  });
}

/** Leaves the part of an open subpath between two places, 0 - 1 of its length */
export function trimSubpath(path: BezierPath, sub: number, from: number, to: number): BezierPath {
  const open = path[sub].closed ? openSubpath(splitAt(path, { sub, index: 0 }), sub) : path;

  let result = open;

  const cut = (part: number): number => {
    const list = lengths(result, sub);

    let rest = part * list.reduce((a, b) => a + b, 0);

    let index = 0;

    while (index < list.length - 1 && rest > list[index]) {
      rest -= list[index];

      index += 1;
    }

    // parameter of the curve for a length: found by halving
    const curves = curvesTo(result, { sub, index: index + 1 });

    const at = (t: number): number => {
      const position = Math.min(curves.length - 1e-9, t * curves.length);

      const whole = Math.floor(position);

      const measure = (c: Cubic, until: number): number => {
        let sum = 0;

        for (let k = 0; k < 32; k += 1) {
          sum += distance(cubicAt(c, (until * k) / 32), cubicAt(c, (until * (k + 1)) / 32));
        }

        return sum;
      };

      return curves.slice(0, whole).reduce((s, c) => s + measure(c, 1), 0) + measure(curves[whole], position - whole);
    };

    let [low, high] = [0, 1];

    for (let k = 0; k < 40; k += 1) {
      const middle = (low + high) / 2;

      if (at(middle) < rest) {
        low = middle;
      } else {
        high = middle;
      }
    }

    const inserted = insertAnchor(result, { sub, index: index + 1 }, (low + high) / 2);

    result = inserted.path;

    return inserted.ref.index;
  };

  const [a, b] = [Math.min(from, to), Math.max(from, to)];

  // from the end, so the beginning stays where it was
  const last = b < 1 ? cut(b) : result[sub].anchors.length - 1;

  const first = a > 0 ? cut(a) : 0;

  const end = a > 0 && b < 1 ? last + 1 : b < 1 ? last : result[sub].anchors.length - 1;

  const anchors = result[sub].anchors.slice(first, end + 1).map((x) => plain(x));

  anchors[0] = cutHandle(anchors[0], "in");

  const tail = anchors[anchors.length - 1];

  anchors[anchors.length - 1] = plain(tail, { out: null, type: "corner" });

  return result.map((s, i) => (i === sub ? subpathOf(anchors) : s));
}

/** Both ends of an open subpath go further by a straight line in the direction they had */
export function extendSubpath(path: BezierPath, sub: number, by: number): BezierPath {
  const { anchors, closed } = path[sub];

  if (closed || anchors.length < 2) {
    return path;
  }

  const beyond = (curve: Cubic, end: 0 | 3): Point => {
    const points = end === 3 ? curve : ([...curve].reverse() as Cubic);

    const last = points[3];

    // handles can lie on the point, then the direction is given by the previous one
    const before = [points[2], points[1], points[0]].find((p) => distance(p, last) > 1e-6) || points[0];

    const v = subtract(last, before);

    return add(last, scale(v, by / (length(v) || 1)));
  };

  const start = curvesTo(path, { sub, index: 1 })[0];

  const finish = curvesTo(path, { sub, index: anchors.length - 1 }).at(-1) as Cubic;

  const list = [corner(beyond(start, 0)), ...anchors.map((a) => plain(a)), corner(beyond(finish, 3))];

  return path.map((s, i) => (i === sub ? subpathOf(list) : s));
}
