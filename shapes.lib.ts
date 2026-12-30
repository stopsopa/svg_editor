/**
 * Shapes: the primitives of svg - rect, circle, ellipse, line, polyline, polygon (PLAN.md section 4, "Editing").
 *   - drawing a new rect / ellipse / line by dragging
 *   - their geometry as named numbers (what the Properties panel edits)
 *   - converting any of them to a path with the identical outline
 *
 * What goes wrong (gallery of shapes.html):
 *   H1  a click (a drag of no size) leaves an invisible shape of zero size in the file
 *   H2  dragging up or to the left gives a negative width or height: such rect is not drawn at all
 *   H3  inside of a rotated / scaled group the shape is not under the cursor
 *   H4  the path made from a shape is not the same outline (rounded corners, where it starts)
 *   H5  converting loses the id, the paint, the transform or the place in the drawing order
 *   H6  a size given in percent or with a unit cannot be turned into path numbers: it must be refused,
 *       not guessed
 *
 * A shape -> path conversion is a one-way action (PLAN.md 4.13): the result is no longer a rect with
 * a width to edit. It keeps true arcs (A commands), so nothing of the outline is approximated.
 *
 * Two layers:
 *   pure core  - geometry from a drag, the outline as path data, validation. Tested in node
 *   controller - mountShapes(): press, drag, release creates the element live in the drawing;
 *                convertToPath() replaces an element in place. Tested by shapes.e2e.ts
 *
 * Usage:
 *
 *   const shapes = mountShapes(canvas, { kind: () => "rect", parent, create, commit, enabled, ...options });
 *   const reason = convertToPath(element, decimals);   // "" when done
 */
import { precisionOf, screenMatrix, screenToLocalPoint, snapInScreen } from "./coords.lib.ts";
import { formatNumber } from "./geometry.lib.ts";
import type { Matrix, Point } from "./geometry.lib.ts";
import { capturePointer } from "./overlay.lib.ts";

export type DrawKind = "rect" | "ellipse" | "line";

export type Geometry = Record<string, number>;

// attributes which are the geometry of each primitive: they are what a conversion to path consumes
export const geometryNames: Record<string, string[]> = {
  rect: ["x", "y", "width", "height", "rx", "ry"],
  circle: ["cx", "cy", "r"],
  ellipse: ["cx", "cy", "rx", "ry"],
  line: ["x1", "y1", "x2", "y2"],
  polyline: ["points"],
  polygon: ["points"],
};

export function isShape(tag: string): boolean {
  return tag in geometryNames;
}

/**
 * Geometry of a new shape from the two ends of a drag (in the coordinates the shape is drawn in).
 * constrain (shift): square / circle. fromCentre (alt): the press is the centre, the shape grows around it.
 * Width and height are never negative, whatever the direction of the drag (H2).
 */
export function shapeFromDrag(kind: DrawKind, from: Point, to: Point, options: { constrain?: boolean; fromCentre?: boolean } = {}): Geometry {
  if (kind === "line") {
    return { x1: from.x, y1: from.y, x2: to.x, y2: to.y };
  }

  let dx = to.x - from.x;

  let dy = to.y - from.y;

  if (options.constrain) {
    const side = Math.max(Math.abs(dx), Math.abs(dy));

    dx = (dx < 0 ? -1 : 1) * side;

    dy = (dy < 0 ? -1 : 1) * side;
  }

  // the box of the shape: around the press, or between press and pointer
  const left = options.fromCentre ? from.x - Math.abs(dx) : Math.min(from.x, from.x + dx);

  const top = options.fromCentre ? from.y - Math.abs(dy) : Math.min(from.y, from.y + dy);

  const width = Math.abs(dx) * (options.fromCentre ? 2 : 1);

  const height = Math.abs(dy) * (options.fromCentre ? 2 : 1);

  if (kind === "rect") {
    return { x: left, y: top, width, height };
  }

  return { cx: left + width / 2, cy: top + height / 2, rx: width / 2, ry: height / 2 };
}

/**
 * Is there anything to see: a shape of no size is not created (H1).
 */
export function hasSize(kind: DrawKind, geometry: Geometry): boolean {
  if (kind === "line") {
    return geometry.x1 !== geometry.x2 || geometry.y1 !== geometry.y2;
  }

  if (kind === "rect") {
    return geometry.width > 0 && geometry.height > 0;
  }

  return geometry.rx > 0 && geometry.ry > 0;
}

/**
 * Why a value cannot be written as that attribute; "" when it can.
 */
export function geometryBlocker(tag: string, name: string, value: string): string {
  if (!(geometryNames[tag] || []).includes(name)) {
    return `<${tag}> has no ${name}`;
  }

  if (name === "points") {
    return parsePoints(value) === null ? "points are pairs of numbers" : "";
  }

  const text = value.trim();

  if (text === "") {
    return "";
  }

  if (!/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(text)) {
    return `${name} has to be a number`;
  }

  if (["width", "height", "r", "rx", "ry"].includes(name) && Number(text) < 0) {
    return `${name} cannot be negative`;
  }

  return "";
}

