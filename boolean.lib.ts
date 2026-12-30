/**
 * Union, difference, intersection and exclusion of areas, and offset built on them.
 *
 * Calculated by paper.js (MIT, one file without dependencies): correct boolean operations on curves are years of work
 * and special cases. It is given as an argument: in the browser it is a global made by a classic script, in node a
 * package, and only this file knows how it is used.
 */
import { curvesTo, fromAbsolute, type BezierPath } from "./bezier.lib.ts";
import type { Cubic, Point } from "./geometry.lib.ts";
import { parsePath, toAbsolute } from "./pathdata.lib.ts";
import { flattenPath } from "./pathops.lib.ts";

export type Operation = "unite" | "subtract" | "intersect" | "exclude";

/** The part of paper.js used here */
export type PaperItem = {
  fillRule: string;
  getPathData: (matrix: null, precision: number) => string;
  isEmpty: () => boolean;
  closePath: () => void;
  children?: PaperItem[];
} & Record<Operation, (other: PaperItem, options?: { insert: boolean }) => PaperItem>;

export type Paper = {
  project: unknown;
  setup: (size: [number, number]) => void;
  CompoundPath: new (d: string) => PaperItem;
};

export type Area = { d: string; evenodd: boolean };

function toItem(paper: Paper, { d, evenodd }: Area): PaperItem {
  if (!paper.project) {
    paper.setup([1, 1]);
  }

  const item = new paper.CompoundPath(d);

  item.fillRule = evenodd ? "evenodd" : "nonzero";

  // an open line is filled as if it was closed
  item.children?.forEach((child) => child.closePath());

  return item;
}

/** The first area is the one from which others are subtracted. "": nothing is left */
export function combine(paper: Paper, operation: Operation, areas: Area[], precision = 4): string {
  const [first, ...rest] = areas.map((area) => toItem(paper, area));

  const result = rest.reduce((all, next) => all[operation](next, { insert: false }), first);

  return result.isEmpty() ? "" : result.getPathData(null, precision);
}

/** Circle moved along a segment */
function capsule(a: Point, b: Point, r: number): string {
  const size = Math.hypot(b.x - a.x, b.y - a.y);

  if (size < 1e-9) {
    return `M${a.x - r} ${a.y}A${r} ${r} 0 1 1 ${a.x + r} ${a.y}A${r} ${r} 0 1 1 ${a.x - r} ${a.y}Z`;
  }

  const n = { x: (-(b.y - a.y) / size) * r, y: ((b.x - a.x) / size) * r };

  return `M${a.x + n.x} ${a.y + n.y}L${b.x + n.x} ${b.y + n.y}A${r} ${r} 0 0 0 ${b.x - n.x} ${b.y - n.y}L${a.x - n.x} ${a.y - n.y}A${r} ${r} 0 0 0 ${a.x + n.x} ${a.y + n.y}Z`;
}

/** Direction from the first point to the next different one, length 1 */
function direction(points: Point[]): Point | null {
  const [from] = points;

  const to = points.find((p) => Math.hypot(p.x - from.x, p.y - from.y) > 1e-9);

  if (!to) {
    return null;
  }

  const size = Math.hypot(to.x - from.x, to.y - from.y);

  return { x: (to.x - from.x) / size, y: (to.y - from.y) / size };
}

/** Further than this many distances from the corner there is no tip, the corner stays round. The same as in strokes */
const MITER_LIMIT = 4;

/** What has to be added to a round corner to make it sharp, for every corner of the path */
function tips(path: BezierPath, r: number): string[] {
  return path.flatMap(({ anchors, closed }, sub) => {
    const curves = anchors
      .flatMap((_, index): Cubic[] => (index === 0 && !closed ? [] : curvesTo(path, { sub, index })))
      .filter((c) => direction(c) !== null);

    return curves.flatMap((curve, i) => {
      const previous = i > 0 ? curves[i - 1] : closed ? curves[curves.length - 1] : null;

      const back = previous && direction([...previous].reverse());

      const to = direction(curve);

      if (!back || !to) {
        return [];
      }

      const from = { x: -back.x, y: -back.y };

      const cos = from.x * to.x + from.y * to.y;

      // smooth joint, or a corner so narrow that its tip would be very far
      if (cos > 0.9995 || Math.sqrt(2 / Math.max(1e-9, 1 + cos)) > MITER_LIMIT) {
        return [];
      }

      // the outer side is opposite to the turn
      const side = from.x * to.y - from.y * to.x > 0 ? -r : r;

      const [v] = curve;

      const at = (x: number, y: number): string => `${v.x + x * side} ${v.y + y * side}`;

      return [
        `M${v.x} ${v.y}L${at(-from.y, from.x)}L${at((-from.y - to.y) / (1 + cos), (from.x + to.x) / (1 + cos))}L${at(-to.y, to.x)}Z`,
      ];
    });
  });
}

export type Corners = "round" | "sharp";

/** Area covered by a pen of radius r drawn along the path, ends are round */
function band(paper: Paper, path: BezierPath, r: number, tolerance: number, corners: Corners): PaperItem | null {
  let items = flattenPath(path, tolerance).flatMap(({ anchors, closed }) => {
    const pairs = anchors.slice(1).map((b, i) => [anchors[i], b]);

    if (closed && anchors.length > 1) {
      pairs.push([anchors[anchors.length - 1], anchors[0]]);
    }

    return pairs.map(([a, b]) => toItem(paper, { d: capsule(a, b, r), evenodd: false }));
  });

  if (corners === "sharp") {
    items.push(...tips(path, r).map((d) => toItem(paper, { d, evenodd: false })));
  }

  // in pairs, like in a tournament: adding one by one to a growing shape would be much slower
  while (items.length > 1) {
    items = Array.from({ length: Math.ceil(items.length / 2) }, (_, i) =>
      items[i * 2 + 1] ? items[i * 2].unite(items[i * 2 + 1], { insert: false }) : items[i * 2],
    );
  }

  return items[0] || null;
}

const TOLERANCE = { angleToleranceDeg: 1, lengthTolerancePct: 1 };

/**
 * Path parallel to the given one. by > 0: bigger, by < 0: smaller. For an open line: area around it.
 * tolerance: how exact curves are. corners: only the outer ones, inner ones are always sharp. "": the shape was smaller than the distance
 */
export function offsetArea(
  paper: Paper,
  area: Area,
  by: number,
  tolerance: number,
  open = false,
  corners: Corners = "round",
): string {
  const path = fromAbsolute(toAbsolute(parsePath(area.d)), TOLERANCE);

  const around =
    by === 0
      ? null
      : band(paper, open ? path : path.map((s) => ({ ...s, closed: true })), Math.abs(by), tolerance, corners);

  if (around === null) {
    return area.d;
  }

  if (open) {
    return around.getPathData(null, 4);
  }

  const shape = toItem(paper, area);

  const result = by > 0 ? shape.unite(around, { insert: false }) : shape.subtract(around, { insert: false });

  return result.isEmpty() ? "" : result.getPathData(null, 4);
}
