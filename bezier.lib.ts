/**
 * Points of a path: anchors, handles and node types.
 *
 * Works on geometry from pathdata.lib.ts and gives it back, never writes "d" on its own, so commands of the path stay
 * as they were written. This file is the pure part (numbers in, numbers out), the part with the mouse is
 * bezier.controller.ts.
 *
 * Every function takes a path and returns a new one. A valid anchor has one of 7 states: symmetric, smooth or corner
 * with both handles, corner with one of them or without any. A rule linking two handles needs two handles,
 * so with less than two the type is always "corner".
 */
import {
  add,
  arcToEllipse,
  cubicAt,
  distance,
  ellipseAt,
  length,
  lerp,
  nearestOnCubic,
  scale,
  splitCubic,
  subtract,
  type Cubic,
  type Point,
} from "./geometry.lib.ts";
import { curvesOf, type Absolute, type Arc, type Segment } from "./pathdata.lib.ts";

export type NodeType = "symmetric" | "smooth" | "corner";

export type Side = "in" | "out";

type Origin = { source?: Segment; was?: Absolute["was"] };

export type Anchor = Point & {
  in: Point | null; // null: no handle, straight side
  out: Point | null;
  type: NodeType;
  arc: Arc | null; // the segment arriving here is an elliptical arc, it has no handles
  origin: Origin | null; // text of the segment arriving here
};

export type Subpath = { anchors: Anchor[]; closed: boolean; move: Origin; close: Origin };

export type BezierPath = Subpath[];

export type Ref = { sub: number; index: number };

export type Tolerance = { angleToleranceDeg: number; lengthTolerancePct: number };

/** Handle closer than this to its anchor doesn't exist */
const EPSILON = 1e-6;

const point = ({ x, y }: Point): Point => ({ x, y });

const orNull = (p: Point, anchor: Point): Point | null => (distance(p, anchor) <= EPSILON ? null : point(p));

export function inferNodeType(anchor: Omit<Anchor, "type">, tolerance: Tolerance): NodeType {
  if (anchor.in === null || anchor.out === null) {
    return "corner";
  }

  const a = subtract(anchor.in, anchor);

  const b = subtract(anchor.out, anchor);

  // angle between one handle and the extension of the other
  const angle = Math.abs((Math.atan2(a.x * b.y - a.y * b.x, -(a.x * b.x + a.y * b.y)) * 180) / Math.PI);

  if (angle > tolerance.angleToleranceDeg) {
    return "corner";
  }

  const longer = Math.max(length(a), length(b));

  return Math.abs(length(a) - length(b)) <= (longer * tolerance.lengthTolerancePct) / 100 ? "symmetric" : "smooth";
}

export function fromAbsolute(segments: Absolute[], tolerance: Tolerance): BezierPath {
  const path: BezierPath = [];

  let current: Subpath | null = null;

  const anchorAt = (p: Point, origin: Origin | null): Anchor => ({
    ...point(p),
    in: null,
    out: null,
    type: "corner",
    arc: null,
    origin,
  });

  let start: Point = { x: 0, y: 0 };

  const open = (at: Point, move: Origin): Subpath => {
    const subpath: Subpath = { anchors: [anchorAt(at, null)], closed: false, move, close: {} };

    path.push(subpath);

    start = at;

    return subpath;
  };

  for (const segment of segments) {
    const { source, was } = segment;

    if (segment.type === "M") {
      current = open(segment.to, { source, was });
    } else if (segment.type === "Z") {
      // z right after z: nothing to close
      if (current !== null) {
        const { anchors } = current;

        const last = anchors[anchors.length - 1];

        // the path returned to its beginning on its own: two anchors in one place are one anchor
        if (anchors.length > 2 && distance(last, anchors[0]) <= EPSILON) {
          anchors.pop();

          Object.assign(anchors[0], { in: last.in, arc: last.arc, origin: last.origin });
        }

        current.closed = true;

        current.close = { source, was };

        current = null;
      }
    } else {
      // drawing after z continues from the beginning of the closed subpath
      current ??= open(start, {});

      const { anchors } = current;

      const previous = anchors[anchors.length - 1];

      const anchor = anchorAt(segment.to, { source, was });

      if (segment.type === "C") {
        previous.out = orNull(segment.c1, previous);

        anchor.in = orNull(segment.c2, anchor);
      }

      if (segment.type === "A") {
        anchor.arc = segment.arc;
      }

      anchors.push(anchor);
    }
  }

  for (const { anchors } of path) {
    for (const anchor of anchors) {
      anchor.type = inferNodeType(anchor, tolerance);
    }
  }

  return path;
}

