/**
 * Bezier editing: anchors, handles and node types of a path (PLAN.md section 5).
 *
 * Vocabulary (used in code and UI):
 *   anchor point    - a point the curve passes through
 *   handle          - control point attached to an anchor: "in" controls the curve arriving at the anchor,
 *                     "out" the curve leaving it. null = no handle, that side is straight
 *   handle line     - the visual line from an anchor to its handle
 *   node type       - the RULE linking the two handles of one anchor (editor only knowledge, svg cannot store it):
 *                       symmetric - opposite directions, equal lengths: moving one mirrors the other
 *                       smooth    - opposite directions, each keeps its own length
 *                       corner    - no link at all; the only type possible when a handle is missing
 *
 * Two questions, each answered in one place: how many handles an anchor has is a FACT (in / out being null),
 * how they are linked is a RULE (type). A rule needs two handles, so with fewer the type is always "corner".
 * 7 valid states exist; every function here takes a valid model and returns a valid model.
 *
 * Node type is estimated from the positions of the handles (inferNodeType) whenever a model is built from
 * path data, and switched explicitly with setNodeType. Switching is a geometry operation: handles are placed
 * so that estimation returns exactly the chosen type - type and picture never disagree.
 *
 * This lib never writes "d" itself. The model is built from the absolute view of pathdata.lib.ts and every
 * edit goes back through pathdata encode(), so original commands of the path are kept and only touched
 * segments are rewritten:
 *
 *   const model = fromPath(parsePath(d), tolerance);                    // anchors with estimated types
 *   const moved = moveHandle(model, { subpath: 0, anchor: 1 }, "out", { x: 30, y: 12 }, { decimals: 2 });
 *   const result = commit(moved, { decimals: 2, tolerance });
 *   serializePath(result.path);   // new d
 *   result.model;                 // model linked to the new path, node types carried over
 *
 * Limits of this version, stated openly:
 *   - arcs stay arcs: an anchor has no handle on the side of an arc, and a point cannot be inserted on an arc
 *   - a quadratic curve is shown with the two handles of the equal cubic; it is written back as Q while
 *     the handles still describe a quadratic, otherwise as C
 *
 * Pure lib, no DOM: tested in node (bezier.lib.test.ts).
 */
import { localToScreen, precisionOf, screenMatrix, screenToLocal } from "./coords.lib.ts";
import { distance, lerp, nearestOnCubic, nearestOnSegment, roundTo, snapAngle, splitCubic } from "./geometry.lib.ts";
import type { Point } from "./geometry.lib.ts";
import { capturePointer, drawAnchor, drawLine } from "./overlay.lib.ts";
import type { AnchorShape, Overlay } from "./overlay.lib.ts";
import { encode, parsePath, quadraticToCubic, serializePath, toAbsolute } from "./pathdata.lib.ts";
import type { Change, Desired, PathData } from "./pathdata.lib.ts";

export type NodeType = "symmetric" | "smooth" | "corner";

export type Tolerance = { angleToleranceDeg: number; lengthTolerancePct: number };

// how the segment arriving at an anchor is written in the path
export type Via = {
  // index of the source segment in model.path, null for a segment which does not exist in the path yet
  source: number | null;
  // "move" for the first anchor of a subpath
  kind: "move" | "line" | "curve" | "quad" | "arc";
  // for a new segment: write it with a relative command
  relative: boolean;
  arc?: { rx: number; ry: number; rotation: number; large: boolean; sweep: boolean };
};

export type Anchor = {
  x: number;
  y: number;
  // incoming handle: absolute position of its end, null = no handle
  in: Point | null;
  // outgoing handle
  out: Point | null;
  type: NodeType;
  via: Via;
};

export type Subpath = {
  anchors: Anchor[];
  closed: boolean;
  // the segment going from the last anchor back to the first one, when the path spells it out before Z
  // (or when the closing side is curved). null = Z alone closes with a straight line
  closing: Via | null;
  // index of the Z segment in model.path, null when not closed or not written yet
  z: number | null;
  // the path continues after a Z without its own M: this subpath starts at the start of the previous one
  // and has no M to write
  continuation?: boolean;
};

export type Model = { path: PathData; subpaths: Subpath[] };

export type Ref = { subpath: number; anchor: number };

export type Side = "in" | "out";

export type EditOptions = { decimals?: number };

const EPSILON = 1e-7;

function same(a: Point, b: Point): boolean {
  return Math.abs(a.x - b.x) <= EPSILON && Math.abs(a.y - b.y) <= EPSILON;
}

function round(point: Point, options: EditOptions | undefined): Point {
  if (options === undefined || options.decimals === undefined) {
    return { x: point.x, y: point.y };
  }

  return { x: roundTo(point.x, options.decimals), y: roundTo(point.y, options.decimals) };
}

function clone(model: Model): Model {
  return { path: model.path, subpaths: structuredClone(model.subpaths) };
}

function get(model: Model, ref: Ref): Anchor {
  const subpath = model.subpaths[ref.subpath];

  const anchor = subpath === undefined ? undefined : subpath.anchors[ref.anchor];

  if (anchor === undefined) {
    throw new Error(`bezier: no anchor >${ref.subpath}:${ref.anchor}<`);
  }

  return anchor;
}

/**
 * Estimates the node type from the positions of the handles. Strictest match wins.
 */
export function inferNodeType(anchor: { x: number; y: number; in: Point | null; out: Point | null }, tolerance: Tolerance): NodeType {
  if (anchor.in === null || anchor.out === null) {
    return "corner";
  }

  const lengthIn = distance(anchor, anchor.in);

  const lengthOut = distance(anchor, anchor.out);

  if (lengthIn <= EPSILON || lengthOut <= EPSILON) {
    return "corner";
  }

  // angle between the "in" direction and the direction opposite to "out": 0 = perfectly in one line
  const dot = ((anchor.in.x - anchor.x) * (anchor.x - anchor.out.x) + (anchor.in.y - anchor.y) * (anchor.y - anchor.out.y)) / (lengthIn * lengthOut);

  const angle = (Math.acos(Math.min(1, Math.max(-1, dot))) * 180) / Math.PI;

  if (angle > tolerance.angleToleranceDeg) {
    return "corner";
  }

  const difference = (Math.abs(lengthIn - lengthOut) / Math.max(lengthIn, lengthOut)) * 100;

  return difference <= tolerance.lengthTolerancePct ? "symmetric" : "smooth";
}

