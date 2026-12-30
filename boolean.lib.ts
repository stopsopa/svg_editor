/**
 * Boolean operations on shapes: union, difference, intersection, exclusion
 * (PLAN.md section 4, "Path operations"; decision of P9: a library does the clipping).
 *
 * The geometry of clipping polygons by polygons is done by the package "polygon-clipping" (MIT), an
 * implementation of the Martinez-Rueda algorithm with robust arithmetic. Writing that from scratch means
 * years of corner cases (shared edges, touching corners, pieces of no area); this module only does what
 * is specific to svg around it:
 *   - a path is turned into the region it fills: curves followed by straight pieces within a tolerance,
 *     subpaths combined by the fill rule of the shape (a hole is a hole)
 *   - the transform of each shape is applied, so shapes with different transforms meet where they are seen
 *   - the result is written back as path data
 *
 * It is a one-way action: the original shapes are replaced by the result, and their curves by straight
 * pieces.
 *
 * What goes wrong (gallery of boolean.html):
 *   B1  the hole of a shape is filled: its fill rule was ignored
 *   B2  shapes with transforms are combined as if they had none
 *   B3  the order matters for difference: which one is cut out of which
 *   B4  shapes which do not overlap, or only touch along an edge
 *   B5  curves get corners: followed too roughly
 *   B6  nothing is left (a shape cut away completely): an empty path in the file
 *
 * Pure. Tested in node (boolean.lib.test.ts) and against the browser by boolean.e2e.ts.
 *
 * Usage:
 *
 *   booleanPaths("union", [{ d: "M0 0 H10 V10 H0 Z", rule: "nonzero" }, { d: "M5 5 H15 V15 H5 Z", rule: "nonzero" }], 0.1, 2)
 *   // "M0 0 L10 0 L10 5 L15 5 L15 15 L5 15 L5 10 L0 10 Z"
 */
import polygonClipping from "polygon-clipping";
import type { MultiPolygon, Ring } from "polygon-clipping";

import { apply, formatNumber, identity } from "./geometry.lib.ts";
import type { Matrix } from "./geometry.lib.ts";
import { flattenSubpath, subpathsOf } from "./pathops.lib.ts";

export type Operation = "union" | "difference" | "intersection" | "exclusion";

export type Shape = {
  d: string;
  // how its subpaths combine: "evenodd", anything else is "nonzero"
  rule: string;
  // its own transform: applied to its points first (B2)
  matrix?: Matrix;
};

/**
 * Twice the signed area of a ring: its sign tells which way round it goes.
 */
function signedArea(ring: Ring): number {
  let sum = 0;

  for (let index = 0; index < ring.length; index += 1) {
    const [x1, y1] = ring[index];

    const [x2, y2] = ring[(index + 1) % ring.length];

    sum += x1 * y2 - x2 * y1;
  }

  return sum;
}

/**
 * The area of a region (holes subtracted).
 */
export function areaOf(region: MultiPolygon): number {
  let total = 0;

  for (const polygon of region) {
    for (const [index, ring] of polygon.entries()) {
      const area = Math.abs(signedArea(ring)) / 2;

      total += index === 0 ? area : -area;
    }
  }

  return total;
}

/**
 * The region a shape fills. Every subpath is a ring (an open one is closed, as fill does).
 *   evenodd  a point is inside when an odd number of rings go around it: the rings are excluded from
 *            each other
 *   nonzero  rings going the same way round add up, a ring going the other way cuts a hole (B1)
 */
export function regionOf(shape: Shape, tolerance: number): MultiPolygon {
  const matrix = shape.matrix || identity;

  const rings: Ring[] = [];

  for (const subpath of subpathsOf(shape.d)) {
    const ring: Ring = flattenSubpath(subpath, tolerance).map((point) => {
      const moved = apply(matrix, point);

      return [moved.x, moved.y];
    });

    // something which encloses nothing fills nothing
    if (ring.length >= 3 && Math.abs(signedArea(ring)) > 1e-12) {
      rings.push(ring);
    }
  }

  if (rings.length === 0) {
    return [];
  }

  if (shape.rule === "evenodd") {
    return rings.length === 1 ? polygonClipping.union([[rings[0]]]) : polygonClipping.xor([[rings[0]]], ...rings.slice(1).map((ring) => [[ring]] as MultiPolygon));
  }

  const forward = rings.filter((ring) => signedArea(ring) > 0).map((ring) => [[ring]] as MultiPolygon);

  const backward = rings.filter((ring) => signedArea(ring) < 0).map((ring) => [[ring]] as MultiPolygon);

  const unite = (parts: MultiPolygon[]): MultiPolygon => (parts.length === 0 ? [] : parts.length === 1 ? polygonClipping.union(parts[0]) : polygonClipping.union(parts[0], ...parts.slice(1)));

  const a = unite(forward);

  const b = unite(backward);

  // inside of both: wound once each way, which is not inside at all
  if (a.length === 0) {
    return b;
  }

  return b.length === 0 ? a : polygonClipping.xor(a, b);
}

