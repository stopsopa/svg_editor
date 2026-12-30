/**
 * Moving, scaling and rotating of elements.
 *
 * Everything is a matrix on the screen ("move by 10px right", "rotate around this point"), which is converted to the
 * coordinates of the parent of the element. Shapes known to the editor get new numbers of their own (points of a path,
 * width of a rectangle), so the file stays simple. A rotated rectangle or text has no number for its angle, it gets one
 * rotate(). Everything else changes only the transform attribute, the inside of the element is not touched.
 *
 * First part is pure, the second one works on elements.
 */
import { screenMatrix } from "./coords.lib.ts";
import {
  add,
  apply,
  boxOf,
  formatNumber,
  invert,
  multiply,
  parseTransform,
  precisionFor,
  scaling,
  translation,
  unitsPerPx,
  type Matrix,
  type Point,
  type Rect,
} from "./geometry.lib.ts";
import { arcToCubicSegments, parsePath, toAbsolute, writePath, type Absolute } from "./pathdata.lib.ts";
import { GEOMETRY, isPrimitive, parsePoints, toPathData, type Attributes } from "./shapes.lib.ts";

export type Precision = { max: number; stepsPerPx: number };

const LINEAR = 5; // digits of scale, sine and cosine

const near = (a: number, b: number, tolerance = 1e-6): boolean => Math.abs(a - b) <= tolerance;

/** Shortest text of a matrix, "" for identity */
export function formatMatrix(m: Matrix, decimals: number): string {
  const move =
    near(m.e, 0, 0.5 * 10 ** -decimals) && near(m.f, 0, 0.5 * 10 ** -decimals)
      ? ""
      : `translate(${formatNumber(m.e, decimals)} ${formatNumber(m.f, decimals)})`;

  const join = (...parts: string[]): string => parts.filter((part) => part !== "").join(" ");

  const linear = (n: number): string => formatNumber(n, LINEAR);

  if (near(m.b, 0) && near(m.c, 0)) {
    const same = near(m.a, m.d);

    const scale = same && near(m.a, 1) ? "" : `scale(${linear(m.a)}${same ? "" : ` ${linear(m.d)}`})`;

    return join(move, scale);
  }

  // rotation with the same scale in both directions
  if (near(m.a, m.d, 1e-6 * Math.abs(m.a) + 1e-9) && near(m.b, -m.c, 1e-6 * Math.abs(m.b) + 1e-9)) {
    const size = Math.hypot(m.a, m.b);

    const angle = (Math.atan2(m.b, m.a) * 180) / Math.PI;

    return join(move, `rotate(${formatNumber(angle, 3)})`, near(size, 1) ? "" : `scale(${linear(size)})`);
  }

  return `matrix(${[m.a, m.b, m.c, m.d].map(linear).join(" ")} ${formatNumber(m.e, decimals)} ${formatNumber(m.f, decimals)})`;
}

/** transform moved by delta of the parent. Text of the rest stays as it was written */
export function translateText(old: string, delta: Point, decimals: number): string {
  const found = old.match(/^\s*translate\(\s*([^\s,)]+)(?:[\s,]+([^\s,)]+))?\s*\)\s*,?\s*/);

  const start = found ? { x: Number(found[1]), y: Number(found[2] ?? 0) } : { x: 0, y: 0 };

  const rest = found ? old.slice(found[0].length) : old.trim();

  const { x, y } = add(start, delta);

  const [tx, ty] = [formatNumber(x, decimals), formatNumber(y, decimals)];

  return [tx === "0" && ty === "0" ? "" : `translate(${tx} ${ty})`, rest].filter((part) => part !== "").join(" ");
}

/** Matrix keeping one point in place */
export const around = (centre: Point, m: Matrix): Matrix =>
  multiply(multiply(translation(centre.x, centre.y), m), translation(-centre.x, -centre.y));

export type Corner = "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w";

