/**
 * Primitives: line, polyline, polygon, rect, circle, ellipse as plain data, drawing them by dragging and turning them
 * into paths. Pure, elements are described by name and attributes.
 */
import { formatNumber, type Point } from "./geometry.lib.ts";

export type Primitive = "line" | "polyline" | "polygon" | "rect" | "circle" | "ellipse";

export type Attributes = Record<string, string>;

export const PRIMITIVES: Primitive[] = ["line", "polyline", "polygon", "rect", "circle", "ellipse"];

export const isPrimitive = (name: string): name is Primitive => (PRIMITIVES as string[]).includes(name);

const number = (attributes: Attributes, name: string): number => Number.parseFloat(attributes[name] || "0") || 0;

export function parsePoints(text: string): Point[] {
  const n = (text.match(/[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g) || []).map(Number);

  // odd number of coordinates: the last one is ignored, as in browsers
  return Array.from({ length: Math.floor(n.length / 2) }, (_, i) => ({ x: n[i * 2], y: n[i * 2 + 1] }));
}

export type DragOptions = {
  constrain: boolean; // square, circle, line at 45 degrees
  centred: boolean; // from the middle
  decimals: number;
};

/** Attributes of a shape drawn by dragging from one point to the other */
export function shapeFromDrag(
  name: "rect" | "ellipse" | "line",
  from: Point,
  to: Point,
  options: DragOptions,
): Attributes {
  const { constrain, centred, decimals } = options;

  const text = (n: number): string => formatNumber(n, decimals);

  let dx = to.x - from.x;

  let dy = to.y - from.y;

  if (name === "line") {
    if (constrain) {
      const step = Math.PI / 4;

      const angle = Math.round(Math.atan2(dy, dx) / step) * step;

      const size = dx * Math.cos(angle) + dy * Math.sin(angle);

      dx = size * Math.cos(angle);

      dy = size * Math.sin(angle);
    }

    const start = centred ? { x: from.x - dx, y: from.y - dy } : from;

    return { x1: text(start.x), y1: text(start.y), x2: text(from.x + dx), y2: text(from.y + dy) };
  }

  if (constrain) {
    const size = Math.max(Math.abs(dx), Math.abs(dy));

    dx = size * (dx < 0 ? -1 : 1);

    dy = size * (dy < 0 ? -1 : 1);
  }

  const a = centred ? { x: from.x - dx, y: from.y - dy } : from;

  const b = { x: from.x + dx, y: from.y + dy };

  const x = Math.min(a.x, b.x);

  const y = Math.min(a.y, b.y);

  const width = Math.abs(b.x - a.x);

  const height = Math.abs(b.y - a.y);

  return name === "rect"
    ? { x: text(x), y: text(y), width: text(width), height: text(height) }
    : { cx: text(x + width / 2), cy: text(y + height / 2), rx: text(width / 2), ry: text(height / 2) };
}

/** d of a path which looks exactly the same. null: there is nothing to draw */
export function toPathData(name: Primitive, attributes: Attributes, decimals = 6): string | null {
  const n = (key: string): number => number(attributes, key);

  const text = (...list: number[]): string => list.map((v) => formatNumber(v, decimals)).join(" ");

  switch (name) {
    case "line":
      return `M${text(n("x1"), n("y1"))} L${text(n("x2"), n("y2"))}`;
    case "polyline":
    case "polygon": {
      const points = parsePoints(attributes.points || "");

      if (points.length < 2) {
        return null;
      }

      return `M${points.map((p) => text(p.x, p.y)).join(" L")}${name === "polygon" ? " Z" : ""}`;
    }
    case "circle":
    case "ellipse": {
      const rx = name === "circle" ? n("r") : n("rx") || n("ry");

      const ry = name === "circle" ? n("r") : n("ry") || n("rx");

      if (rx <= 0 || ry <= 0) {
        return null;
      }

      const [x, y] = [n("cx"), n("cy")];

      const arc = `A${text(rx, ry)} 0 0 1`;

      // four arcs: anchors in the places where one expects them
      return `M${text(x + rx, y)} ${arc} ${text(x, y + ry)} ${arc} ${text(x - rx, y)} ${arc} ${text(x, y - ry)} ${arc} ${text(x + rx, y)} Z`;
    }
    case "rect": {
      const [x, y, width, height] = ["x", "y", "width", "height"].map(n);

      if (width <= 0 || height <= 0) {
        return null;
      }

      // one radius given: the other is the same. Never bigger than a half of the side
      const given = (key: string): number | null => (/^\s*\d/.test(attributes[key] || "") ? n(key) : null);

      const rx = Math.min(given("rx") ?? given("ry") ?? 0, width / 2);

      const ry = Math.min(given("ry") ?? given("rx") ?? 0, height / 2);

      const right = x + width;

      const bottom = y + height;

      if (rx === 0 || ry === 0) {
        return `M${text(x, y)} H${text(right)} V${text(bottom)} H${text(x)} Z`;
      }

      const arc = `A${text(rx, ry)} 0 0 1`;

      return [
        `M${text(x + rx, y)}`,
        `H${text(right - rx)}`,
        `${arc} ${text(right, y + ry)}`,
        `V${text(bottom - ry)}`,
        `${arc} ${text(right - rx, bottom)}`,
        `H${text(x + rx)}`,
        `${arc} ${text(x, bottom - ry)}`,
        `V${text(y + ry)}`,
        `${arc} ${text(x + rx, y)}`,
        "Z",
      ].join(" ");
    }
  }
}

/** Attributes describing geometry of a primitive, they disappear when it becomes a path */
export const GEOMETRY: Record<Primitive, string[]> = {
  line: ["x1", "y1", "x2", "y2"],
  polyline: ["points"],
  polygon: ["points"],
  rect: ["x", "y", "width", "height", "rx", "ry"],
  circle: ["cx", "cy", "r"],
  ellipse: ["cx", "cy", "rx", "ry"],
};
