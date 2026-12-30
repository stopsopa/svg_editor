/**
 * Path operations: changes of a whole path which are more than moving its points
 * (PLAN.md section 4, "Path operations").
 *
 *   reverse        the same line, drawn from its other end (direction matters for markers, dashes, fill rule)
 *   break apart    every subpath becomes a path of its own
 *   combine        several paths become one, each a subpath
 *   open / close   a closed subpath loses its closing, an open one gets it
 *   join           two open ends lying on each other become one anchor, or get a line between them
 *   flatten        curves become straight pieces, no further from the curve than a tolerance (one-way)
 *   simplify       points which are not needed within a tolerance are removed (one-way)
 *
 * All of them rewrite the whole path as absolute commands: they are explicit operations on the path as
 * a whole, unlike moving an anchor, which rewrites only what it touched (pathdata.lib.ts).
 *
 * What goes wrong (gallery of pathops.html):
 *   P1  a reversed curve is another curve: the two handles of a segment have to change places
 *   P2  a reversed arc bends to the other side: its sweep has to be flipped
 *   P3  flattened curves leave the curve by more than was asked, or become thousands of points
 *   P4  simplifying rounds off corners which matter, or opens a closed shape
 *   P5  breaking apart loses the hole of a shape: a subpath inside of another is what cuts the hole
 *   P6  joining ends which are far apart silently draws a long line
 *
 * Trim and extend are not built.
 *
 * Pure: every function takes path data as text and returns text. Tested in node (pathops.lib.test.ts)
 * and, measured on what the browser draws, by pathops.e2e.ts.
 *
 * Usage:
 *
 *   reversePath("M0 0 C1 2 3 4 5 6", 2)        // "M5 6 C3 4 1 2 0 0"
 *   flattenPath(d, 0.25, 2)                    // only M, L and Z
 *   simplifyPath(d, 0.5, 2)
 *   breakApart(d, 2)                           // ["M...", "M..."]
 *   combinePaths([d1, d2])
 */
import { formatNumber } from "./geometry.lib.ts";
import type { Point } from "./geometry.lib.ts";
import { parsePath, toAbsolute } from "./pathdata.lib.ts";
import type { Abs } from "./pathdata.lib.ts";

// one segment of a subpath, without the move which starts it and the Z which ends it
type Piece =
  | { type: "L"; to: Point }
  | { type: "C"; c1: Point; c2: Point; to: Point }
  | { type: "Q"; c: Point; to: Point }
  | { type: "A"; rx: number; ry: number; rotation: number; large: boolean; sweep: boolean; to: Point };

export type Subpath = { start: Point; pieces: Piece[]; closed: boolean };

const same = (a: Point, b: Point, tolerance = 1e-9): boolean => Math.hypot(a.x - b.x, a.y - b.y) <= tolerance;

/**
 * The subpaths of path data. Throws for data which cannot be read.
 */
export function subpathsOf(d: string): Subpath[] {
  const result: Subpath[] = [];

  let current: Subpath | null = null;

  for (const segment of toAbsolute(parsePath(d)) as Abs[]) {
    if (segment.type === "M") {
      current = { start: segment.to, pieces: [], closed: false };

      result.push(current);
    } else if (segment.type === "Z") {
      if (current !== null) {
        current.closed = true;
      }

      // what follows a Z without a move starts at the same point
      current = current === null ? null : { start: current.start, pieces: [], closed: false };

      if (current !== null) {
        result.push(current);
      }
    } else if (current !== null) {
      const { from: _from, ...piece } = segment;

      current.pieces.push(piece as Piece);
    }
  }

  // a subpath started after a Z and never drawn is not one
  return result.filter((subpath) => subpath.pieces.length > 0 || subpath.closed || result.length === 1);
}

/**
 * Subpaths as path data: absolute M L C Q A Z.
 */