/**
 * "10,20 30 40" -> points. null when it is not a list of numbers; an odd last number is dropped, as browsers do.
 */
export function parsePoints(value: string): Point[] | null {
  const tokens = value.trim() === "" ? [] : value.trim().split(/[\s,]+/);

  const numbers = tokens.map(Number);

  if (numbers.some((number) => !Number.isFinite(number)) || tokens.some((token) => token === "")) {
    return null;
  }

  const points: Point[] = [];

  for (let index = 0; index + 1 < numbers.length; index += 2) {
    points.push({ x: numbers[index], y: numbers[index + 1] });
  }

  return points;
}

/**
 * A plain number of user units, or null: "50%", "2em", "10mm", "auto" cannot become path numbers (H6).
 */
function plain(value: string | undefined): number | null {
  if (value === undefined || value.trim() === "") {
    return 0;
  }

  const text = value.trim().replace(/px$/, "");

  return /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(text) ? Number(text) : null;
}

export type PathResult = { ok: true; d: string } | { ok: false; reason: string };

/**
 * The outline of a primitive as path data, the way the svg specification defines it: the same points,
 * the same starting point and direction (matters for dashes and markers), true arcs for round parts (H4).
 */
export function shapeToPath(tag: string, attributes: Record<string, string>, decimals: number): PathResult {
  const n = (value: number): string => formatNumber(value, decimals);

  if (!isShape(tag)) {
    return { ok: false, reason: `<${tag}> is not a basic shape` };
  }

  if (tag === "polyline" || tag === "polygon") {
    const points = parsePoints(attributes.points || "");

    if (points === null || points.length === 0) {
      return { ok: false, reason: "its points cannot be read" };
    }

    const d = points.map((point, index) => `${index === 0 ? "M" : "L"}${n(point.x)} ${n(point.y)}`).join(" ");

    return { ok: true, d: tag === "polygon" ? `${d} Z` : d };
  }

  const values: Record<string, number> = {};

  for (const name of geometryNames[tag]) {
    // rx / ry of a rect: a missing one takes the value of the other (also "auto")
    const missing = attributes[name] === undefined || attributes[name].trim() === "" || attributes[name].trim() === "auto";

    if (tag === "rect" && (name === "rx" || name === "ry") && missing) {
      values[name] = Number.NaN;

      continue;
    }

    const value = plain(attributes[name]);

    if (value === null) {
      return { ok: false, reason: `${name}="${attributes[name]}" is not a plain number of units` };
    }

    values[name] = value;
  }

  if (tag === "line") {
    return { ok: true, d: `M${n(values.x1)} ${n(values.y1)} L${n(values.x2)} ${n(values.y2)}` };
  }

  if (tag === "circle" || tag === "ellipse") {
    const rx = tag === "circle" ? values.r : values.rx;

    const ry = tag === "circle" ? values.r : values.ry;

    const { cx, cy } = values;

    if (rx <= 0 || ry <= 0) {
      return { ok: false, reason: "it has no size" };
    }

    const arc = (x: number, y: number): string => `A${n(rx)} ${n(ry)} 0 0 1 ${n(x)} ${n(y)}`;

    return { ok: true, d: `M${n(cx + rx)} ${n(cy)} ${arc(cx, cy + ry)} ${arc(cx - rx, cy)} ${arc(cx, cy - ry)} ${arc(cx + rx, cy)} Z` };
  }

  const { x, y, width, height } = values;

  if (width <= 0 || height <= 0) {
    return { ok: false, reason: "it has no size" };
  }

  let rx = Number.isNaN(values.rx) ? values.ry : values.rx;

  let ry = Number.isNaN(values.ry) ? values.rx : values.ry;

  rx = Number.isNaN(rx) ? 0 : Math.min(Math.max(rx, 0), width / 2);

  ry = Number.isNaN(ry) ? 0 : Math.min(Math.max(ry, 0), height / 2);

  if (rx === 0 || ry === 0) {
    return { ok: true, d: `M${n(x)} ${n(y)} H${n(x + width)} V${n(y + height)} H${n(x)} Z` };
  }

  const arc = (toX: number, toY: number): string => `A${n(rx)} ${n(ry)} 0 0 1 ${n(toX)} ${n(toY)}`;

  return {
    ok: true,
    d: [
      `M${n(x + rx)} ${n(y)}`,
      `H${n(x + width - rx)}`,
      arc(x + width, y + ry),
      `V${n(y + height - ry)}`,
      arc(x + width - rx, y + height),
      `H${n(x + rx)}`,
      arc(x, y + height - ry),
      `V${n(y + ry)}`,
      arc(x + rx, y),
      "Z",
    ].join(" "),
  };
}

// ---- controller -----------------------------------------------------------------------------------------

const SVG = "http://www.w3.org/2000/svg";

/**
 * Replaces a primitive by a <path> with the same outline, in the same place of the tree, keeping every
 * attribute which is not its geometry (id, paint, transform, class...) in the order it had (H5).
 * Returns the path, or the reason why nothing was changed.
 */