/**
 * Is the model in one of the 7 valid states everywhere? (a rule needs two handles)
 */
export function isValid(model: Model): boolean {
  return model.subpaths.every(
    (subpath) => subpath.anchors.length > 0 && subpath.anchors.every((anchor) => anchor.type === "corner" || (anchor.in !== null && anchor.out !== null)),
  );
}

/**
 * Builds the model from path data: anchors, handles, estimated node types, links to source segments.
 */
export function fromPath(path: PathData, tolerance: Tolerance): Model {
  const absolute = toAbsolute(path);

  const subpaths: Subpath[] = [];

  let current: Subpath | null = null as Subpath | null;

  for (const [index, abs] of absolute.entries()) {
    const relative = path.segments[index].command === path.segments[index].command.toLowerCase();

    if (abs.type === "M") {
      current = { anchors: [{ x: abs.to.x, y: abs.to.y, in: null, out: null, type: "corner", via: { source: index, kind: "move", relative } }], closed: false, closing: null, z: null };

      subpaths.push(current);

      continue;
    }

    if (current === null) {
      throw new Error("bezier: path data has to start with M");
    }

    if (current.closed) {
      // a command right after Z continues from the start of the closed subpath: a new subpath without its own M
      // is not supported by the model, the path is taken as it is but such a segment gets its own subpath
      const start: Anchor = current.anchors[0];

      current = {
        anchors: [{ x: start.x, y: start.y, in: null, out: null, type: "corner", via: { source: null, kind: "move", relative: false } }],
        closed: false,
        closing: null,
        z: null,
        continuation: true,
      };

      subpaths.push(current);
    }

    if (abs.type === "Z") {
      current.closed = true;

      current.z = index;

      const first = current.anchors[0];

      const last = current.anchors[current.anchors.length - 1];

      // the path spells the closing segment out: its last anchor sits on the first one
      if (current.anchors.length > 1 && same(first, last)) {
        current.anchors.pop();

        first.in = last.in;

        current.closing = last.via;
      }

      continue;
    }

    const previous = current.anchors[current.anchors.length - 1];

    const anchor: Anchor = { x: abs.to.x, y: abs.to.y, in: null, out: null, type: "corner", via: { source: index, kind: "line", relative } };

    if (abs.type === "C" || abs.type === "Q") {
      const [c1, c2] = abs.type === "C" ? [abs.c1, abs.c2] : quadraticToCubic(abs.from, abs.c, abs.to);

      anchor.via.kind = abs.type === "C" ? "curve" : "quad";

      // a handle lying on its anchor is no handle
      previous.out = same(c1, abs.from) ? null : { x: c1.x, y: c1.y };

      anchor.in = same(c2, abs.to) ? null : { x: c2.x, y: c2.y };
    } else if (abs.type === "A") {
      anchor.via.kind = "arc";

      anchor.via.arc = { rx: abs.rx, ry: abs.ry, rotation: abs.rotation, large: abs.large, sweep: abs.sweep };
    }

    current.anchors.push(anchor);
  }

  for (const subpath of subpaths) {
    for (const anchor of subpath.anchors) {
      anchor.type = inferNodeType(anchor, tolerance);
    }
  }

  return { path, subpaths };
}

/**
 * Desired geometry of one segment going from "from" to "to" (see pathdata encode).
 */
function segmentDesired(from: Anchor, to: Anchor, via: Via): Desired {
  const target = { x: to.x, y: to.y };

  const base = { source: via.source, relative: via.relative };

  if (via.kind === "arc" && via.arc !== undefined && from.out === null && to.in === null) {
    return { type: "A", ...via.arc, to: target, ...base };
  }

  if (from.out === null && to.in === null && via.kind !== "curve" && via.kind !== "quad") {
    return { type: "L", to: target, ...base };
  }

  const c1 = from.out === null ? { x: from.x, y: from.y } : from.out;

  const c2 = to.in === null ? { x: to.x, y: to.y } : to.in;

  if (via.kind === "quad") {
    // still a quadratic? both handles have to point at the same control point
    const fromSide = { x: from.x + 1.5 * (c1.x - from.x), y: from.y + 1.5 * (c1.y - from.y) };

    const toSide = { x: to.x + 1.5 * (c2.x - to.x), y: to.y + 1.5 * (c2.y - to.y) };

    if (Math.abs(fromSide.x - toSide.x) <= 1e-6 && Math.abs(fromSide.y - toSide.y) <= 1e-6) {
      return { type: "Q", c: fromSide, to: target, ...base };
    }
  }

  return { type: "C", c1: { ...c1 }, c2: { ...c2 }, to: target, ...base };
}

/**
 * Describes the model as desired geometry of segments, for pathdata encode().
 */
export function toDesired(model: Model): Desired[] {
  const desired: Desired[] = [];

  for (const [index, subpath] of model.subpaths.entries()) {
    const first = subpath.anchors[0];

    const before = index === 0 ? undefined : model.subpaths[index - 1];

    // a subpath which continues after Z without its own M has no M to write - as long as it still starts
    // where that Z ends: the previous subpath is still closed and its start is still this start
    const continues = subpath.continuation === true && before !== undefined && before.closed && same(before.anchors[0], first);

    if (!continues) {
      desired.push({ type: "M", to: { x: first.x, y: first.y }, source: first.via.source, relative: first.via.relative });
    }

    for (let index = 1; index < subpath.anchors.length; index += 1) {
      desired.push(segmentDesired(subpath.anchors[index - 1], subpath.anchors[index], subpath.anchors[index].via));
    }

    if (subpath.closed) {
      const last = subpath.anchors[subpath.anchors.length - 1];

      const curved = last.out !== null || first.in !== null;

      if (subpath.closing !== null || curved) {
        const via: Via = subpath.closing === null ? { source: null, kind: "curve", relative: false } : subpath.closing;

        desired.push(segmentDesired(last, first, via));
      }

      desired.push({ type: "Z", to: { x: first.x, y: first.y }, source: subpath.z });
    }
  }

  return desired;
}