export function writeSubpaths(subpaths: Subpath[], decimals: number): string {
  const p = (point: Point): string => `${formatNumber(point.x, decimals)} ${formatNumber(point.y, decimals)}`;

  const parts: string[] = [];

  for (const subpath of subpaths) {
    parts.push(`M${p(subpath.start)}`);

    for (const piece of subpath.pieces) {
      if (piece.type === "L") {
        parts.push(`L${p(piece.to)}`);
      } else if (piece.type === "C") {
        parts.push(`C${p(piece.c1)} ${p(piece.c2)} ${p(piece.to)}`);
      } else if (piece.type === "Q") {
        parts.push(`Q${p(piece.c)} ${p(piece.to)}`);
      } else {
        parts.push(`A${formatNumber(piece.rx, decimals)} ${formatNumber(piece.ry, decimals)} ${formatNumber(piece.rotation, decimals)} ${piece.large ? 1 : 0} ${piece.sweep ? 1 : 0} ${p(piece.to)}`);
      }
    }

    if (subpath.closed) {
      parts.push("Z");
    }
  }

  return parts.join(" ");
}

function reverseSubpath(subpath: Subpath): Subpath {
  // the points the pieces start at
  const starts = [subpath.start, ...subpath.pieces.slice(0, -1).map((piece) => piece.to)];

  const end = subpath.pieces.length === 0 ? subpath.start : subpath.pieces[subpath.pieces.length - 1].to;

  const pieces: Piece[] = [];

  for (let index = subpath.pieces.length - 1; index >= 0; index -= 1) {
    const piece = subpath.pieces[index];

    const to = starts[index];

    if (piece.type === "L") {
      pieces.push({ type: "L", to });
    } else if (piece.type === "C") {
      // the handles change places (P1)
      pieces.push({ type: "C", c1: piece.c2, c2: piece.c1, to });
    } else if (piece.type === "Q") {
      pieces.push({ type: "Q", c: piece.c, to });
    } else {
      // walked the other way, the arc turns the other way (P2)
      pieces.push({ ...piece, sweep: !piece.sweep, to });
    }
  }

  return { start: end, pieces, closed: subpath.closed };
}

/**
 * The same path drawn from its other end: every subpath reversed, in the same order.
 */
export function reversePath(d: string, decimals: number): string {
  return writeSubpaths(subpathsOf(d).map(reverseSubpath), decimals);
}

/**
 * Every subpath as path data of its own (P5: what was a hole becomes a shape lying on top).
 */
export function breakApart(d: string, decimals: number): string[] {
  return subpathsOf(d).map((subpath) => writeSubpaths([subpath], decimals));
}

/**
 * Several paths as one: each becomes a subpath, written as it is.
 */
export function combinePaths(paths: string[]): string {
  return paths
    .map((d) => d.trim())
    .filter((d) => d !== "")
    .join(" ");
}

/**
 * Closes every open subpath, or opens every closed one (the closing line of a closed subpath stays
 * as a line, so the picture of the stroke is the same).
 */
export function setClosed(d: string, closed: boolean, decimals: number): string {
  return writeSubpaths(
    subpathsOf(d).map((subpath) => {
      if (closed || !subpath.closed) {
        return { ...subpath, closed: closed && subpath.pieces.length > 0 };
      }

      const end = subpath.pieces.length === 0 ? subpath.start : subpath.pieces[subpath.pieces.length - 1].to;

      return { ...subpath, closed: false, pieces: same(end, subpath.start) ? subpath.pieces : [...subpath.pieces, { type: "L" as const, to: subpath.start }] };
    }),
    decimals,
  );
}

/**
 * Joins open subpaths whose ends lie on each other (within the tolerance) into one, as long as there are
 * such ends. Ends which are apart are left apart (P6). Returns the data and how many joins were made.
 */