/** Segment arriving at "to" */
function segmentBetween(from: Anchor, to: Anchor): Absolute {
  const origin = to.origin || {};

  if (to.arc) {
    return { type: "A", arc: to.arc, to: point(to), ...origin };
  }

  const was = origin.was;

  // a curve which was straight from the beginning stays written as a curve
  const straightCurve = was?.type === "C" && distance(was.c2, was.to) <= EPSILON;

  if (from.out === null && to.in === null && !straightCurve) {
    return { type: "L", to: point(to), ...origin };
  }

  return { type: "C", c1: point(from.out || from), c2: point(to.in || to), to: point(to), ...origin };
}

export function toAbsoluteSegments(path: BezierPath): Absolute[] {
  const result: Absolute[] = [];

  let start: Point | null = null;

  for (const { anchors, closed, move, close } of path) {
    if (anchors.length === 0) {
      continue;
    }

    const first = anchors[0];

    // subpath which had no M because it started where the previous one was closed
    const needsMove = move.source !== undefined || start === null || distance(start, first) > EPSILON;

    if (needsMove) {
      result.push({ type: "M", to: point(first), ...move });
    }

    anchors.slice(1).forEach((anchor, i) => result.push(segmentBetween(anchors[i], anchor)));

    if (closed) {
      const last = anchors[anchors.length - 1];

      const closing = segmentBetween(last, first);

      // straight line back to the beginning is drawn by z itself, unless it was written
      if (first.origin !== null || closing.type !== "L") {
        result.push(closing);
      }

      result.push({ type: "Z", to: point(first), ...close });
    }

    start = closed ? point(first) : null;
  }

  return result;
}

const replace = (path: BezierPath, sub: number, change: Partial<Subpath>): BezierPath =>
  path.map((s, i) => (i === sub ? { ...s, ...change } : s));

function update(path: BezierPath, { sub, index }: Ref, change: (anchor: Anchor) => Anchor): BezierPath {
  return replace(path, sub, { anchors: path[sub].anchors.map((a, i) => (i === index ? change(a) : a)) });
}

export const anchorOf = (path: BezierPath, { sub, index }: Ref): Anchor => path[sub].anchors[index];

const otherSide = (side: Side): Side => (side === "in" ? "out" : "in");

/** Neighbours of an anchor, null at the ends of an open subpath */
export function neighbours(path: BezierPath, { sub, index }: Ref): Record<Side, number | null> {
  const { anchors, closed } = path[sub];

  const n = anchors.length;

  return {
    in: index > 0 ? index - 1 : closed && n > 1 ? n - 1 : null,
    out: index < n - 1 ? index + 1 : closed && n > 1 ? 0 : null,
  };
}

/** Is the segment on given side of the anchor an arc. Such side can't have a handle */
function arcOn(path: BezierPath, ref: Ref, side: Side): boolean {
  if (side === "in") {
    return anchorOf(path, ref).arc !== null;
  }

  const next = neighbours(path, ref).out;

  return next !== null && path[ref.sub].anchors[next].arc !== null;
}

/** A handle on this side changes something: there is a segment and it isn't an arc */
export const canHaveHandle = (path: BezierPath, ref: Ref, side: Side): boolean =>
  neighbours(path, ref)[side] !== null && !arcOn(path, ref, side);