/**
 * Writes the model back through pathdata: only touched segments are rewritten.
 * Returns the new path, what was rewritten, and a model linked to the new path with node types carried over.
 */
export function commit(model: Model, options: { decimals: number; tolerance: Tolerance }): { path: PathData; changes: Change[]; model: Model } {
  const result = encode(model.path, toDesired(model), { decimals: options.decimals });

  const rebuilt = fromPath(result.path, options.tolerance);

  // same structure by construction: the path was generated from this model
  for (const [s, subpath] of rebuilt.subpaths.entries()) {
    const before = model.subpaths[s];

    if (before !== undefined && before.anchors.length === subpath.anchors.length) {
      for (const [a, anchor] of subpath.anchors.entries()) {
        const type = before.anchors[a].type;

        // a type is carried over only while it is a valid state for the handles which were written
        if (type === "corner" || (anchor.in !== null && anchor.out !== null)) {
          anchor.type = type;
        }
      }
    }
  }

  return { path: result.path, changes: result.changes, model: rebuilt };
}

// ---------------------------------------------------------------------------------------------------------
// edits: every function returns a new model, the given one is not modified
// ---------------------------------------------------------------------------------------------------------

/**
 * Moves an anchor together with its handles.
 */
export function moveAnchor(model: Model, ref: Ref, to: Point, options?: EditOptions): Model {
  const next = clone(model);

  const anchor = get(next, ref);

  const target = round(to, options);

  const dx = target.x - anchor.x;

  const dy = target.y - anchor.y;

  anchor.x = target.x;

  anchor.y = target.y;

  if (anchor.in !== null) {
    anchor.in = round({ x: anchor.in.x + dx, y: anchor.in.y + dy }, options);
  }

  if (anchor.out !== null) {
    anchor.out = round({ x: anchor.out.x + dx, y: anchor.out.y + dy }, options);
  }

  return next;
}

/**
 * Moves one handle; the other one follows the rule of the node type.
 * alone: move this handle only and turn the anchor into a corner (alt + drag).
 */
export function moveHandle(model: Model, ref: Ref, side: Side, to: Point, options?: EditOptions & { alone?: boolean }): Model {
  const next = clone(model);

  const anchor = get(next, ref);

  if (anchor[side] === null) {
    return next;
  }

  const target = round(to, options);

  anchor[side] = target;

  const other: Side = side === "in" ? "out" : "in";

  const opposite = anchor[other];

  if (options !== undefined && options.alone === true) {
    anchor.type = "corner";

    return next;
  }

  if (anchor.type === "corner" || opposite === null) {
    return next;
  }

  const length = distance(anchor, target);

  if (length <= EPSILON) {
    return next;
  }

  const keep = anchor.type === "symmetric" ? length : distance(anchor, opposite);

  anchor[other] = round({ x: anchor.x - ((target.x - anchor.x) / length) * keep, y: anchor.y - ((target.y - anchor.y) / length) * keep }, options);

  return next;
}

function neighbour(subpath: Subpath, index: number, step: number): Anchor | null {
  const count = subpath.anchors.length;

  const position = index + step;

  if (position >= 0 && position < count) {
    return subpath.anchors[position];
  }

  if (subpath.closed && count > 1) {
    return subpath.anchors[(position + count) % count];
  }

  return null;
}

/**
 * May this side of the anchor have a handle? Not when the segment on that side is an arc.
 */
function sideIsArc(subpath: Subpath, index: number, side: Side): boolean {
  if (side === "in") {
    if (index === 0) {
      return subpath.closed && subpath.closing !== null && subpath.closing.kind === "arc";
    }

    return subpath.anchors[index].via.kind === "arc";
  }

  const next = subpath.anchors[index + 1];

  if (next !== undefined) {
    return next.via.kind === "arc";
  }

  return subpath.closed && subpath.closing !== null && subpath.closing.kind === "arc";
}

/**
 * After handles changed: the kind of a segment follows what it has to express now.
 */
function refreshKinds(subpath: Subpath): void {
  const count = subpath.anchors.length;

  for (let index = 1; index < count; index += 1) {
    const from = subpath.anchors[index - 1];

    const to = subpath.anchors[index];

    const curved = from.out !== null || to.in !== null;

    if (to.via.kind === "arc") {
      if (curved) {
        to.via = { source: to.via.source, kind: "curve", relative: to.via.relative };
      }
    } else if (curved && to.via.kind === "line") {
      to.via.kind = "curve";
    } else if (!curved && (to.via.kind === "curve" || to.via.kind === "quad")) {
      to.via.kind = "line";
    }
  }

  if (subpath.closed && subpath.closing !== null) {
    const curved = subpath.anchors[count - 1].out !== null || subpath.anchors[0].in !== null;

    if (curved && subpath.closing.kind === "line") {
      subpath.closing.kind = "curve";
    } else if (!curved && (subpath.closing.kind === "curve" || subpath.closing.kind === "quad")) {
      subpath.closing.kind = "line";
    }
  }
}

/**
 * Switches the node type and places the handles so that estimation returns exactly that type.
 *   symmetric : both on one line, equal lengths. A missing handle is created.
 *   smooth    : both on one line, each keeps its length. A missing handle is created.
 *   corner    : nothing moves, the link is removed.
 * reference: the handle which stays where it is ("in" / "out"); without it the line is the average direction.
 * An anchor next to an arc cannot get a handle on that side: it stays a corner.
 */