export function joinEnds(d: string, tolerance: number, decimals: number): { d: string; joined: number } {
  let subpaths = subpathsOf(d);

  let joined = 0;

  const endOf = (subpath: Subpath): Point => (subpath.pieces.length === 0 ? subpath.start : subpath.pieces[subpath.pieces.length - 1].to);

  let found = true;

  while (found) {
    found = false;

    const open = subpaths.filter((subpath) => !subpath.closed && subpath.pieces.length > 0);

    for (const a of open) {
      // its two ends on each other: it closes
      if (same(endOf(a), a.start, tolerance) && a.pieces.length > 1) {
        a.pieces[a.pieces.length - 1] = { ...a.pieces[a.pieces.length - 1], to: a.start };

        a.closed = true;

        joined += 1;

        found = true;

        break;
      }

      for (const b of open) {
        if (a === b) {
          continue;
        }

        // b is turned so that it starts where a ends
        const next = same(endOf(a), b.start, tolerance) ? b : same(endOf(a), endOf(b), tolerance) ? reverseSubpath(b) : null;

        if (next !== null) {
          const merged: Subpath = { start: a.start, pieces: [...a.pieces, ...next.pieces], closed: false };

          subpaths = subpaths.filter((subpath) => subpath !== a && subpath !== b);

          subpaths.push(merged);

          joined += 1;

          found = true;

          break;
        }
      }

      if (found) {
        break;
      }
    }
  }

  return { d: writeSubpaths(subpaths, decimals), joined };
}

// ---- flatten -------------------------------------------------------------------------------------------

function flattenCubic(from: Point, c1: Point, c2: Point, to: Point, tolerance: number, out: Point[], depth = 0): void {
  // how far the handles are from the straight line between the ends
  const dx = to.x - from.x;

  const dy = to.y - from.y;

  const length = Math.hypot(dx, dy);

  const distance = (point: Point): number => (length === 0 ? Math.hypot(point.x - from.x, point.y - from.y) : Math.abs((point.x - from.x) * dy - (point.y - from.y) * dx) / length);

  // the curve stays within 3/4 of the furthest handle: that bound keeps the result inside of the tolerance
  if (depth >= 16 || Math.max(distance(c1), distance(c2)) * 0.75 <= tolerance) {
    out.push(to);

    return;
  }

  const mid = (a: Point, b: Point): Point => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

  const a = mid(from, c1);

  const b = mid(c1, c2);

  const c = mid(c2, to);

  const ab = mid(a, b);

  const bc = mid(b, c);

  const middle = mid(ab, bc);

  flattenCubic(from, a, ab, middle, tolerance, out, depth + 1);

  flattenCubic(middle, bc, c, to, tolerance, out, depth + 1);
}

/**
 * Points along an elliptical arc, by the centre form of the svg specification.
 */
function flattenArc(from: Point, arc: Extract<Piece, { type: "A" }>, tolerance: number, out: Point[]): void {
  let rx = Math.abs(arc.rx);

  let ry = Math.abs(arc.ry);

  if (rx === 0 || ry === 0 || same(from, arc.to)) {
    out.push(arc.to);

    return;
  }

  const phi = (arc.rotation * Math.PI) / 180;

  const cos = Math.cos(phi);

  const sin = Math.sin(phi);

  const hx = (from.x - arc.to.x) / 2;

  const hy = (from.y - arc.to.y) / 2;

  const x1 = cos * hx + sin * hy;

  const y1 = -sin * hx + cos * hy;

  // radii too small to reach are scaled up, as the specification says
  const lambda = (x1 * x1) / (rx * rx) + (y1 * y1) / (ry * ry);

  if (lambda > 1) {
    rx *= Math.sqrt(lambda);

    ry *= Math.sqrt(lambda);
  }

  const sign = arc.large === arc.sweep ? -1 : 1;

  const numerator = Math.max(0, rx * rx * ry * ry - rx * rx * y1 * y1 - ry * ry * x1 * x1);

  const factor = sign * Math.sqrt(numerator / (rx * rx * y1 * y1 + ry * ry * x1 * x1));

  const cxp = (factor * rx * y1) / ry;

  const cyp = (-factor * ry * x1) / rx;

  const cx = cos * cxp - sin * cyp + (from.x + arc.to.x) / 2;

  const cy = sin * cxp + cos * cyp + (from.y + arc.to.y) / 2;

  const angle = (ux: number, uy: number, vx: number, vy: number): number => {
    const value = Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);

    return value;
  };

  const start = angle(1, 0, (x1 - cxp) / rx, (y1 - cyp) / ry);

  let sweep = angle((x1 - cxp) / rx, (y1 - cyp) / ry, (-x1 - cxp) / rx, (-y1 - cyp) / ry);

  if (arc.sweep && sweep < 0) {
    sweep += 2 * Math.PI;
  } else if (!arc.sweep && sweep > 0) {
    sweep -= 2 * Math.PI;
  }

  // a chord of a circle of radius r leaves it by r (1 - cos(step / 2)): the step which stays inside of the tolerance
  const radius = Math.max(rx, ry);

  const step = tolerance >= radius ? Math.PI / 2 : 2 * Math.acos(1 - tolerance / radius);

  const count = Math.max(1, Math.min(1000, Math.ceil(Math.abs(sweep) / step)));

  for (let index = 1; index < count; index += 1) {
    const theta = start + (sweep * index) / count;

    const ex = rx * Math.cos(theta);

    const ey = ry * Math.sin(theta);

    out.push({ x: cos * ex - sin * ey + cx, y: sin * ex + cos * ey + cy });
  }

  out.push(arc.to);
}

