/**
 * Offset: the outline which runs parallel to a shape at a distance, outside or inside of it; and the
 * outline of a stroke (PLAN.md section 4, "Path operations").
 *
 * Moving every edge sideways and joining the ends again is the classic way, and the classic trap: on a
 * concave shape, or with a distance bigger than a narrow part, the moved edges cross each other and the
 * result has loops which have to be found and cut away. Here the offset is built the other way round,
 * with the same clipping library the boolean operations use (boolean.lib.ts):
 *
 *   a band of the wanted width is laid along the whole outline (a capsule around every edge),
 *   growing  = the shape united with the band
 *   shrinking = the shape with the band cut away
 *
 * No loops can appear, parts which get too narrow vanish by themselves, parts which meet merge.
 * The result is round around every corner which points towards the side the outline moves to (every
 * point of it is at the distance from the shape, also around a corner): the outer corners when growing,
 * the inner corners when shrinking. The other corners stay sharp.
 *
 * What goes wrong (gallery of offset.html):
 *   O1  a concave corner, or a distance bigger than a narrow part, gives loops and inside-out pieces
 *   O2  a shape shrunk by more than half of its width should vanish, not turn inside out
 *   O3  the hole of a shape grows when the shape shrinks, and closes when the shape grows enough
 *   O4  the outside corner is cut off or sticks out instead of staying at the distance
 *   O5  round parts get corners: the band is followed too roughly
 *
 * Like the boolean operations it is one-way: the result is straight pieces.
 *
 * Pure. Tested in node (offset.lib.test.ts) and against the browser by offset.e2e.ts.
 *
 * Usage:
 *
 *   offsetPath({ d: "M0 0 H10 V10 H0 Z", rule: "nonzero" }, 2, 0.05, 2)     // grown by 2
 *   offsetPath(shape, -2, 0.05, 2)                                          // shrunk by 2
 *   strokeToPath("M0 0 L10 0", 2, 0.05, 2)                                  // the outline of a stroke 2 wide
 */
import polygonClipping from "polygon-clipping";
import type { MultiPolygon, Ring } from "polygon-clipping";

import { regionOf, regionToPath } from "./boolean.lib.ts";
import type { Shape } from "./boolean.lib.ts";
import { apply, identity } from "./geometry.lib.ts";
import type { Matrix, Point } from "./geometry.lib.ts";
import { flattenSubpath, subpathsOf } from "./pathops.lib.ts";

/**
 * How many straight pieces a circle of that radius needs to stay within the tolerance of a true one (O5).
 */
export function circleSteps(radius: number, tolerance: number): number {
  if (radius <= tolerance) {
    return 8;
  }

  return Math.max(8, Math.min(720, Math.ceil(Math.PI / Math.acos(1 - tolerance / radius))));
}

/**
 * A capsule: everything within "radius" of the straight piece from a to b. Half circles at both ends
 * make the joins of neighbouring capsules round (O4).
 */
export function capsule(a: Point, b: Point, radius: number, steps: number): Ring {
  const angle = Math.atan2(b.y - a.y, b.x - a.x);

  const half = Math.max(2, Math.ceil(steps / 2));

  const ring: Ring = [];

  // around b from the left side of the direction to the right side, then around a back
  for (let index = 0; index <= half; index += 1) {
    const theta = angle - Math.PI / 2 + (Math.PI * index) / half;

    ring.push([b.x + radius * Math.cos(theta), b.y + radius * Math.sin(theta)]);
  }

  for (let index = 0; index <= half; index += 1) {
    const theta = angle + Math.PI / 2 + (Math.PI * index) / half;

    ring.push([a.x + radius * Math.cos(theta), a.y + radius * Math.sin(theta)]);
  }

  return ring;
}

/**
 * The band of that half width along lines given by their points.
 *
 * The clipping library fails on points which are almost, but not exactly, the same (the end of one
 * capsule at -6e-16 and of its neighbour at 0). So every coordinate of the band is put on a grid much
 * finer than the tolerance: points which were meant to be the same become the same. Should the library
 * still give up, the band is built again with one more piece per circle and a coarser grid, which moves
 * every point a little.
 */