/** Scale of a box when one of its handles is dragged to a point */
export function scaleFromHandle(
  box: Rect,
  handle: Corner,
  to: Point,
  { proportional, centred }: { proportional: boolean; centred: boolean },
): Matrix {
  const middle = { x: box.x + box.width / 2, y: box.y + box.height / 2 };

  const opposite = {
    x: handle.includes("w") ? box.x + box.width : handle.includes("e") ? box.x : middle.x,
    y: handle.includes("n") ? box.y + box.height : handle.includes("s") ? box.y : middle.y,
  };

  const grabbed = {
    x: handle.includes("w") ? box.x : handle.includes("e") ? box.x + box.width : middle.x,
    y: handle.includes("n") ? box.y : handle.includes("s") ? box.y + box.height : middle.y,
  };

  const fixed = centred ? middle : opposite;

  // an element without width (vertical line) can't be scaled in this direction. Never 0: there is no way back from it
  const ratio = (axis: "x" | "y"): number => {
    const before = grabbed[axis] - fixed[axis];

    const value = Math.abs(before) < 1e-6 ? 1 : (to[axis] - fixed[axis]) / before;

    return Math.abs(value) < 0.001 ? 0.001 * (value < 0 ? -1 : 1) : value;
  };

  let [x, y] = [ratio("x"), ratio("y")];

  if (proportional) {
    const horizontal = /[ew]/.test(handle);

    const vertical = /[ns]/.test(handle);

    const size = horizontal && vertical ? Math.max(Math.abs(x), Math.abs(y)) : Math.abs(horizontal ? x : y);

    x = size * (x < 0 ? -1 : 1);

    y = size * (y < 0 ? -1 : 1);
  }

  return around(fixed, scaling(x, y));
}

/** Angle between two positions of the mouse, seen from the centre. step: snap to its multiples, 0 = no */
export function rotationAngle(centre: Point, from: Point, to: Point, step: number): number {
  const angle =
    ((Math.atan2(to.y - centre.y, to.x - centre.x) - Math.atan2(from.y - centre.y, from.x - centre.x)) * 180) / Math.PI;

  return step > 0 ? Math.round(angle / step) * step : angle;
}

/** Geometry of a path after a matrix. Arcs stay arcs when circles stay circles, otherwise they become curves */
export function transformSegments(segments: Absolute[], m: Matrix): Absolute[] {
  const size = Math.hypot(m.a, m.b);

  const similar = near(Math.hypot(m.c, m.d), size, 1e-6 * size) && near(m.a * m.c + m.b * m.d, 0, 1e-6 * size * size);

  const flipped = m.a * m.d - m.b * m.c < 0;

  const turn = (Math.atan2(m.b, m.a) * 180) / Math.PI;

  let from: Point = { x: 0, y: 0 };

  return segments.flatMap((segment): Absolute[] => {
    const start = from;

    from = segment.to;

    if (segment.type === "A" && !similar) {
      return arcToCubicSegments(segment, start).map((s) => transformSegments([s], m)[0]);
    }

    const to = apply(m, segment.to);

    if (segment.type === "C") {
      return [{ ...segment, c1: apply(m, segment.c1), c2: apply(m, segment.c2), to }];
    }

    if (segment.type === "A") {
      const { rx, ry, rotation, sweep } = segment.arc;

      const round = near(rx, ry, 1e-9);

      const angle = flipped ? turn - rotation : turn + rotation;

      const arc = {
        ...segment.arc,
        rx: rx * size,
        ry: ry * size,
        rotation: round ? rotation : ((angle % 360) + 360) % 360,
        sweep: flipped ? !sweep : sweep,
      };

      return [{ ...segment, arc, to }];
    }

    return [{ ...segment, to }];
  });
}

// ---- elements

const attributesOf = (element: Element): Attributes =>
  Object.fromEntries([...element.attributes].map((a) => [a.name, a.value]));