/**
 * The points of a subpath when its curves are replaced by straight pieces which stay within the tolerance.
 * The first point is its start.
 */
export function flattenSubpath(subpath: Subpath, tolerance: number): Point[] {
  const points: Point[] = [subpath.start];

  let from = subpath.start;

  for (const piece of subpath.pieces) {
    if (piece.type === "L") {
      points.push(piece.to);
    } else if (piece.type === "C") {
      flattenCubic(from, piece.c1, piece.c2, piece.to, tolerance, points);
    } else if (piece.type === "Q") {
      // a quadratic curve is the cubic with handles at two thirds towards its one control point
      const c1 = { x: from.x + ((piece.c.x - from.x) * 2) / 3, y: from.y + ((piece.c.y - from.y) * 2) / 3 };

      const c2 = { x: piece.to.x + ((piece.c.x - piece.to.x) * 2) / 3, y: piece.to.y + ((piece.c.y - piece.to.y) * 2) / 3 };

      flattenCubic(from, c1, c2, piece.to, tolerance, points);
    } else {
      flattenArc(from, piece, tolerance, points);
    }

    from = piece.to;
  }

  return points;
}

const asLines = (points: Point[], closed: boolean): Subpath => ({ start: points[0], pieces: points.slice(1).map((to) => ({ type: "L" as const, to })), closed });

/**
 * The path with every curve and arc replaced by straight pieces no further from it than the tolerance (P3).
 */
export function flattenPath(d: string, tolerance: number, decimals: number): string {
  return writeSubpaths(
    subpathsOf(d).map((subpath) => asLines(flattenSubpath(subpath, tolerance), subpath.closed)),
    decimals,
  );
}

// ---- simplify ------------------------------------------------------------------------------------------

/**
 * Ramer-Douglas-Peucker: the points of a line which are needed to stay within the tolerance of it.
 * The first and the last point always stay.
 */
export function reducePoints(points: Point[], tolerance: number): Point[] {
  if (points.length <= 2) {
    return [...points];
  }

  const first = points[0];

  const last = points[points.length - 1];

  const dx = last.x - first.x;

  const dy = last.y - first.y;

  const length = Math.hypot(dx, dy);

  let worst = 0;

  let index = 0;

  for (let position = 1; position < points.length - 1; position += 1) {
    const point = points[position];

    const distance = length === 0 ? Math.hypot(point.x - first.x, point.y - first.y) : Math.abs((point.x - first.x) * dy - (point.y - first.y) * dx) / length;

    if (distance > worst) {
      worst = distance;

      index = position;
    }
  }

  if (worst <= tolerance) {
    return [first, last];
  }

  const left = reducePoints(points.slice(0, index + 1), tolerance);

  const right = reducePoints(points.slice(index), tolerance);

  return [...left.slice(0, -1), ...right];
}