function band(lines: Point[][], radius: number, tolerance: number): MultiPolygon {
  let failure: unknown = null;

  for (let attempt = 0; attempt < 4; attempt += 1) {
    const steps = circleSteps(radius, tolerance) + attempt;

    const grid = (tolerance / 4096) * 4 ** attempt;

    const snap = (value: number): number => Math.round(value / grid) * grid;

    const capsules: MultiPolygon[] = [];

    for (const points of lines) {
      for (let index = 0; index + 1 < points.length; index += 1) {
        const a = points[index];

        const b = points[index + 1];

        if (a.x !== b.x || a.y !== b.y) {
          capsules.push([[capsule(a, b, radius, steps).map(([x, y]) => [snap(x), snap(y)] as [number, number])]]);
        }
      }

      // a single point is a dot
      if (points.length === 1) {
        capsules.push([[capsule(points[0], { x: points[0].x + grid, y: points[0].y }, radius, steps).map(([x, y]) => [snap(x), snap(y)] as [number, number])]]);
      }
    }

    if (capsules.length === 0) {
      return [];
    }

    try {
      return capsules.length === 1 ? polygonClipping.union(capsules[0]) : polygonClipping.union(capsules[0], ...capsules.slice(1));
    } catch (error) {
      failure = error;
    }
  }

  throw new Error(`offset: the band around the outline could not be built: ${failure instanceof Error ? failure.message : String(failure)}`);
}

/**
 * The region of a shape grown (distance > 0) or shrunk (distance < 0) by a distance.
 */
export function offsetRegion(shape: Shape, distance: number, tolerance: number): MultiPolygon {
  const region = regionOf(shape, tolerance / 2);

  if (distance === 0 || region.length === 0) {
    return region;
  }

  // the outline of the region itself: outer rings and holes alike (O3)
  const lines: Point[][] = region.flatMap((polygon) => polygon.map((ring) => ring.map(([x, y]) => ({ x, y }))));

  const around = band(lines, Math.abs(distance), tolerance / 2);

  if (around.length === 0) {
    return region;
  }

  return distance > 0 ? polygonClipping.union(region, around) : polygonClipping.difference(region, around);
}

/**
 * Path data of the outline parallel to a shape at a distance: outside for a positive one, inside for
 * a negative one. "" when nothing is left (O2).
 */
export function offsetPath(shape: Shape, distance: number, tolerance: number, decimals: number): string {
  return regionToPath(offsetRegion(shape, distance, tolerance), decimals);
}

/**
 * Path data of the outline of a stroke of that width along a path, with round joins and round caps.
 * matrix: the transform of the path, applied to its points first.
 */
export function strokeToPath(d: string, width: number, tolerance: number, decimals: number, matrix: Matrix = identity): string {
  if (!(width > 0)) {
    return "";
  }

  const lines: Point[][] = subpathsOf(d).map((subpath) => {
    const points = flattenSubpath(subpath, tolerance / 2).map((point) => apply(matrix, point));

    // a closed line has no caps: its last piece goes back to the start
    return subpath.closed && points.length > 1 ? [...points, points[0]] : points;
  });

  return regionToPath(band(lines, width / 2, tolerance / 2), decimals);
}

// ---- on elements (browser) -----------------------------------------------------------------------------

/**
 * Puts a new <path> with given data right above an element, painted like it. The original stays: an
 * offset is a new object, not a change of the old one. The new path has no transform (its numbers are
 * in the coordinates of the group) and an id of its own.
 */
export function addOutline(element: Element, d: string, id: string | null): Element {
  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");

  if (id !== null) {
    path.setAttribute("id", id);
  }

  path.setAttribute("d", d);

  for (const name of ["fill", "stroke", "stroke-width", "opacity", "class", "style"]) {
    const value = element.getAttribute(name);

    if (value !== null) {
      path.setAttribute(name, value);
    }
  }

  element.after(path);

  return path;
}