export function moveAnchors(path: BezierPath, refs: Ref[], delta: Point): BezierPath {
  return refs.reduce(
    (all, ref) =>
      update(all, ref, (a) => ({
        ...a,
        ...add(a, delta),
        in: a.in && add(a.in, delta),
        out: a.out && add(a.out, delta),
      })),
    path,
  );
}

/** alone: the other handle stays, the anchor becomes a corner */
export function moveHandle(path: BezierPath, ref: Ref, side: Side, to: Point, alone = false): BezierPath {
  if (!canHaveHandle(path, ref, side)) {
    return path;
  }

  return update(path, ref, (a) => {
    const other = otherSide(side);

    const linked = a[other];

    if (distance(to, a) <= EPSILON) {
      return { ...a, [side]: null, type: "corner" };
    }

    if (alone || linked === null || a[side] === null || a.type === "corner") {
      return { ...a, [side]: point(to), type: "corner" };
    }

    const v = subtract(to, a);

    const size = a.type === "symmetric" ? length(v) : distance(linked, a);

    return { ...a, [side]: point(to), [other]: add(a, scale(v, -size / length(v))) };
  });
}

export function removeHandle(path: BezierPath, ref: Ref, side: Side): BezierPath {
  return update(path, ref, (a) => ({ ...a, [side]: null, type: "corner" }));
}

/** Direction of a curve going nicely through the anchor: parallel to the line between its neighbours */
function defaultHandles(path: BezierPath, ref: Ref): Record<Side, Point> {
  const a = anchorOf(path, ref);

  const { in: before, out: after } = neighbours(path, ref);

  const { anchors } = path[ref.sub];

  const previous = before === null ? null : anchors[before];

  const next = after === null ? null : anchors[after];

  const from = previous || a;

  const to = next || a;

  let v = subtract(to, from);

  if (length(v) <= EPSILON) {
    // neighbours in one place: perpendicular to the way there and back
    const w = previous ? subtract(a, previous) : { x: 1, y: 0 };

    v = { x: -w.y, y: w.x };
  }

  const reach = Math.min(...[previous, next].filter((p) => p !== null).map((p) => distance(p, a))) / 3;

  const size = Number.isFinite(reach) && reach > EPSILON ? reach : 1;

  const handle = scale(v, size / (length(v) || 1));

  return { in: subtract(a, handle), out: add(a, handle) };
}

/**
 * Switching the type is an operation on geometry: handles are placed so that inferNodeType() gives the chosen type.
 * keep: handle which stays, the other one is adjusted. Without it both meet in the middle.
 * Anchors which can't have two handles (end of an open path, next to an arc) stay corners.
 */
export function setNodeType(path: BezierPath, ref: Ref, type: NodeType, keep: Side | null = null): BezierPath {
  if (type === "corner") {
    return update(path, ref, (a) => ({ ...a, type }));
  }

  if (!canHaveHandle(path, ref, "in") || !canHaveHandle(path, ref, "out")) {
    return path;
  }

  return update(path, ref, (a) => {
    if (a.in === null && a.out === null) {
      return { ...a, ...defaultHandles(path, ref), type };
    }

    if (a.in === null || a.out === null) {
      const side = a.in === null ? "out" : "in";

      const mirrored = subtract(scale(a, 2), a[side] as Point);

      return { ...a, [otherSide(side)]: mirrored, type };
    }

    const v = { in: subtract(a.in, a), out: subtract(a.out, a) };

    const size = { in: length(v.in), out: length(v.out) };

    let direction: Point; // of "out", length 1

    if (keep) {
      direction = scale(v[keep], (keep === "out" ? 1 : -1) / size[keep]);
    } else {
      const sum = subtract(scale(v.out, 1 / size.out), scale(v.in, 1 / size.in));

      // both handles lie on each other: no middle direction, any of them is good
      direction = length(sum) <= EPSILON ? scale(v.out, 1 / size.out) : scale(sum, 1 / length(sum));
    }

    if (type === "symmetric") {
      size.in = size.out = keep ? size[keep] : (size.in + size.out) / 2;
    }

    return { ...a, in: subtract(a, scale(direction, size.in)), out: add(a, scale(direction, size.out)), type };
  });
}

