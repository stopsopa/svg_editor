/**
 * Pure maths shared by all tools: points, matrices, cubic curves, boxes, number formatting.
 *
 * Library only (no page of its own), shown working in bezier.html and pathops.html.
 * No DOM here, everything runs in node. Matrices have the shape of DOMMatrix / SVGMatrix ({a, b, c, d, e, f}),
 * so what the browser returns can be passed directly.
 */
export type Point = { x: number; y: number };

export type Matrix = { a: number; b: number; c: number; d: number; e: number; f: number };

export type Rect = { x: number; y: number; width: number; height: number };

export type Cubic = [Point, Point, Point, Point];

export const identity: Matrix = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };

export const add = (p: Point, q: Point): Point => ({ x: p.x + q.x, y: p.y + q.y });

export const subtract = (p: Point, q: Point): Point => ({ x: p.x - q.x, y: p.y - q.y });

export const scale = (p: Point, k: number): Point => ({ x: p.x * k, y: p.y * k });

export const lerp = (p: Point, q: Point, t: number): Point => ({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t });

export const length = (p: Point): number => Math.hypot(p.x, p.y);

export const distance = (p: Point, q: Point): number => Math.hypot(p.x - q.x, p.y - q.y);

export function apply(m: Matrix, p: Point): Point {
  return { x: m.a * p.x + m.c * p.y + m.e, y: m.b * p.x + m.d * p.y + m.f };
}

/** multiply(m1, m2): m2 is applied first, the same order as in transform="m1 m2" */
export function multiply(m1: Matrix, m2: Matrix): Matrix {
  return {
    a: m1.a * m2.a + m1.c * m2.b,
    b: m1.b * m2.a + m1.d * m2.b,
    c: m1.a * m2.c + m1.c * m2.d,
    d: m1.b * m2.c + m1.d * m2.d,
    e: m1.a * m2.e + m1.c * m2.f + m1.e,
    f: m1.b * m2.e + m1.d * m2.f + m1.f,
  };
}

/** null when the matrix squashes the plane to a line or a point (scale(0)) and there is no way back */
export function invert(m: Matrix): Matrix | null {
  const det = m.a * m.d - m.b * m.c;

  // relative to the size of the matrix: a small icon in a big viewBox is not a degenerated one
  const size = Math.max(Math.abs(m.a), Math.abs(m.b), Math.abs(m.c), Math.abs(m.d));

  if (!Number.isFinite(det) || Math.abs(det) <= size * size * 1e-12) {
    return null;
  }

  return {
    a: m.d / det,
    b: -m.b / det,
    c: -m.c / det,
    d: m.a / det,
    e: (m.c * m.f - m.d * m.e) / det,
    f: (m.b * m.e - m.a * m.f) / det,
  };
}

const NUMBER = /[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g;

export const translation = (x: number, y: number): Matrix => ({ ...identity, e: x, f: y });

export const scaling = (x: number, y = x): Matrix => ({ ...identity, a: x, d: y });

export function rotation(degrees: number, centre: Point = { x: 0, y: 0 }): Matrix {
  const angle = (degrees * Math.PI) / 180;

  const cos = Math.cos(angle);

  const sin = Math.sin(angle);

  return multiply(
    multiply(translation(centre.x, centre.y), { a: cos, b: sin, c: -sin, d: cos, e: 0, f: 0 }),
    translation(-centre.x, -centre.y),
  );
}

/** value of the transform attribute -> matrix. Throws when it is not a valid list of transform functions */
export function parseTransform(value: string): Matrix {
  let matrix = identity;

  const rest = value.replace(/(\w+)\s*\(([^)]*)\)\s*,?/g, (_, name: string, args: string) => {
    const n = (args.match(NUMBER) || []).map(Number);

    const functions: Record<string, () => Matrix> = {
      translate: () => translation(n[0], n[1] ?? 0),
      scale: () => scaling(n[0], n[1] ?? n[0]),
      rotate: () => rotation(n[0], { x: n[1] ?? 0, y: n[2] ?? 0 }),
      skewX: () => ({ ...identity, c: Math.tan((n[0] * Math.PI) / 180) }),
      skewY: () => ({ ...identity, b: Math.tan((n[0] * Math.PI) / 180) }),
      matrix: () => ({ a: n[0], b: n[1], c: n[2], d: n[3], e: n[4], f: n[5] }),
    };

    if (!Object.hasOwn(functions, name) || n.length === 0 || (name === "matrix" && n.length !== 6)) {
      throw new Error(`transform: cannot understand "${name}(${args})"`);
    }

    matrix = multiply(matrix, functions[name]());

    return "";
  });

  if (rest.trim() !== "") {
    throw new Error(`transform: cannot understand "${rest.trim()}"`);
  }

  return matrix;
}

/** How many local units fit in one screen pixel, for the matrix local -> screen */
export function unitsPerPx(m: Matrix): number {
  const area = Math.abs(m.a * m.d - m.b * m.c);

  return area === 0 ? 1 : 1 / Math.sqrt(area);
}