export function setNodeType(model: Model, ref: Ref, type: NodeType, options?: EditOptions & { reference?: Side }): Model {
  const next = clone(model);

  const subpath = next.subpaths[ref.subpath];

  const anchor = get(next, ref);

  if (type === "corner") {
    anchor.type = "corner";

    return next;
  }

  if (sideIsArc(subpath, ref.anchor, "in") || sideIsArc(subpath, ref.anchor, "out")) {
    return next;
  }

  const before = neighbour(subpath, ref.anchor, -1);

  const after = neighbour(subpath, ref.anchor, 1);

  // direction of the outgoing handle, as a unit vector
  let direction: Point | null = null;

  const reference = options === undefined ? undefined : options.reference;

  const vectorOut = anchor.out === null ? null : { x: anchor.out.x - anchor.x, y: anchor.out.y - anchor.y };

  const vectorIn = anchor.in === null ? null : { x: anchor.x - anchor.in.x, y: anchor.y - anchor.in.y };

  if (reference === "out" && vectorOut !== null) {
    direction = vectorOut;
  } else if (reference === "in" && vectorIn !== null) {
    direction = vectorIn;
  } else if (vectorOut !== null && vectorIn !== null) {
    const lo = Math.hypot(vectorOut.x, vectorOut.y);

    const li = Math.hypot(vectorIn.x, vectorIn.y);

    direction = { x: vectorOut.x / lo + vectorIn.x / li, y: vectorOut.y / lo + vectorIn.y / li };

    if (Math.hypot(direction.x, direction.y) <= EPSILON) {
      // handles pointing the same way: there is no average, keep the outgoing one
      direction = vectorOut;
    }
  } else if (vectorOut !== null) {
    direction = vectorOut;
  } else if (vectorIn !== null) {
    direction = vectorIn;
  } else if (before !== null && after !== null) {
    direction = { x: after.x - before.x, y: after.y - before.y };
  } else if (after !== null) {
    direction = { x: after.x - anchor.x, y: after.y - anchor.y };
  } else if (before !== null) {
    direction = { x: anchor.x - before.x, y: anchor.y - before.y };
  }

  const size = direction === null ? 0 : Math.hypot(direction.x, direction.y);

  if (direction === null || size <= EPSILON) {
    // a lone point: nothing to align handles with
    return next;
  }

  const unit = { x: direction.x / size, y: direction.y / size };

  const fallbackOut = after === null ? (before === null ? 1 : distance(anchor, before) / 3) : distance(anchor, after) / 3;

  const fallbackIn = before === null ? fallbackOut : distance(anchor, before) / 3;

  let lengthOut = anchor.out === null ? (anchor.in === null ? fallbackOut : distance(anchor, anchor.in)) : distance(anchor, anchor.out);

  let lengthIn = anchor.in === null ? (anchor.out === null ? fallbackIn : distance(anchor, anchor.out)) : distance(anchor, anchor.in);

  if (type === "symmetric") {
    let common = (lengthOut + lengthIn) / 2;

    if (reference === "out" && anchor.out !== null) {
      common = lengthOut;
    } else if (reference === "in" && anchor.in !== null) {
      common = lengthIn;
    } else if (anchor.out === null && anchor.in === null) {
      common = Math.min(fallbackOut, fallbackIn);
    }

    lengthOut = common;

    lengthIn = common;
  }

  anchor.out = round({ x: anchor.x + unit.x * lengthOut, y: anchor.y + unit.y * lengthOut }, options);

  anchor.in = round({ x: anchor.x - unit.x * lengthIn, y: anchor.y - unit.y * lengthIn }, options);

  anchor.type = type;

  refreshKinds(subpath);

  return next;
}

/**
 * Removes a handle: that side becomes straight and the anchor a corner.
 */
export function removeHandle(model: Model, ref: Ref, side: Side): Model {
  const next = clone(model);

  const anchor = get(next, ref);

  anchor[side] = null;

  anchor.type = "corner";

  refreshKinds(next.subpaths[ref.subpath]);

  return next;
}

/**
 * Pulls a missing handle out of an anchor (alt + drag from the anchor). The type stays corner.
 */
export function addHandle(model: Model, ref: Ref, side: Side, to: Point, options?: EditOptions): Model {
  const next = clone(model);

  const subpath = next.subpaths[ref.subpath];

  const anchor = get(next, ref);

  if (sideIsArc(subpath, ref.anchor, side)) {
    return next;
  }

  // an end of an open path has nothing on its outer side to bend
  if (!subpath.closed && ((side === "in" && ref.anchor === 0) || (side === "out" && ref.anchor === subpath.anchors.length - 1))) {
    return next;
  }

  anchor[side] = round(to, options);

  anchor.type = "corner";

  refreshKinds(subpath);

  return next;
}

/**
 * Double click on an anchor: curved becomes sharp (handles removed), sharp becomes curved (symmetric).
 */
export function toggleSharp(model: Model, ref: Ref, options?: EditOptions): Model {
  const anchor = get(model, ref);

  if (anchor.in !== null || anchor.out !== null) {
    return removeHandle(removeHandle(model, ref, "in"), ref, "out");
  }

  return setNodeType(model, ref, "symmetric", options);
}

/**
 * Removes an anchor; its neighbours get connected. The last anchor of a subpath takes the subpath with it.
 */
export function removeAnchor(model: Model, ref: Ref): Model {
  const next = clone(model);

  const subpath = next.subpaths[ref.subpath];

  get(next, ref);

  if (subpath.anchors.length === 1) {
    next.subpaths.splice(ref.subpath, 1);

    return next;
  }

  const [removed] = subpath.anchors.splice(ref.anchor, 1);

  if (ref.anchor === 0) {
    // the next anchor becomes the start: it takes over the M
    const first = subpath.anchors[0];

    first.via = removed.via;

    first.in = subpath.closed ? first.in : null;
  } else if (ref.anchor === subpath.anchors.length && !subpath.closed) {
    subpath.anchors[subpath.anchors.length - 1].out = null;
  }

  if (subpath.anchors.length < 3 && subpath.closed) {
    // two points cannot enclose anything
    subpath.closed = false;

    subpath.closing = null;

    subpath.z = null;

    subpath.anchors[0].in = null;

    subpath.anchors[subpath.anchors.length - 1].out = null;
  }

  for (const anchor of subpath.anchors) {
    if (anchor.in === null || anchor.out === null) {
      anchor.type = "corner";
    }
  }

  // an arc cannot survive the loss of one of its ends as an arc with the same meaning: the joined side is a line
  const joined = subpath.anchors[ref.anchor];

  if (joined !== undefined && ref.anchor > 0 && joined.via.kind === "arc") {
    joined.via = { source: joined.via.source, kind: "line", relative: joined.via.relative };
  }

  refreshKinds(subpath);

  return next;
}