/** Double click: without handles -> symmetric, with any handle -> both removed */
export function toggleSharp(path: BezierPath, ref: Ref): BezierPath {
  const a = anchorOf(path, ref);

  if (a.in === null && a.out === null) {
    return setNodeType(path, ref, "symmetric");
  }

  return update(path, ref, (b) => ({ ...b, in: null, out: null, type: "corner" }));
}

/** Curves of the segment arriving at the anchor, empty for the beginning of an open subpath */
export function curvesTo(path: BezierPath, ref: Ref): Cubic[] {
  const before = neighbours(path, ref).in;

  if (before === null) {
    return [];
  }

  const from = path[ref.sub].anchors[before];

  return curvesOf(segmentBetween(from, anchorOf(path, ref)), from);
}

export type Hit = { ref: Ref; t: number; point: Point; distance: number };

/** The place on the path closest to p. ref: end of the segment, t: 0 - 1 along of it */
export function nearestSegment(path: BezierPath, p: Point): Hit | null {
  let best: Hit | null = null;

  path.forEach(({ anchors }, sub) =>
    anchors.forEach((_, index) => {
      const curves = curvesTo(path, { sub, index });

      curves.forEach((curve, i) => {
        const found = nearestOnCubic(curve, p);

        if (best === null || found.distance < best.distance) {
          best = {
            ref: { sub, index },
            t: (i + found.t) / curves.length,
            point: found.point,
            distance: found.distance,
          };
        }
      });
    }),
  );

  return best;
}

/** New anchor on the segment arriving at ref. The shape doesn't change. Returned ref: the new anchor */
export function insertAnchor(path: BezierPath, ref: Ref, t: number): { path: BezierPath; ref: Ref } {
  const { sub, index } = ref;

  const { anchors } = path[sub];

  const before = neighbours(path, ref).in as number;

  const from = anchors[before];

  const to = anchors[index];

  let created: Anchor;

  let previous = from;

  let next = to;

  if (to.arc) {
    const { rx, ry, rotation, large, sweep } = to.arc;

    const ellipse = arcToEllipse(from, { x: rx, y: ry }, rotation, large, sweep, to);

    const angle = ellipse ? ellipse.start + ellipse.sweep * t : 0;

    const half = (part: number): Arc => ({
      ...(to.arc as Arc),
      rx: ellipse?.radius.x ?? rx,
      ry: ellipse?.radius.y ?? ry,
      large: Math.abs((ellipse?.sweep || 0) * part) > Math.PI,
    });

    created = {
      ...(ellipse ? ellipseAt(ellipse, rotation, angle) : lerp(from, to, t)),
      in: null,
      out: null,
      type: "corner",
      arc: half(t),
      origin: null,
    };

    next = { ...to, arc: half(1 - t) };
  } else {
    const straight = from.out === null && to.in === null;

    const curve: Cubic = [from, from.out || from, to.in || to, to];

    const [left, right] = splitCubic(curve, t);

    created = {
      ...(straight ? lerp(from, to, t) : cubicAt(curve, t)),
      in: straight ? null : left[2],
      out: straight ? null : right[1],
      // it lies on a smooth curve
      type: straight ? "corner" : "smooth",
      arc: null,
      origin: null,
    };

    if (!straight) {
      const link = (a: Anchor, side: Side, handle: Point): Anchor => {
        const changed = { ...a, [side]: orNull(handle, a) };

        // splitting shortens the handle, equal lengths are gone but the direction stays
        return { ...changed, type: changed[side] === null ? "corner" : a.type === "symmetric" ? "smooth" : a.type };
      };

      previous = link(from, "out", left[1]);

      next = link(to, "in", right[2]);
    }
  }

  const list = anchors.map((a, i) => (i === before ? previous : a));

  // one anchor closed with itself: it is both ends of the segment
  list[index] = before === index ? { ...previous, in: next.in, arc: next.arc } : next;

  // closing segment arrives at the first anchor, the new one goes to the end
  const place = index === 0 ? anchors.length : index;

  list.splice(place, 0, created);

  return { path: replace(path, sub, { anchors: list }), ref: { sub, index: place } };
}