/** Decimals needed to keep rounding below 1 / stepsPerPx of a screen pixel */
export function precisionFor(units: number, options: { stepsPerPx: number; max: number }): number {
  // toFixed: log10 of a power of ten can end up slightly above the integer
  const decimals = Math.ceil(Number(Math.log10(options.stepsPerPx / units).toFixed(9)));

  return Math.min(options.max, Math.max(0, decimals));
}

/** Rounds, without trailing zeros, "-0" and exponent notation */
export function formatNumber(value: number, decimals: number): string {
  if (!Number.isFinite(value)) {
    throw new Error(`formatNumber: not a finite number: ${value}`);
  }

  const text = value.toFixed(decimals);

  const short = text.includes(".") ? text.replace(/\.?0+$/, "") : text;

  return short === "-0" ? "0" : short;
}

/** Moves p so that the direction from origin is a multiple of the step, the length stays */
export function snapAngle(origin: Point, p: Point, stepDegrees: number): Point {
  const v = subtract(p, origin);

  const step = (stepDegrees * Math.PI) / 180;

  const angle = Math.round(Math.atan2(v.y, v.x) / step) * step;

  // projection on the snapped direction: the point stays as close to the mouse as possible
  const l = v.x * Math.cos(angle) + v.y * Math.sin(angle);

  return { x: origin.x + l * Math.cos(angle), y: origin.y + l * Math.sin(angle) };
}

export function cubicAt([p0, p1, p2, p3]: Cubic, t: number): Point {
  const u = 1 - t;

  return {
    x: u * u * u * p0.x + 3 * u * u * t * p1.x + 3 * u * t * t * p2.x + t * t * t * p3.x,
    y: u * u * u * p0.y + 3 * u * u * t * p1.y + 3 * u * t * t * p2.y + t * t * t * p3.y,
  };
}

/** de Casteljau: two curves which together look exactly like the original one */
export function splitCubic([p0, p1, p2, p3]: Cubic, t: number): [Cubic, Cubic] {
  const a = lerp(p0, p1, t);

  const b = lerp(p1, p2, t);

  const c = lerp(p2, p3, t);

  const ab = lerp(a, b, t);

  const bc = lerp(b, c, t);

  const middle = lerp(ab, bc, t);

  return [
    [p0, a, ab, middle],
    [middle, bc, c, p3],
  ];
}

export function nearestOnCubic(curve: Cubic, p: Point): { t: number; point: Point; distance: number } {
  const samples = 64;

  const distances = Array.from({ length: samples + 1 }, (_, i) => distance(cubicAt(curve, i / samples), p));

  let best = { t: 0, point: curve[0], distance: Infinity };

  // a curve can pass near the point several times, so every local minimum of the samples is refined
  distances.forEach((d, i) => {
    if (d > (distances[i - 1] ?? Infinity) || d > (distances[i + 1] ?? Infinity)) {
      return;
    }

    let low = Math.max(0, (i - 1) / samples);

    let high = Math.min(1, (i + 1) / samples);

    for (let k = 0; k < 40; k += 1) {
      const third = (high - low) / 3;

      if (distance(cubicAt(curve, low + third), p) < distance(cubicAt(curve, high - third), p)) {
        high -= third;
      } else {
        low += third;
      }
    }

    const t = (low + high) / 2;

    const point = cubicAt(curve, t);

    if (distance(point, p) < best.distance) {
      best = { t, point, distance: distance(point, p) };
    }
  });

  return best;
}

/** Parameters of the extremes of a curve in x and y, only those inside (0, 1) */
function extremes([p0, p1, p2, p3]: Cubic): number[] {
  const result: number[] = [];

  for (const axis of ["x", "y"] as const) {
    const a = -p0[axis] + 3 * p1[axis] - 3 * p2[axis] + p3[axis];

    const b = 2 * (p0[axis] - 2 * p1[axis] + p2[axis]);

    const c = p1[axis] - p0[axis];

    if (Math.abs(a) < 1e-12) {
      if (Math.abs(b) > 1e-12) {
        result.push(-c / b);
      }
    } else {
      const root = b * b - 4 * a * c;

      if (root >= 0) {
        result.push((-b + Math.sqrt(root)) / (2 * a), (-b - Math.sqrt(root)) / (2 * a));
      }
    }
  }

  return result.filter((t) => t > 0 && t < 1);
}

export function boxOf(points: Point[]): Rect | null {
  if (points.length === 0) {
    return null;
  }

  const xs = points.map((p) => p.x);

  const ys = points.map((p) => p.y);

  const x = Math.min(...xs);

  const y = Math.min(...ys);

  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
}

export function cubicBox(curve: Cubic): Rect {
  return boxOf([curve[0], curve[3], ...extremes(curve).map((t) => cubicAt(curve, t))]) as Rect;
}