export type SegmentRef = { subpath: number; segment: number };

/**
 * The two anchors of a segment. segment = index of the anchor it starts from;
 * the closing segment of a closed subpath starts from the last anchor.
 */
function ends(subpath: Subpath, segment: number): { from: Anchor; to: Anchor; via: Via | null; closing: boolean } | null {
  const count = subpath.anchors.length;

  if (segment >= 0 && segment < count - 1) {
    return { from: subpath.anchors[segment], to: subpath.anchors[segment + 1], via: subpath.anchors[segment + 1].via, closing: false };
  }

  if (segment === count - 1 && subpath.closed && count > 1) {
    return { from: subpath.anchors[count - 1], to: subpath.anchors[0], via: subpath.closing, closing: true };
  }

  return null;
}

/**
 * Adds an anchor on a segment at parameter t (0..1) without changing the shape.
 * A straight segment is split in two straight ones, a curve by de Casteljau. Arcs are left alone.
 */
export function insertAnchorAt(model: Model, ref: SegmentRef, t: number, tolerance: Tolerance, options?: EditOptions): Model {
  const next = clone(model);

  const subpath = next.subpaths[ref.subpath];

  const pair = subpath === undefined ? null : ends(subpath, ref.segment);

  if (pair === null || t <= 0 || t >= 1 || (pair.via !== null && pair.via.kind === "arc")) {
    return next;
  }

  const { from, to } = pair;

  const relative = pair.via === null ? false : pair.via.relative;

  let anchor: Anchor;

  if (from.out === null && to.in === null) {
    const point = round(lerp(from, to, t), options);

    anchor = { x: point.x, y: point.y, in: null, out: null, type: "corner", via: { source: null, kind: "line", relative } };
  } else {
    const [left, right] = splitCubic([from, from.out === null ? from : from.out, to.in === null ? to : to.in, to], t);

    const point = round(left[3], options);

    anchor = { x: point.x, y: point.y, in: round(left[2], options), out: round(right[1], options), type: "corner", via: { source: null, kind: "curve", relative } };

    from.out = from.out === null ? null : round(left[1], options);

    to.in = to.in === null ? null : round(right[2], options);

    if (same(anchor, anchor.in as Point)) {
      anchor.in = null;
    }

    if (same(anchor, anchor.out as Point)) {
      anchor.out = null;
    }

    anchor.type = inferNodeType(anchor, tolerance);
  }

  // the first half keeps the source segment, the second half is new
  if (pair.closing) {
    anchor.via.source = subpath.closing === null ? null : subpath.closing.source;

    // Z alone closed the path with a straight line and the new last side is straight too: Z still does it
    const straight = subpath.closing === null && anchor.out === null && to.in === null;

    subpath.closing = straight ? null : { source: null, kind: anchor.via.kind, relative };

    subpath.anchors.push(anchor);
  } else {
    anchor.via.source = to.via.source;

    to.via = { source: null, kind: to.via.kind === "quad" ? "curve" : to.via.kind, relative };

    subpath.anchors.splice(ref.segment + 1, 0, anchor);
  }

  if (anchor.via.kind === "curve" && pair.via !== null && pair.via.kind === "quad") {
    anchor.via.kind = "curve";
  }

  // shortened handles of the neighbours: a symmetric one is not symmetric any more
  for (const neighbourAnchor of [from, to]) {
    if (neighbourAnchor.type !== "corner") {
      neighbourAnchor.type = inferNodeType(neighbourAnchor, tolerance);
    }
  }

  refreshKinds(subpath);

  return next;
}

/**
 * Connects the last anchor to the first one.
 */
export function closeSubpath(model: Model, index: number): Model {
  const next = clone(model);

  const subpath = next.subpaths[index];

  if (subpath !== undefined && !subpath.closed && subpath.anchors.length > 2) {
    subpath.closed = true;
  }

  return next;
}

/**
 * Breaks the closing segment: the path keeps its anchors and ends at the last one.
 */
export function openSubpath(model: Model, index: number): Model {
  const next = clone(model);

  const subpath = next.subpaths[index];

  if (subpath !== undefined && subpath.closed) {
    subpath.closed = false;

    subpath.closing = null;

    subpath.z = null;

    const first = subpath.anchors[0];

    const last = subpath.anchors[subpath.anchors.length - 1];

    first.in = null;

    first.type = "corner";

    last.out = null;

    last.type = "corner";
  }

  return next;
}

export type Hit =
  | { kind: "anchor"; subpath: number; anchor: number }
  | { kind: "handle"; subpath: number; anchor: number; side: Side }
  | { kind: "segment"; subpath: number; segment: number; t: number }
  | null;

/**
 * What lies under a point: handle first, then anchor, then segment.
 * point and tolerance are in SCREEN pixels; toScreen converts a local point (coords.lib.ts localToScreen).
 * Arcs are not hit as segments in this version.
 */