/**
 * A region as path data: every ring a closed subpath. Outer rings and holes go opposite ways round,
 * so the result is filled the same under both fill rules.
 */
export function regionToPath(region: MultiPolygon, decimals: number): string {
  const parts: string[] = [];

  for (const polygon of region) {
    for (const ring of polygon) {
      // the library repeats the first point at the end: Z does that
      const points = ring.length > 1 && ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1] ? ring.slice(0, -1) : ring;

      if (points.length >= 3) {
        parts.push(`${points.map(([x, y], index) => `${index === 0 ? "M" : "L"}${formatNumber(x, decimals)} ${formatNumber(y, decimals)}`).join(" ")} Z`);
      }
    }
  }

  return parts.join(" ");
}

/**
 * The region of an operation on the regions of shapes, given bottom first.
 *   union         everything any of them covers
 *   intersection  what all of them cover
 *   difference    the bottom one without what the others cover (B3)
 *   exclusion     what an odd number of them cover
 */
export function booleanRegion(operation: Operation, shapes: Shape[], tolerance: number): MultiPolygon {
  const regions = shapes.map((shape) => regionOf(shape, tolerance));

  if (regions.length === 0) {
    return [];
  }

  const [first, ...rest] = regions;

  if (rest.length === 0) {
    return first;
  }

  if (operation === "union") {
    return polygonClipping.union(first, ...rest);
  }

  if (operation === "intersection") {
    return polygonClipping.intersection(first, ...rest);
  }

  if (operation === "difference") {
    return polygonClipping.difference(first, ...rest);
  }

  return polygonClipping.xor(first, ...rest);
}

/**
 * The path data of an operation on shapes, given bottom first. "" when nothing is left (B6).
 * tolerance: how closely curves are followed (B5).
 */
export function booleanPaths(operation: Operation, shapes: Shape[], tolerance: number, decimals: number): string {
  return regionToPath(booleanRegion(operation, shapes, tolerance), decimals);
}

// ---- on elements (browser) -----------------------------------------------------------------------------

/**
 * A shape or path element as the Shape the operations take: its outline, its fill rule as the browser
 * applies it, and its own transform. Returns the reason when it has no outline to give.
 * outline: path data of a basic shape (the page passes shapeToPath of shapes.lib.ts).
 */
export function shapeOf(element: Element, outline: (element: Element) => string | null, parse: (transform: string) => Matrix): Shape | string {
  const d = element.localName === "path" ? element.getAttribute("d") : outline(element);

  if (d === null || d.trim() === "") {
    return `<${element.localName}> has no outline to combine`;
  }

  try {
    return { d, rule: getComputedStyle(element).fillRule, matrix: parse(element.getAttribute("transform") || "") };
  } catch (error) {
    return (error as Error).message;
  }
}

/**
 * Replaces elements by the one path which is the result of an operation on them. The bottom one gives
 * its place, id and paint; its transform is gone (it is in the numbers now), and so is its fill rule
 * (the result is the same under both). Returns the path, or the reason why nothing was done.
 * elements: in the order of the file (bottom first), all in one group.
 */
export function combineShapes(elements: Element[], operation: Operation, shapes: Shape[], tolerance: number, decimals: number): Element | string {
  if (elements.length < 2) {
    return "select two or more shapes";
  }

  const parent = elements[0].parentElement;

  if (parent === null || elements.some((element) => element.parentElement !== parent)) {
    return "the shapes are not in the same group";
  }

  let d: string;

  try {
    d = booleanPaths(operation, shapes, tolerance, decimals);
  } catch (error) {
    return `the shapes could not be combined: ${(error as Error).message}`;
  }

  if (d === "") {
    return "nothing would be left";
  }

  const [bottom, ...others] = elements;

  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");

  const dropped = ["d", "transform", "fill-rule", "x", "y", "width", "height", "rx", "ry", "cx", "cy", "r", "x1", "y1", "x2", "y2", "points"];

  let written = false;

  for (const attribute of [...bottom.attributes]) {
    if (!dropped.includes(attribute.name)) {
      path.setAttributeNS(attribute.namespaceURI, attribute.name, attribute.value);
    } else if (!written) {
      // "d" takes the place of the first attribute it replaces
      path.setAttribute("d", d);

      written = true;
    }
  }

  if (!written) {
    path.setAttribute("d", d);
  }

  bottom.replaceWith(path);

  for (const other of others) {
    other.remove();
  }

  return path;
}