/** "url(#a)" of the element pointing to something what has its own place in the coordinates of the element */
function isTiedToCoordinates(element: Element): boolean {
  const styles = ["fill", "stroke", "clip-path", "mask"].map((name) => [
    name,
    element.getAttribute(name) || (element as SVGElement).style?.getPropertyValue(name) || "",
  ]);

  return styles.some(([name, value]) => {
    const id = value.match(/url\(\s*['"]?#([^'")]+)/)?.[1];

    if (!id) {
      return false;
    }

    if (name === "clip-path" || name === "mask") {
      return true;
    }

    const server = (element.getRootNode() as Document | ShadowRoot).getElementById(id);

    const units = server?.getAttribute("gradientUnits") || server?.getAttribute("patternUnits");

    return units === "userSpaceOnUse";
  });
}

/** Can the element be moved by changing numbers which describe it */
function hasOwnCoordinates(element: SVGElement): boolean {
  const { localName } = element;

  if (localName === "text") {
    // only the simplest text: one position, not relative, no lines with their own positions
    return (
      /^-?[\d.]+$/.test(element.getAttribute("x") || "0") &&
      /^-?[\d.]+$/.test(element.getAttribute("y") || "0") &&
      element.querySelector("[x], [y], textPath, animate, animateTransform") === null
    );
  }

  const simple = GEOMETRY[localName as keyof typeof GEOMETRY]?.every(
    (name) => name === "points" || /^\s*-?[\d.]*(e-?\d+)?\s*$/.test(element.getAttribute(name) || ""),
  );

  return (
    (localName === "path" || (isPrimitive(localName) && simple)) &&
    element.querySelector("animate, animateMotion") === null
  );
}

const POSITIONS: Record<string, [string, string][]> = {
  line: [["x1", "y1"], ["x2", "y2"]], // prettier-ignore
  rect: [["x", "y"]],
  circle: [["cx", "cy"]],
  ellipse: [["cx", "cy"]],
  text: [["x", "y"]],
};

/** Attributes the element had at the beginning of a gesture. Every step is counted from them, errors don't add up */
export type Snapshot = {
  element: SVGGraphicsElement;
  attributes: Attributes;
  matrix: Matrix;
  parent: Matrix;
  box: Rect;
};

export function takeSnapshot(element: SVGGraphicsElement): Snapshot | null {
  const matrix = screenMatrix(element);

  const own = parseTransform(element.getAttribute("transform") || "");

  const back = invert(own);

  if (!matrix || !back) {
    return null;
  }

  const { x, y, width, height } = element.getBBox();

  return {
    element,
    attributes: attributesOf(element),
    matrix,
    parent: multiply(matrix, back),
    box: { x, y, width, height },
  };
}

function set(element: Element, name: string, value: string | null): void {
  if (value === null || value === "") {
    element.removeAttribute(name);
  } else if (element.getAttribute(name) !== value) {
    element.setAttribute(name, value);
  }
}

/** by: pixels of the screen */
export function moveElement(snapshot: Snapshot, by: Point, precision: Precision): void {
  const { element, attributes, matrix, parent } = snapshot;

  const vector = (m: Matrix): Point => apply({ ...(invert(m) as Matrix), e: 0, f: 0 }, by);

  if (!hasOwnCoordinates(element) || isTiedToCoordinates(element)) {
    const decimals = precisionFor(unitsPerPx(parent), precision);

    set(element, "transform", translateText(attributes.transform || "", vector(parent), decimals));

    return;
  }

  const decimals = precisionFor(unitsPerPx(matrix), precision);

  const delta = vector(matrix);

  moveCoordinates(element, attributes, delta, decimals);
}

function moveCoordinates(element: Element, attributes: Attributes, delta: Point, decimals: number): void {
  const { localName } = element;

  // rounded once: all points move by exactly the same distance and the shape can't change
  const step = { x: Number(formatNumber(delta.x, decimals)), y: Number(formatNumber(delta.y, decimals)) };

  const plus = (text: string | undefined, value: number): string =>
    formatNumber((Number.parseFloat(text || "0") || 0) + value, 8);

  if (localName === "path") {
    const moved = toAbsolute(parsePath(attributes.d || "")).map((s): Absolute => {
      const to = add(s.to, step);

      return s.type === "C" ? { ...s, c1: add(s.c1, step), c2: add(s.c2, step), to } : { ...s, to };
    });

    set(element, "d", writePath(moved, 8).d);

    return;
  }

  if (localName === "polyline" || localName === "polygon") {
    let i = 0;

    // separators written by the user stay
    set(
      element,
      "points",
      (attributes.points || "").replace(
        /[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g,
        (n, offset: number, all: string) => {
          const value = plus(n, i++ % 2 === 0 ? step.x : step.y);

          // "1-2": the minus was also a separator
          const glued = offset > 0 && /[\d.]/.test(all[offset - 1]) && !value.startsWith("-");

          return (glued ? " " : "") + value;
        },
      ),
    );

    return;
  }

  for (const [x, y] of POSITIONS[localName] || []) {
    if (step.x !== 0 || attributes[x] !== undefined) {
      element.setAttribute(x, plus(attributes[x], step.x));
    }

    if (step.y !== 0 || attributes[y] !== undefined) {
      element.setAttribute(y, plus(attributes[y], step.y));
    }
  }
}

export type LineEnd = 1 | 2;

/** Ends of a <line> on the screen. null: another element, or its numbers have units or are animated */
export function lineEnds(element: SVGGraphicsElement): [Point, Point] | null {
  const matrix = element.localName === "line" && hasOwnCoordinates(element) ? screenMatrix(element) : null;

  const end = (n: LineEnd): Point => ({
    x: Number(element.getAttribute(`x${n}`) || 0),
    y: Number(element.getAttribute(`y${n}`) || 0),
  });

  return matrix && [apply(matrix, end(1)), apply(matrix, end(2))];
}

/**
 * A line is two points, so its shape is changed by moving one of them. Scaling of its box would write a transform,
 * which also squashes the thickness and round ends.
 */
export function moveLineEnd({ element, matrix }: Snapshot, end: LineEnd, onScreen: Point, precision: Precision): void {
  const { x, y } = apply(invert(matrix) as Matrix, onScreen);

  const decimals = precisionFor(unitsPerPx(matrix), precision);

  element.setAttribute(`x${end}`, formatNumber(x, decimals));

  element.setAttribute(`y${end}`, formatNumber(y, decimals));
}

/** The shape which cuts the element stays where it is, so both have to be changed together, by a transform */
const isCut = (element: SVGElement): boolean =>
  ["clip-path", "mask"].some((name) => element.hasAttribute(name) || element.style.getPropertyValue(name) !== "");

/** Box in the numbers of the element itself, and the way from them to the screen. It turns together with the element */
export type OwnBox = { box: Rect; matrix: Matrix };

/** null: size of the element can't be changed by its numbers, only by a transform */
export function ownBox(element: SVGGraphicsElement): OwnBox | null {
  if (isCut(element) || !["rect", "circle", "ellipse"].includes(element.localName) || !hasOwnCoordinates(element)) {
    return null;
  }

  const matrix = screenMatrix(element);

  const { x, y, width, height } = element.getBBox();

  return matrix && { box: { x, y, width, height }, matrix };
}

/**
 * New size of a rectangle or an oval written to its own numbers, thickness of the line and round corners stay.
 * scaled: made by scaleFromHandle() from the same box. A circle with two different radii becomes an ellipse, so the
 * element can be another one than before.
 */
export function resizeElement(
  { element, matrix, attributes }: Snapshot,
  box: Rect,
  scaled: Matrix,
  precision: Precision,
): SVGGraphicsElement {
  const decimals = precisionFor(unitsPerPx(matrix), precision);

  const smallest = 10 ** -decimals;

  const [a, b] = [
    apply(scaled, { x: box.x, y: box.y }),
    apply(scaled, { x: box.x + box.width, y: box.y + box.height }),
  ];

  // dragged through the opposite side: the other corner is the first one now
  const [x, y] = [Math.min(a.x, b.x), Math.min(a.y, b.y)];

  const [width, height] = [Math.abs(b.x - a.x), Math.abs(b.y - a.y)];

  const write = (target: Element, changed: boolean, values: Record<string, number>): void => {
    // a side which wasn't touched keeps its text, also when it was touched a moment ago and came back
    Object.entries(values).forEach(([name, value]) =>
      set(target, name, changed ? formatNumber(value, decimals) : (attributes[name] ?? null)),
    );
  };

  const [wider, higher] = [!near(scaled.a, 1), !near(scaled.d, 1)];

  if (element.localName === "rect") {
    write(element, wider, { x, width: Math.max(smallest, width) });

    write(element, higher, { y, height: Math.max(smallest, height) });

    return element;
  }

  const [rx, ry] = [Math.max(smallest, width / 2), Math.max(smallest, height / 2)];

  const centre = { cx: x + width / 2, cy: y + height / 2 };

  if (element.localName === "circle" && near(Math.abs(scaled.a), Math.abs(scaled.d))) {
    write(element, wider || higher, { ...centre, r: rx });

    return element;
  }

  const oval = element.localName === "circle" ? toEllipse(element) : element;

  // changed to an ellipse now or by an earlier step of the gesture: it had no radii to go back to
  const wasCircle = attributes.r !== undefined;

  write(oval, wider || wasCircle, { cx: centre.cx, rx });

  write(oval, higher || wasCircle, { cy: centre.cy, ry });

  return oval;
}

/** The same circle described with two radii, in the same place of the tree */
function toEllipse(circle: SVGGraphicsElement): SVGGraphicsElement {
  const ellipse = document.createElementNS("http://www.w3.org/2000/svg", "ellipse");

  for (const { name, value, namespaceURI } of [...circle.attributes]) {
    if (name !== "r") {
      ellipse.setAttributeNS(namespaceURI, name, value);
    }
  }

  ellipse.append(...circle.childNodes);

  circle.replaceWith(ellipse);

  return ellipse;
}

/** The same picture in every direction: nothing in it shows that it was turned by 180 degrees or flipped */
function isPlain(element: SVGElement): boolean {
  const { fill, stroke, strokeDasharray } = getComputedStyle(element);

  return !/url\(/.test(`${fill} ${stroke}`) && (strokeDasharray === "none" || strokeDasharray === "");
}

/** Lines at right angles and of the same scale: thickness of a line is the same in every direction */
function isSimilar(m: Matrix): boolean {
  const size = Math.hypot(m.a, m.b);

  return near(Math.hypot(m.c, m.d), size, 1e-6 * size) && near(m.a * m.c + m.b * m.d, 0, 1e-6 * size * size);
}

/** New points of a path, line or polygon */
function changePoints({ element, attributes, matrix }: Snapshot, own: Matrix, precision: Precision): void {
  const decimals = precisionFor(unitsPerPx(matrix), precision);

  const text = ({ x, y }: Point, separator: string): string =>
    `${formatNumber(x, decimals)}${separator}${formatNumber(y, decimals)}`;

  if (element.localName === "path") {
    set(element, "d", writePath(transformSegments(toAbsolute(parsePath(attributes.d || "")), own), decimals).d);
  } else if (element.localName === "line") {
    for (const n of [1, 2]) {
      const { x, y } = apply(own, {
        x: Number(attributes[`x${n}`] || 0),
        y: Number(attributes[`y${n}`] || 0),
      });

      element.setAttribute(`x${n}`, formatNumber(x, decimals));

      element.setAttribute(`y${n}`, formatNumber(y, decimals));
    }
  } else {
    set(
      element,
      "points",
      parsePoints(attributes.points || "")
        .map((p) => text(apply(own, p), ","))
        .join(" "),
    );
  }
}

/**
 * A rectangle, oval or text in a new place and at a new angle: numbers of the place and one rotate() around its own
 * middle. null: it can't be said this way. By 90 degrees a rectangle needs only other numbers.
 */
function placeTurned(snapshot: Snapshot, inParent: Matrix, precision: Precision): boolean {
  const { element, attributes, box, matrix } = snapshot;

  const size = Math.hypot(inParent.a, inParent.b);

  const flipped = inParent.a * inParent.d - inParent.b * inParent.c < 0;

  const isText = element.localName === "text";

  const plain = isPlain(element);

  if (!isSimilar(inParent) || !near(size, 1, 1e-4) || (flipped && (isText || !plain))) {
    return false;
  }

  const decimals = precisionFor(unitsPerPx(matrix), precision);

  const text = (n: number): string => formatNumber(n, decimals);

  let angle = (Math.atan2(inParent.b, inParent.a) * 180) / Math.PI;

  const middle = isText
    ? { x: Number(attributes.x || 0), y: Number(attributes.y || 0) }
    : { x: box.x + box.width / 2, y: box.y + box.height / 2 };

  const at = apply(inParent, middle);

  const quarters = Math.round(angle / 90);

  const straight = near(angle, quarters * 90, 1e-3);

  const swapped = !isText && plain && straight && quarters % 2 !== 0;

  // two sides of a rectangle look the same, so half a turn is no turn
  if (!isText && plain && (straight || element.localName === "circle")) {
    angle = 0;
  } else if (!isText && plain && Math.abs(angle) > 90) {
    angle -= Math.sign(angle) * 180;
  }

  const [width, height] = swapped ? [box.height, box.width] : [box.width, box.height];

  // what is not changed keeps its text
  const write = (name: string, value: number): void =>
    set(
      element,
      name,
      near(value, Number(attributes[name] ?? NaN), 0.5 * 10 ** -decimals) ? attributes[name] : text(value),
    );

  if (isText) {
    write("x", at.x);

    write("y", at.y);
  } else if (element.localName === "rect") {
    write("x", at.x - width / 2);

    write("y", at.y - height / 2);

    write("width", width);

    write("height", height);

    // round corners given for both directions are turned too
    const both = swapped && attributes.rx !== undefined && attributes.ry !== undefined;

    set(element, "rx", (both ? attributes.ry : attributes.rx) ?? null);

    set(element, "ry", (both ? attributes.rx : attributes.ry) ?? null);
  } else {
    write("cx", at.x);

    write("cy", at.y);

    if (element.localName === "ellipse") {
      write("rx", width / 2);

      write("ry", height / 2);
    }
  }

  set(
    element,
    "transform",
    near(angle, 0, 5e-4) ? null : `rotate(${formatNumber(angle, 3)} ${text(at.x)} ${text(at.y)})`,
  );

  return true;
}

/**
 * Any change on the screen (scaling, turning, flipping), written in the simplest way possible for the element.
 * Always from the snapshot, so steps of one gesture don't add up. Returned element can be another one, see
 * resizeElement().
 */
export function changeElement(snapshot: Snapshot, onScreen: Matrix, precision: Precision): SVGGraphicsElement {
  const { element, attributes, matrix, parent, box } = snapshot;

  const { localName } = element;

  if (!isCut(element) && hasOwnCoordinates(element) && isSimilar(matrix)) {
    const own = multiply(multiply(invert(matrix) as Matrix, onScreen), matrix);

    const upright = near(own.b, 0) && near(own.c, 0);

    // colors with their own direction or place have to go together with the shape
    const painted = !isPlain(element) && (isTiedToCoordinates(element) || !upright || own.a < 0 || own.d < 0);

    const dashesOnly = !/url\(/.test(`${getComputedStyle(element).fill} ${getComputedStyle(element).stroke}`);

    if (["path", "line", "polyline", "polygon"].includes(localName)) {
      if (!painted || dashesOnly) {
        changePoints(snapshot, own, precision);

        return element;
      }
    } else if (localName !== "text" && upright && !painted) {
      const changed = resizeElement(snapshot, box, own, precision);

      set(changed, "transform", attributes.transform ?? null);

      return changed;
    }

    if (
      ["rect", "circle", "ellipse", "text"].includes(localName) &&
      !isTiedToCoordinates(element) &&
      placeTurned(
        snapshot,
        multiply(
          multiply(multiply(invert(parent) as Matrix, onScreen), parent),
          parseTransform(attributes.transform || ""),
        ),
        precision,
      )
    ) {
      return element;
    }

    // numbers could be changed by the previous step of the gesture
    GEOMETRY[localName as keyof typeof GEOMETRY]?.forEach((name) => set(element, name, attributes[name] ?? null));

    if (localName === "text") {
      ["x", "y"].forEach((name) => set(element, name, attributes[name] ?? null));
    }
  }

  transformElement(snapshot, onScreen, precision);

  return element;
}

/** Elements which are really changed: a simple group only holds others together, so it stays as it is */
export function partsOf(element: SVGGraphicsElement): SVGGraphicsElement[] {
  const simple =
    element.localName === "g" &&
    !isCut(element) &&
    !element.hasAttribute("filter") &&
    element.style.getPropertyValue("filter") === "" &&
    element.querySelector(":scope > animate, :scope > animateTransform, :scope > animateMotion") === null;

  const children = [...element.children].filter((e) => e instanceof SVGGraphicsElement && e.localName !== "defs");

  return simple && children.length > 0 ? (children as SVGGraphicsElement[]).flatMap(partsOf) : [element];
}

/** Any matrix on the screen, written to the transform attribute */
export function transformElement(
  { element, attributes, parent }: Snapshot,
  onScreen: Matrix,
  precision: Precision,
): void {
  const own = parseTransform(attributes.transform || "");

  const inParent = multiply(multiply(invert(parent) as Matrix, onScreen), parent);

  const decimals = precisionFor(unitsPerPx(parent), { ...precision, max: precision.max + 1 });

  set(element, "transform", formatMatrix(multiply(inParent, own), decimals));
}

/** Area taken on the screen, also for rotated elements. null: nothing is drawn */
export function screenBox(element: SVGGraphicsElement): Rect | null {
  const matrix = screenMatrix(element);

  if (matrix === null) {
    return null;
  }

  const { x, y, width, height } = element.getBBox();

  return boxOf(
    [
      { x, y },
      { x: x + width, y },
      { x: x + width, y: y + height },
      { x, y: y + height },
    ].map((p) => apply(matrix, p)),
  );
}

/** Primitive -> path in the same place, other attributes, children and position in the tree stay */
export function replaceWithPath(element: SVGElement): SVGPathElement | null {
  const { localName } = element;

  if (!isPrimitive(localName)) {
    return null;
  }

  const d = toPathData(localName, attributesOf(element));

  if (d === null) {
    return null;
  }

  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");

  path.setAttribute("d", d);

  for (const { name, value, namespaceURI } of [...element.attributes]) {
    if (!GEOMETRY[localName].includes(name)) {
      path.setAttributeNS(namespaceURI, name, value);
    }
  }

  path.append(...element.childNodes);

  element.replaceWith(path);

  return path;
}

/** One-way: numbers of the path get the transform, the attribute disappears. Primitives become paths first */
export function applyTransform(element: SVGElement, precision: Precision): SVGElement {
  const text = element.getAttribute("transform");

  const path = element.localName === "path" ? element : replaceWithPath(element);

  if (!text || !path) {
    return path || element;
  }

  const matrix = parseTransform(text);

  const segments = transformSegments(toAbsolute(parsePath(path.getAttribute("d") || "")), matrix);

  // thickness of the line was scaled together with the shape
  const size = Math.sqrt(Math.abs(matrix.a * matrix.d - matrix.b * matrix.c));

  const width = path.getAttribute("stroke-width");

  if (width !== null && !near(size, 1) && /^[\d.]+$/.test(width)) {
    path.setAttribute("stroke-width", formatNumber(Number(width) * size, 3));
  }

  path.removeAttribute("transform");

  path.setAttribute("d", writePath(segments, precision.max).d);

  return path;
}