/**
 * The path with as few points as stay within the tolerance of it. The result is made of straight pieces.
 * A closed subpath stays closed and keeps at least a triangle; an open one keeps its two ends (P4).
 */
export function simplifyPath(d: string, tolerance: number, decimals: number): string {
  return writeSubpaths(
    subpathsOf(d).map((subpath) => {
      // curves are followed closely first, then thinned out: a quarter of the tolerance for the first step
      const points = flattenSubpath(subpath, tolerance / 4);

      if (!subpath.closed) {
        return asLines(reducePoints(points, tolerance), false);
      }

      // a closed line has no ends to keep: it is cut at its start and at the point furthest from it
      const ring = same(points[0], points[points.length - 1]) ? points.slice(0, -1) : points;

      if (ring.length <= 3) {
        return asLines(ring, true);
      }

      let far = 0;

      for (const [index, point] of ring.entries()) {
        if (Math.hypot(point.x - ring[0].x, point.y - ring[0].y) > Math.hypot(ring[far].x - ring[0].x, ring[far].y - ring[0].y)) {
          far = index;
        }
      }

      const there = reducePoints(ring.slice(0, far + 1), tolerance);

      const back = reducePoints([...ring.slice(far), ring[0]], tolerance);

      const reduced = [...there, ...back.slice(1, -1)];

      return asLines(reduced.length < 3 ? ring.slice(0, 3) : reduced, true);
    }),
    decimals,
  );
}

/**
 * How many anchors a path has (for telling what an operation did).
 */
export function countAnchors(d: string): number {
  return subpathsOf(d).reduce((sum, subpath) => sum + 1 + subpath.pieces.length - (subpath.closed && subpath.pieces.length > 0 && same(subpath.pieces[subpath.pieces.length - 1].to, subpath.start) ? 1 : 0), 0);
}

// ---- on elements (browser) -----------------------------------------------------------------------------

/**
 * Replaces a <path> by one <path> per subpath, each with the attributes of the original, standing where
 * it stood. The first keeps the id, the others get free ones. Returns the new elements, or the reason
 * why nothing was done.
 * freeId: gives an id nobody has, made from the given one.
 */
export function breakElement(path: Element, decimals: number, freeId: (id: string) => string): Element[] | string {
  let pieces: string[];

  try {
    pieces = breakApart(path.getAttribute("d") || "", decimals);
  } catch (error) {
    return (error as Error).message;
  }

  if (pieces.length < 2) {
    return "it is one piece already";
  }

  const made = pieces.map((d, index) => {
    const copy = path.cloneNode(true) as Element;

    copy.setAttribute("d", d);

    if (index > 0 && copy.hasAttribute("id")) {
      copy.setAttribute("id", freeId(copy.getAttribute("id") || ""));
    }

    return copy;
  });

  path.replaceWith(...made);

  return made;
}

/**
 * Makes one <path> of several: the topmost one stays, with its paint, and gets the others as subpaths;
 * the others are removed. They have to stand in the same group and carry the same transform, or the
 * shapes would move. Returns the element which stays, or the reason why nothing was done.
 */
export function combineElements(paths: Element[]): Element | string {
  if (paths.length < 2) {
    return "select two or more paths";
  }

  if (paths.some((path) => path.localName !== "path")) {
    return "only paths can be combined: convert shapes to paths first";
  }

  const parent = paths[0].parentElement;

  if (parent === null || paths.some((path) => path.parentElement !== parent)) {
    return "the paths are not in the same group";
  }

  const transform = (path: Element): string => (path.getAttribute("transform") || "").trim();

  if (paths.some((path) => transform(path) !== transform(paths[0]))) {
    return "the paths have different transforms: apply them first";
  }

  // in the order of the file: the last one is drawn on top and is the one which stays
  const ordered = [...parent.children].filter((child) => paths.includes(child));

  const keep = ordered[ordered.length - 1];

  keep.setAttribute("d", combinePaths(ordered.map((path) => path.getAttribute("d") || "")));

  for (const path of ordered.slice(0, -1)) {
    path.remove();
  }

  return keep;
}