/** Neighbours get connected with handles they already have. Subpath with less than two anchors disappears */
export function removeAnchors(path: BezierPath, refs: Ref[]): BezierPath {
  return path
    .map((subpath, sub) => {
      const removed = new Set(refs.filter((r) => r.sub === sub).map((r) => r.index));

      if (removed.size === 0) {
        return subpath;
      }

      const anchors = subpath.anchors.filter((_, i) => !removed.has(i));

      if (removed.has(0) && anchors.length > 0) {
        const first = anchors[0];

        anchors[0] = subpath.closed
          ? { ...first, origin: subpath.anchors[0].origin }
          : { ...first, in: null, arc: null, origin: null, type: "corner" };
      }

      const last = anchors.length - 1;

      if (!subpath.closed && last >= 0 && anchors[last].out !== null) {
        anchors[last] = { ...anchors[last], out: null, type: "corner" };
      }

      return { ...subpath, anchors };
    })
    .filter(({ anchors }, sub) => anchors.length > 1 || path[sub].anchors.length === anchors.length)
    .map((subpath) => dropHandlesAtArcs(subpath));
}

/** After joining neighbours a handle can end up on the side of an arc, where it means nothing */
function dropHandlesAtArcs(subpath: Subpath): Subpath {
  const path = [subpath];

  const anchors = subpath.anchors.map((a, index): Anchor => {
    const ref = { sub: 0, index };

    const result = {
      ...a,
      in: canHaveHandle(path, ref, "in") ? a.in : null,
      out: canHaveHandle(path, ref, "out") ? a.out : null,
    };

    return { ...result, type: result.in && result.out ? a.type : "corner" };
  });

  return { ...subpath, anchors };
}

export const closeSubpath = (path: BezierPath, sub: number): BezierPath => replace(path, sub, { closed: true });

/** Removes the segment arriving at the first anchor */
export function openSubpath(path: BezierPath, sub: number): BezierPath {
  const { anchors, move } = path[sub];

  const opened = dropHandlesAtArcs({
    anchors: anchors.map((a, i) => (i === 0 ? { ...a, arc: null, origin: null } : a)),
    closed: false,
    move,
    close: {},
  });

  return replace(path, sub, opened);
}

/** Explicit, one-way: arc arriving at the anchor -> curves with handles */
export function arcToCurves(path: BezierPath, ref: Ref): BezierPath {
  const { anchors } = path[ref.sub];

  const curves = curvesTo(path, ref);

  const before = neighbours(path, ref).in;

  if (anchorOf(path, ref).arc === null || before === null || curves.length === 0) {
    return path;
  }

  const list = anchors.map((a) => ({ ...a }));

  list[before].out = curves[0][1];

  Object.assign(list[ref.index], { in: curves[curves.length - 1][2], arc: null, origin: null });

  const created = curves.slice(0, -1).map((curve, i): Anchor => ({
    ...curve[3],
    in: curve[2],
    out: curves[i + 1][1],
    type: "symmetric",
    arc: null,
    origin: null,
  }));

  list.splice(ref.index === 0 ? list.length : ref.index, 0, ...created);

  return replace(path, ref.sub, { anchors: list });
}

export function reverse(path: BezierPath, sub: number): BezierPath {
  const { anchors, closed, move } = path[sub];

  // the first anchor of a closed subpath stays the first one
  const order = closed ? [anchors[0], ...anchors.slice(1).reverse()] : [...anchors].reverse();

  const reversed = order.map((a, i): Anchor => {
    // segment which was leaving the anchor now arrives there
    const previous = closed || i > 0 ? order[(i - 1 + order.length) % order.length] : null;

    const arc = previous?.arc ?? null;

    return { ...a, in: a.out, out: a.in, arc: arc && { ...arc, sweep: !arc.sweep }, origin: null };
  });

  return replace(path, sub, { anchors: reversed, move, close: {} });
}