export function unionBox(boxes: Rect[]): Rect | null {
  return boxOf(boxes.flatMap((b) => [b, { x: b.x + b.width, y: b.y + b.height }]));
}

/** Points of a polyline lying not further than tolerance from the curve, without the first point */
export function flattenCubic(curve: Cubic, tolerance: number, depth = 0): Point[] {
  const [p0, p1, p2, p3] = curve;

  // distance of control points from where they would be on a straight segment
  const flat = Math.max(distance(p1, lerp(p0, p3, 1 / 3)), distance(p2, lerp(p0, p3, 2 / 3)));

  if (flat <= tolerance || depth > 16) {
    return [p3];
  }

  const [left, right] = splitCubic(curve, 0.5);

  return [...flattenCubic(left, tolerance, depth + 1), ...flattenCubic(right, tolerance, depth + 1)];
}

export type Ellipse = { centre: Point; radius: Point; start: number; sweep: number };

/** Elliptical arc of the A command -> its ellipse and angles (implementation notes of the SVG spec, F.6) */
export function arcToEllipse(
  from: Point,
  radius: Point,
  rotationDegrees: number,
  large: boolean,
  sweep: boolean,
  to: Point,
): Ellipse | null {
  let rx = Math.abs(radius.x);

  let ry = Math.abs(radius.y);

  if (distance(from, to) === 0 || rx === 0 || ry === 0) {
    return null;
  }

  const phi = (rotationDegrees * Math.PI) / 180;

  const cos = Math.cos(phi);

  const sin = Math.sin(phi);

  const dx = (from.x - to.x) / 2;

  const dy = (from.y - to.y) / 2;

  const x1 = cos * dx + sin * dy;

  const y1 = -sin * dx + cos * dy;

  // radii too small to reach the end point are scaled up
  const lambda = (x1 * x1) / (rx * rx) + (y1 * y1) / (ry * ry);

  if (lambda > 1) {
    rx *= Math.sqrt(lambda);

    ry *= Math.sqrt(lambda);
  }

  const denominator = rx * rx * y1 * y1 + ry * ry * x1 * x1;

  const factor = Math.sqrt(Math.max(0, (rx * rx * ry * ry - denominator) / denominator)) * (large === sweep ? -1 : 1);

  const cx1 = (factor * rx * y1) / ry;

  const cy1 = (-factor * ry * x1) / rx;

  const start = Math.atan2((y1 - cy1) / ry, (x1 - cx1) / rx);

  let angle = Math.atan2((-y1 - cy1) / ry, (-x1 - cx1) / rx) - start;

  if (sweep && angle < 0) {
    angle += 2 * Math.PI;
  }

  if (!sweep && angle > 0) {
    angle -= 2 * Math.PI;
  }

  return {
    centre: { x: cos * cx1 - sin * cy1 + (from.x + to.x) / 2, y: sin * cx1 + cos * cy1 + (from.y + to.y) / 2 },
    radius: { x: rx, y: ry },
    start,
    sweep: angle,
  };
}

/** Point of the ellipse rotated by rotationDegrees */
export function ellipseAt({ centre, radius }: Ellipse, rotationDegrees: number, angle: number): Point {
  return apply(multiply(translation(centre.x, centre.y), rotation(rotationDegrees)), {
    x: radius.x * Math.cos(angle),
    y: radius.y * Math.sin(angle),
  });
}

/** Elliptical arc of the A command -> cubic curves, not more than 90 degrees each */
export function arcToCubics(
  from: Point,
  radius: Point,
  rotationDegrees: number,
  large: boolean,
  sweep: boolean,
  to: Point,
): Cubic[] {
  const ellipse = arcToEllipse(from, radius, rotationDegrees, large, sweep, to);

  if (ellipse === null) {
    return distance(from, to) === 0 ? [] : [[from, lerp(from, to, 1 / 3), lerp(from, to, 2 / 3), to]];
  }

  const matrix = multiply(translation(ellipse.centre.x, ellipse.centre.y), rotation(rotationDegrees));

  const { x: rx, y: ry } = ellipse.radius;

  const count = Math.max(1, Math.ceil(Math.abs(ellipse.sweep) / (Math.PI / 2) - 1e-5));

  const step = ellipse.sweep / count;

  const k = (4 / 3) * Math.tan(step / 4);

  const place = (x: number, y: number): Point => apply(matrix, { x: rx * x, y: ry * y });

  return Array.from({ length: count }, (_, i): Cubic => {
    const a = ellipse.start + i * step;

    const b = a + step;

    return [
      i === 0 ? from : place(Math.cos(a), Math.sin(a)),
      place(Math.cos(a) - k * Math.sin(a), Math.sin(a) + k * Math.cos(a)),
      place(Math.cos(b) + k * Math.sin(b), Math.sin(b) - k * Math.cos(b)),
      i === count - 1 ? to : place(Math.cos(b), Math.sin(b)),
    ];
  });
}