export function hitTest(model: Model, point: Point, toScreen: (local: Point) => Point | null, tolerance: number): Hit {
  let best: Hit = null;

  let bestDistance = Infinity;

  function consider(candidate: Hit, local: Point): void {
    const screen = toScreen(local);

    if (screen !== null) {
      const d = distance(screen, point);

      if (d <= tolerance && d < bestDistance) {
        best = candidate;

        bestDistance = d;
      }
    }
  }

  for (const [s, subpath] of model.subpaths.entries()) {
    for (const [a, anchor] of subpath.anchors.entries()) {
      if (anchor.in !== null) {
        consider({ kind: "handle", subpath: s, anchor: a, side: "in" }, anchor.in);
      }

      if (anchor.out !== null) {
        consider({ kind: "handle", subpath: s, anchor: a, side: "out" }, anchor.out);
      }
    }
  }

  if (best !== null) {
    return best;
  }

  for (const [s, subpath] of model.subpaths.entries()) {
    for (const [a, anchor] of subpath.anchors.entries()) {
      consider({ kind: "anchor", subpath: s, anchor: a }, anchor);
    }
  }

  if (best !== null) {
    return best;
  }

  for (const [s, subpath] of model.subpaths.entries()) {
    const count = subpath.closed ? subpath.anchors.length : subpath.anchors.length - 1;

    for (let segment = 0; segment < count; segment += 1) {
      const pair = ends(subpath, segment);

      if (pair === null || (pair.via !== null && pair.via.kind === "arc")) {
        continue;
      }

      const points = [pair.from, pair.from.out === null ? pair.from : pair.from.out, pair.to.in === null ? pair.to : pair.to.in, pair.to].map(toScreen);

      if (points.some((item) => item === null)) {
        continue;
      }

      const [p0, p1, p2, p3] = points as Point[];

      const straight = pair.from.out === null && pair.to.in === null;

      const nearest = straight ? nearestOnSegment(p0, p3, point) : nearestOnCubic([p0, p1, p2, p3], point);

      if (nearest.distance <= tolerance && nearest.distance < bestDistance && nearest.t > 0 && nearest.t < 1) {
        best = { kind: "segment", subpath: s, segment, t: nearest.t };

        bestDistance = nearest.distance;
      }
    }
  }

  return best;
}

// ---------------------------------------------------------------------------------------------------------
// controller (browser): editing of one <path> on the canvas
// ---------------------------------------------------------------------------------------------------------

export type BezierOptions = {
  tolerance: Tolerance;
  precision: { stepsPerPx: number; max: number };
  hitTolerancePx: number;
  clickTolerancePx: number;
  doubleClickMs: number;
  snapAngleDeg: number;
  nudge: { small: number; big: number };
  // prefix of data-testid of the marks, e.g. "bz" gives bz-anchor-0-1, bz-in-0-1, bz-out-0-1
  testId: string;
  // called after the "d" attribute was written. phase "drag" = during a gesture, "end" = gesture finished
  onChange?: (d: string, changes: Change[], phase: "drag" | "end") => void;
  // called when selection or node types changed
  onSelect?: () => void;
};

export type BezierController = {
  // rebuilds the model from the "d" attribute (after it was changed from outside), node types are estimated again
  refresh: () => void;
  model: () => Model;
  selected: () => Ref[];
  selectedHandle: () => { ref: Ref; side: Side } | null;
  // type shared by all selected anchors, "mixed" when they differ, null when nothing is selected
  selectedType: () => NodeType | "mixed" | null;
  select: (refs: Ref[]) => void;
  setType: (type: NodeType) => void;
  // removes selected handle, or selected anchors
  deleteSelected: () => void;
  // moves selected anchors by a number of local units
  nudge: (dx: number, dy: number) => void;
  // would a press at that point of the window grab an anchor, a handle or a segment of this path
  hits: (client: Point) => boolean;
  destroy: () => void;
};

const shapes: Record<NodeType, AnchorShape> = { symmetric: "diamond", smooth: "circle", corner: "square" };

/**
 * Makes one <path> editable on the canvas: draws its anchors and handles in the "bezier" layer of the overlay
 * and handles the mouse. All rules live in the pure functions above; this part only wires them to the browser.
 *
 * Gestures (PLAN.md section 5):
 *   drag anchor / handle           move it (handle: the other one follows the node type)
 *   shift + drag                   constrain to steps of 45 degrees, measured on screen
 *   alt + drag handle              move it alone, the anchor becomes a corner
 *   alt + drag from an anchor      pull a missing handle out
 *   alt + click anchor             delete it (ctrl + click too, except on mac where it is the right click)
 *   drag or double click a segment add an anchor there, shape unchanged
 *   double click anchor            sharp <-> curved
 *   click / shift + click anchor   select / add to selection
 *
 * canvas: the positioned box shared by artwork and overlay; pointer events are listened on it.
 */