export function convertToPath(element: Element, decimals: number): SVGPathElement | string {
  const tag = element.localName;

  const attributes: Record<string, string> = {};

  for (const attribute of [...element.attributes]) {
    attributes[attribute.name] = attribute.value;
  }

  // geometry given by a style sheet or an inline style is not in the attributes: the numbers would be wrong
  const styled = (geometryNames[tag] || []).filter((name) => new RegExp(`(^|;)\\s*${name}\\s*:`).test(attributes.style || ""));

  if (styled.length > 0) {
    return `its ${styled.join(", ")} is set in a style, not as an attribute`;
  }

  const result = shapeToPath(tag, attributes, decimals);

  if (!result.ok) {
    return result.reason;
  }

  const path = document.createElementNS(SVG, "path") as SVGPathElement;

  let written = false;

  for (const attribute of [...element.attributes]) {
    if (geometryNames[tag].includes(attribute.name)) {
      // "d" takes the place of the first geometry attribute
      if (!written) {
        path.setAttribute("d", result.d);

        written = true;
      }
    } else {
      path.setAttributeNS(attribute.namespaceURI, attribute.name, attribute.value);
    }
  }

  if (!written) {
    path.setAttribute("d", result.d);
  }

  path.append(...element.childNodes);

  element.replaceWith(path);

  return path;
}

export type ShapesOptions = {
  // what a drag draws now
  kind: () => DrawKind;
  // the element new shapes are drawn into (the root or the entered group); its coordinates are used
  parent: () => SVGGraphicsElement | null;
  // makes the element with the paint of a new object
  create: (tag: string) => SVGElement;
  // a finished shape is in the drawing: one step of history
  commit: () => void;
  enabled: () => boolean;
  clickTolerancePx: number;
  snapAngleDeg: number;
  precision: { stepsPerPx: number; max: number };
  onChange?: () => void;
  onFinish?: (element: SVGElement) => void;
};

export type Shapes = {
  // a shape is being dragged out right now
  drawing: () => boolean;
  // throws the shape being drawn away (Esc)
  cancel: () => boolean;
  destroy: () => void;
};

export function mountShapes(canvas: HTMLElement, options: ShapesOptions): Shapes {
  let current: { element: SVGElement | null; parent: SVGGraphicsElement; matrix: Matrix; kind: DrawKind; from: Point; start: Point } | null = null;

  const tags: Record<DrawKind, string> = { rect: "rect", ellipse: "ellipse", line: "line" };

  function end(keep: boolean): void {
    const drawn = current;

    current = null;

    if (drawn === null || drawn.element === null) {
      return;
    }

    if (keep) {
      options.commit();

      if (options.onFinish) {
        options.onFinish(drawn.element);
      }
    } else {
      drawn.element.remove();
    }

    if (options.onChange) {
      options.onChange();
    }
  }

  const release = capturePointer(canvas, () => options.enabled(), {
    start: (event) => {
      const parent = options.parent();

      const matrix = parent === null ? null : screenMatrix(parent);

      const start = { x: event.clientX, y: event.clientY };

      const from = matrix === null ? null : screenToLocalPoint(matrix, start);

      if (parent === null || matrix === null || from === null) {
        return false;
      }

      current = { element: null, parent, matrix, kind: options.kind(), from, start };
    },
    move: (event) => {
      if (current === null) {
        return;
      }

      const screen = { x: event.clientX, y: event.clientY };

      // a tremor of the hand is not a drag: nothing is created yet (H1)
      if (current.element === null && Math.hypot(screen.x - current.start.x, screen.y - current.start.y) <= options.clickTolerancePx) {
        return;
      }

      // a line with shift goes in 45 degree steps as seen on screen; a box with shift is a square
      const to = current.kind === "line" && event.shiftKey ? snapInScreen(current.matrix, current.from, screen, options.snapAngleDeg) : screenToLocalPoint(current.matrix, screen);

      if (to === null) {
        return;
      }

      const geometry = shapeFromDrag(current.kind, current.from, to, { constrain: event.shiftKey, fromCentre: event.altKey });

      if (current.element === null) {
        current.element = options.create(tags[current.kind]);

        current.parent.append(current.element);
      }

      const decimals = precisionOf(current.matrix, options.precision);

      for (const [name, value] of Object.entries(geometry)) {
        current.element.setAttribute(name, formatNumber(value, decimals));
      }

      if (options.onChange) {
        options.onChange();
      }
    },
    end: () => {
      if (current === null || current.element === null) {
        current = null;

        return;
      }

      const element = current.element;

      const geometry: Geometry = {};

      for (const name of geometryNames[tags[current.kind]]) {
        if (element.hasAttribute(name)) {
          geometry[name] = Number(element.getAttribute(name));
        }
      }

      end(hasSize(current.kind, geometry));
    },
  });

  return {
    drawing: () => current !== null && current.element !== null,
    cancel: () => {
      if (current === null) {
        return false;
      }

      end(false);

      return true;
    },
    destroy: release,
  };
}