export function mountBezier(canvas: HTMLElement, path: SVGPathElement, overlay: Overlay, options: BezierOptions): BezierController {
  let model = fromPath(parsePath(path.getAttribute("d") || ""), options.tolerance);

  let selection: Ref[] = [];

  let handle: { ref: Ref; side: Side } | null = null;

  const isMac = /Mac|iPhone|iPad/.test(navigator.platform);

  function decimals(): number {
    const matrix = screenMatrix(path);

    return matrix === null ? options.precision.max : precisionOf(matrix, options.precision);
  }

  function toScreen(local: Point): Point | null {
    return localToScreen(path, local);
  }

  function isSelected(ref: Ref): boolean {
    return selection.some((item) => item.subpath === ref.subpath && item.anchor === ref.anchor);
  }

  /**
   * Writes an edited model to the path and takes over the model linked to the new text.
   */
  function apply(edited: Model, phase: "drag" | "end"): void {
    const result = commit(edited, { decimals: decimals(), tolerance: options.tolerance });

    const d = serializePath(result.path);

    path.setAttribute("d", d);

    model = result.model;

    selection = selection.filter((ref) => model.subpaths[ref.subpath] !== undefined && model.subpaths[ref.subpath].anchors[ref.anchor] !== undefined);

    if (handle !== null) {
      const subpath = model.subpaths[handle.ref.subpath];

      const anchor = subpath === undefined ? undefined : subpath.anchors[handle.ref.anchor];

      if (anchor === undefined || anchor[handle.side] === null) {
        handle = null;
      }
    }

    overlay.redrawNow();

    if (options.onChange !== undefined) {
      options.onChange(d, result.changes, phase);
    }

    if (options.onSelect !== undefined) {
      options.onSelect();
    }
  }

  overlay.layer("bezier", (group, context) => {
    for (const [s, subpath] of model.subpaths.entries()) {
      for (const [a, anchor] of subpath.anchors.entries()) {
        const center = toScreen(anchor);

        if (center === null) {
          continue;
        }

        for (const side of ["in", "out"] as Side[]) {
          const end = anchor[side];

          const position = end === null ? null : toScreen(end);

          if (position !== null) {
            drawLine(group, context, center, position, { testId: `${options.testId}-line-${side}-${s}-${a}` });

            drawAnchor(group, context, position, {
              kind: "handle",
              selected: handle !== null && handle.side === side && handle.ref.subpath === s && handle.ref.anchor === a,
              testId: `${options.testId}-${side}-${s}-${a}`,
            });
          }
        }
      }
    }

    // anchors are drawn after all handles: they stay on top
    for (const [s, subpath] of model.subpaths.entries()) {
      for (const [a, anchor] of subpath.anchors.entries()) {
        const center = toScreen(anchor);

        if (center !== null) {
          drawAnchor(group, context, center, { shape: shapes[anchor.type], selected: isSelected({ subpath: s, anchor: a }), testId: `${options.testId}-anchor-${s}-${a}` });
        }
      }
    }
  });

  type Gesture = {
    hit: Exclude<Hit, null>;
    base: Model;
    start: Point;
    // pointer minus the grabbed point, in screen pixels
    offset: Point;
    moved: boolean;
    pull: Side | null;
  };

  let gesture: Gesture | null = null;

  // double click is recognised here, not by the dblclick event of the browser: marks are redrawn
  // (replaced) between the two clicks and the pointer is captured, so the browser sees no click at all
  let lastClick: { time: number; point: Point } | null = null;

  function doubleClick(hit: Exclude<Hit, null>): void {
    if (hit.kind === "anchor") {
      const ref = { subpath: hit.subpath, anchor: hit.anchor };

      selection = [ref];

      apply(toggleSharp(model, ref, { decimals: decimals() }), "end");
    } else if (hit.kind === "segment") {
      // an anchor is added there, shape unchanged
      selection = [{ subpath: hit.subpath, anchor: hit.segment + 1 }];

      handle = null;

      apply(insertAnchorAt(model, { subpath: hit.subpath, segment: hit.segment }, hit.t, options.tolerance, { decimals: decimals() }), "end");
    }
  }

  function hitAt(event: PointerEvent | MouseEvent): Hit {
    return hitTest(model, { x: event.clientX, y: event.clientY }, toScreen, options.hitTolerancePx);
  }

  function grabbedPoint(base: Model, hit: Exclude<Hit, null>): Point | null {
    if (hit.kind === "segment") {
      return null;
    }

    const anchor = base.subpaths[hit.subpath].anchors[hit.anchor];

    if (hit.kind === "handle") {
      return anchor[hit.side];
    }

    return anchor;
  }

  const releaseCapture = capturePointer(canvas, (event) => hitAt(event) !== null, {
    start: (event) => {
      const hit = hitAt(event);

      if (hit === null) {
        return false;
      }

      const base = model;

      const pointer = { x: event.clientX, y: event.clientY };

      if (hit.kind === "segment") {
        // nothing yet: an anchor is added only when the segment is really dragged (see move)
      } else if (hit.kind === "anchor") {
        const ref = { subpath: hit.subpath, anchor: hit.anchor };

        if (event.shiftKey) {
          selection = isSelected(ref) ? selection.filter((item) => !(item.subpath === ref.subpath && item.anchor === ref.anchor)) : [...selection, ref];
        } else if (!isSelected(ref)) {
          selection = [ref];
        }

        handle = null;
      } else {
        handle = { ref: { subpath: hit.subpath, anchor: hit.anchor }, side: hit.side };

        selection = [handle.ref];
      }

      const grabbed = grabbedPoint(base, hit);

      const screen = grabbed === null ? null : toScreen(grabbed);

      gesture = {
        hit,
        base,
        start: pointer,
        offset: screen === null ? { x: 0, y: 0 } : { x: pointer.x - screen.x, y: pointer.y - screen.y },
        moved: false,
        pull: null,
      };

      overlay.redrawNow();

      if (options.onSelect !== undefined) {
        options.onSelect();
      }

      return true;
    },
    move: (event) => {
      if (gesture === null) {
        return;
      }

      const pointer = { x: event.clientX, y: event.clientY };

      if (!gesture.moved && distance(pointer, gesture.start) <= options.clickTolerancePx) {
        // still a click, not a drag
        return;
      }

      if (gesture.hit.kind === "segment") {
        // the segment is dragged: an anchor is added where it was grabbed, and that anchor follows the mouse
        const grabbed = gesture.hit;

        const inserted = insertAnchorAt(model, { subpath: grabbed.subpath, segment: grabbed.segment }, grabbed.t, options.tolerance, { decimals: decimals() });

        if (inserted.subpaths[grabbed.subpath].anchors.length === model.subpaths[grabbed.subpath].anchors.length) {
          gesture = null;

          return;
        }

        const added = { subpath: grabbed.subpath, anchor: grabbed.segment + 1 };

        selection = [added];

        handle = null;

        apply(inserted, "drag");

        const screen = toScreen(model.subpaths[added.subpath].anchors[added.anchor]);

        gesture = {
          hit: { kind: "anchor", ...added },
          base: model,
          start: gesture.start,
          offset: screen === null ? { x: 0, y: 0 } : { x: gesture.start.x - screen.x, y: gesture.start.y - screen.y },
          moved: true,
          pull: null,
        };
      }

      const { hit, base } = gesture;

      if (hit.kind === "segment") {
        return;
      }

      const ref = { subpath: hit.subpath, anchor: hit.anchor };

      const anchor = base.subpaths[hit.subpath].anchors[hit.anchor];

      if (!gesture.moved && hit.kind === "anchor" && event.altKey) {
        // alt + drag from an anchor pulls a missing handle out
        gesture.pull = anchor.out === null ? "out" : anchor.in === null ? "in" : null;
      }

      gesture.moved = true;

      let target = { x: pointer.x - gesture.offset.x, y: pointer.y - gesture.offset.y };

      const round = { decimals: decimals() };

      if (hit.kind === "handle" || gesture.pull !== null) {
        if (gesture.pull !== null) {
          target = pointer;
        }

        if (event.shiftKey) {
          const origin = toScreen(anchor);

          if (origin !== null) {
            target = snapAngle(origin, target, options.snapAngleDeg);
          }
        }

        const local = screenToLocal(path, target);

        if (local === null) {
          return;
        }

        if (gesture.pull !== null) {
          const pulled = addHandle(base, ref, gesture.pull, local, round);

          handle = pulled.subpaths[ref.subpath].anchors[ref.anchor][gesture.pull] === null ? null : { ref, side: gesture.pull };

          apply(pulled, "drag");
        } else if (hit.kind === "handle") {
          apply(moveHandle(base, ref, hit.side, local, { ...round, alone: event.altKey }), "drag");
        }

        return;
      }

      if (event.shiftKey) {
        const origin = toScreen(anchor);

        if (origin !== null) {
          target = snapAngle(origin, target, options.snapAngleDeg);
        }
      }

      const local = screenToLocal(path, target);

      if (local === null) {
        return;
      }

      // every selected anchor moves by the same amount as the grabbed one
      let edited = base;

      for (const item of selection.length === 0 ? [ref] : selection) {
        const other = base.subpaths[item.subpath].anchors[item.anchor];

        edited = moveAnchor(edited, item, { x: other.x + (local.x - anchor.x), y: other.y + (local.y - anchor.y) }, round);
      }

      apply(edited, "drag");
    },
    end: (event) => {
      const finished = gesture;

      gesture = null;

      if (finished === null) {
        return;
      }

      if (finished.moved) {
        lastClick = null;

        if (options.onChange !== undefined) {
          options.onChange(path.getAttribute("d") || "", [], "end");
        }

        return;
      }

      // a click without movement
      const { hit } = finished;

      const point = { x: event.clientX, y: event.clientY };

      const second = lastClick !== null && event.timeStamp - lastClick.time <= options.doubleClickMs && distance(lastClick.point, point) <= options.clickTolerancePx * 2;

      lastClick = second ? null : { time: event.timeStamp, point };

      if (second && !event.altKey && !event.ctrlKey && !event.shiftKey) {
        doubleClick(hit);

        return;
      }

      const deleting = event.altKey || (event.ctrlKey && !isMac);

      if (hit.kind === "anchor" && deleting) {
        selection = [];

        apply(removeAnchor(model, { subpath: hit.subpath, anchor: hit.anchor }), "end");
      } else if (hit.kind === "anchor" && !event.shiftKey) {
        selection = [{ subpath: hit.subpath, anchor: hit.anchor }];

        overlay.redrawNow();

        if (options.onSelect !== undefined) {
          options.onSelect();
        }
      }
    },
  });

  function onBackground(event: PointerEvent): void {
    if (hitAt(event) === null && (selection.length > 0 || handle !== null)) {
      selection = [];

      handle = null;

      overlay.redrawNow();

      if (options.onSelect !== undefined) {
        options.onSelect();
      }
    }
  }

  canvas.addEventListener("pointerdown", onBackground);

  overlay.redrawNow();

  return {
    refresh: () => {
      model = fromPath(parsePath(path.getAttribute("d") || ""), options.tolerance);

      selection = [];

      handle = null;

      overlay.redrawNow();

      if (options.onSelect !== undefined) {
        options.onSelect();
      }
    },
    model: () => model,
    selected: () => selection.map((ref) => ({ ...ref })),
    selectedHandle: () => (handle === null ? null : { ref: { ...handle.ref }, side: handle.side }),
    selectedType: () => {
      if (selection.length === 0) {
        return null;
      }

      const types = new Set(selection.map((ref) => model.subpaths[ref.subpath].anchors[ref.anchor].type));

      return types.size === 1 ? [...types][0] : "mixed";
    },
    select: (refs) => {
      selection = refs.map((ref) => ({ ...ref }));

      handle = null;

      overlay.redrawNow();

      if (options.onSelect !== undefined) {
        options.onSelect();
      }
    },
    setType: (type) => {
      if (selection.length === 0) {
        return;
      }

      let edited = model;

      for (const ref of selection) {
        const reference = handle !== null && handle.ref.subpath === ref.subpath && handle.ref.anchor === ref.anchor ? handle.side : undefined;

        edited = setNodeType(edited, ref, type, { decimals: decimals(), reference });
      }

      apply(edited, "end");
    },
    deleteSelected: () => {
      if (handle !== null) {
        const target = handle;

        handle = null;

        apply(removeHandle(model, target.ref, target.side), "end");

        return;
      }

      if (selection.length === 0) {
        return;
      }

      // from the end, so that the indexes of the ones still to remove stay valid
      const ordered = [...selection].sort((a, b) => b.subpath - a.subpath || b.anchor - a.anchor);

      let edited = model;

      for (const ref of ordered) {
        edited = removeAnchor(edited, ref);
      }

      selection = [];

      apply(edited, "end");
    },
    nudge: (dx, dy) => {
      if (selection.length === 0) {
        return;
      }

      let edited = model;

      for (const ref of selection) {
        const anchor = model.subpaths[ref.subpath].anchors[ref.anchor];

        edited = moveAnchor(edited, ref, { x: anchor.x + dx, y: anchor.y + dy }, { decimals: Math.max(decimals(), 0) });
      }

      apply(edited, "end");
    },
    hits: (client) => hitTest(model, client, toScreen, options.hitTolerancePx) !== null,
    destroy: () => {
      releaseCapture();

      canvas.removeEventListener("pointerdown", onBackground);

      overlay.layer("bezier", null);
    },
  };
}
