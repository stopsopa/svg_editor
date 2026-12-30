/**
 * Pure geometry used by other modules of the svg editor: points, 2D affine matrices,
 * cubic bezier maths and number precision. Lib-only module (no page of its own):
 * it is shown working inside the case studies which use it (coords, bezier, pathops).
 *
 * Everything here is pure calculation: plain data in, plain data out, no DOM, no globals,
 * so it is tested with node --test (geometry.lib.test.ts), also with thousands of random cases.
 *
 * Only what the built modules need lives here (PLAN.md section 9: a lib grows when its first user needs it).
 *
 * Matrix convention is the one of SVG / DOMMatrix:
 *
 *   | a c e |      x' = a*x + c*y + e
 *   | b d f |      y' = b*x + d*y + f
 *   | 0 0 1 |
 *
 * multiply(m1, m2) = "apply m2 first, then m1", the same as nested SVG groups:
 * <g transform="M1"><g transform="M2"> gives multiply(M1, M2).
 */

export type Point = { x: number; y: number };

export type Matrix = { a: number; b: number; c: number; d: number; e: number; f: number };

export const identity: Matrix = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };

// below this determinant a matrix is treated as not invertible (zero scale, error E6 of coords)
const SINGULAR_EPSILON = 1e-12;

export function apply(m: Matrix, p: Point): Point {
  return { x: m.a * p.x + m.c * p.y + m.e, y: m.b * p.x + m.d * p.y + m.f };
}

/**
 * Applies only the linear part of the matrix (no translation) - for vectors / distances, not positions.
 */
export function applyToVector(m: Matrix, v: Point): Point {
  return { x: m.a * v.x + m.c * v.y, y: m.b * v.x + m.d * v.y };
}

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

export function determinant(m: Matrix): number {
  return m.a * m.d - m.b * m.c;
}

/**
 * Returns null when the matrix has no inverse (e.g. scale(0)) or contains not finite numbers.
 */
export function invert(m: Matrix): Matrix | null {
  const det = determinant(m);

  if (!Number.isFinite(det) || Math.abs(det) < SINGULAR_EPSILON) {
    return null;
  }

  const result: Matrix = {
    a: m.d / det,
    b: -m.b / det,
    c: -m.c / det,
    d: m.a / det,
    e: (m.c * m.f - m.d * m.e) / det,
    f: (m.b * m.e - m.a * m.f) / det,
  };

  if (Object.values(result).every(Number.isFinite)) {
    return result;
  }

  return null;
}

export function translate(tx: number, ty: number = 0): Matrix {
  return { a: 1, b: 0, c: 0, d: 1, e: tx, f: ty };
}

export function scale(sx: number, sy: number = sx): Matrix {
  return { a: sx, b: 0, c: 0, d: sy, e: 0, f: 0 };
}

/**
 * Rotation by angle in degrees, optionally around point (cx, cy) - as rotate() of SVG.
 */
export function rotate(degrees: number, cx: number = 0, cy: number = 0): Matrix {
  const radians = (degrees * Math.PI) / 180;

  const cos = Math.cos(radians);

  const sin = Math.sin(radians);

  const rotation: Matrix = { a: cos, b: sin, c: -sin, d: cos, e: 0, f: 0 };

  if (cx === 0 && cy === 0) {
    return rotation;
  }

  return multiply(multiply(translate(cx, cy), rotation), translate(-cx, -cy));
}

export function skewX(degrees: number): Matrix {
  return { a: 1, b: 0, c: Math.tan((degrees * Math.PI) / 180), d: 1, e: 0, f: 0 };
}

export function skewY(degrees: number): Matrix {
  return { a: 1, b: Math.tan((degrees * Math.PI) / 180), c: 0, d: 1, e: 0, f: 0 };
}

/**
 * Parses value of SVG "transform" attribute: list of translate / scale / rotate / skewX / skewY / matrix.
 * Throws on unknown function or wrong number of arguments.
 *
 *   parseTransform("translate(100,50) scale(2)")  ->  { a: 2, b: 0, c: 0, d: 2, e: 100, f: 50 }
 */
export function parseTransform(value: string): Matrix {
  let result = identity;

  const pattern = /([a-zA-Z]+)\s*\(([^)]*)\)/g;

  const rest = value.replace(pattern, "").replace(/[\s,]/g, "");

  if (rest !== "") {
    throw new Error(`geometry: cannot parse transform >${value}<, unexpected >${rest}<`);
  }

  for (const match of value.matchAll(pattern)) {
    const name = match[1];

    const args = match[2]
      .trim()
      .split(/[\s,]+/)
      .filter((part) => part !== "")
      .map(Number);

    if (args.some((arg) => Number.isNaN(arg))) {
      throw new Error(`geometry: cannot parse transform >${value}<, not a number in >${match[0]}<`);
    }

    let next: Matrix;

    if (name === "translate" && (args.length === 1 || args.length === 2)) {
      next = translate(args[0], args[1] ?? 0);
    } else if (name === "scale" && (args.length === 1 || args.length === 2)) {
      next = scale(args[0], args[1] ?? args[0]);
    } else if (name === "rotate" && (args.length === 1 || args.length === 3)) {
      next = rotate(args[0], args[1] ?? 0, args[2] ?? 0);
    } else if (name === "skewX" && args.length === 1) {
      next = skewX(args[0]);
    } else if (name === "skewY" && args.length === 1) {
      next = skewY(args[0]);
    } else if (name === "matrix" && args.length === 6) {
      next = { a: args[0], b: args[1], c: args[2], d: args[3], e: args[4], f: args[5] };
    } else {
      throw new Error(`geometry: cannot parse transform >${value}<, unknown or malformed >${match[0]}<`);
    }

    result = multiply(result, next);
  }

  return result;
}

export function distance(p1: Point, p2: Point): number {
  return Math.hypot(p2.x - p1.x, p2.y - p1.y);
}

export function lerp(p1: Point, p2: Point, t: number): Point {
  return { x: p1.x + (p2.x - p1.x) * t, y: p1.y + (p2.y - p1.y) * t };
}

/**
 * Angle of vector from "from" to "to", in degrees, range (-180, 180].
 */
export function angleDeg(from: Point, to: Point): number {
  return (Math.atan2(to.y - from.y, to.x - from.x) * 180) / Math.PI;
}

/**
 * Snaps point "to" so that the vector from "origin" has an angle being a multiple of stepDeg,
 * keeping its length. Used for shift+drag (in screen space, see coords error E5).
 */
export function snapAngle(origin: Point, to: Point, stepDeg: number): Point {
  const length = distance(origin, to);

  if (length === 0 || stepDeg <= 0) {
    return to;
  }

  const snapped = (Math.round(angleDeg(origin, to) / stepDeg) * stepDeg * Math.PI) / 180;

  return { x: origin.x + Math.cos(snapped) * length, y: origin.y + Math.sin(snapped) * length };
}

/**
 * How many local units of an element fit in one screen pixel, given its local -> screen matrix.
 * For not uniform scale the bigger value (coarser axis) is returned.
 */
export function unitsPerPx(localToScreen: Matrix): number {
  const sx = Math.hypot(localToScreen.a, localToScreen.b);

  const sy = Math.hypot(localToScreen.c, localToScreen.d);

  const smallest = Math.min(sx, sy);

  if (smallest === 0) {
    return Infinity;
  }

  return 1 / smallest;
}

/**
 * Number of decimals needed so that rounding step is at most 1/stepsPerPx of a screen pixel (PLAN.md 4.7).
 *
 *   precisionFor(1, { stepsPerPx: 10, max: 3 })     -> 1
 *   precisionFor(0.05, { stepsPerPx: 10, max: 3 })  -> 3
 */
export function precisionFor(units: number, options: { stepsPerPx: number; max: number }): number {
  if (!Number.isFinite(units) || units <= 0) {
    return options.max;
  }

  // the epsilon keeps exact powers of ten from being pushed up by float noise of log10
  const decimals = Math.ceil(Math.log10(options.stepsPerPx / units) - 1e-9);

  return Math.min(options.max, Math.max(0, decimals));
}

/**
 * Rounds to given decimals and prints the shortest form: no trailing zeros, never "-0", never exponent.
 */
export function formatNumber(value: number, decimals: number): string {
  if (!Number.isFinite(value)) {
    throw new Error(`geometry: cannot format not finite number >${value}<`);
  }

  const fixed = value.toFixed(Math.min(20, Math.max(0, decimals)));

  let text = fixed.includes(".") ? fixed.replace(/0+$/, "").replace(/\.$/, "") : fixed;

  if (text === "-0") {
    text = "0";
  }

  return text;
}

export function roundTo(value: number, decimals: number): number {
  return Number(formatNumber(value, decimals));
}

export type Cubic = [Point, Point, Point, Point];

/**
 * Point of cubic bezier at parameter t (0..1).
 */
export function cubicAt(curve: Cubic, t: number): Point {
  const u = 1 - t;

  const [p0, p1, p2, p3] = curve;

  return {
    x: u * u * u * p0.x + 3 * u * u * t * p1.x + 3 * u * t * t * p2.x + t * t * t * p3.x,
    y: u * u * u * p0.y + 3 * u * u * t * p1.y + 3 * u * t * t * p2.y + t * t * t * p3.y,
  };
}

/**
 * Splits cubic bezier at t into two cubics drawing exactly the same shape (de Casteljau).
 */
export function splitCubic(curve: Cubic, t: number): [Cubic, Cubic] {
  const [p0, p1, p2, p3] = curve;

  const p01 = lerp(p0, p1, t);

  const p12 = lerp(p1, p2, t);

  const p23 = lerp(p2, p3, t);

  const p012 = lerp(p01, p12, t);

  const p123 = lerp(p12, p23, t);

  const middle = lerp(p012, p123, t);

  return [
    [p0, p01, p012, middle],
    [middle, p123, p23, p3],
  ];
}

/**
 * Nearest point of a cubic to given point: coarse sampling followed by refinement.
 * Returns parameter t, the point and the distance.
 */
export function nearestOnCubic(curve: Cubic, target: Point, samples: number = 50): { t: number; point: Point; distance: number } {
  let bestT = 0;

  let bestDistance = Infinity;

  for (let i = 0; i <= samples; i += 1) {
    const t = i / samples;

    const d = distance(cubicAt(curve, t), target);

    if (d < bestDistance) {
      bestDistance = d;

      bestT = t;
    }
  }

  let step = 1 / samples;

  for (let i = 0; i < 25; i += 1) {
    step /= 2;

    for (const candidate of [bestT - step, bestT + step]) {
      const t = Math.min(1, Math.max(0, candidate));

      const d = distance(cubicAt(curve, t), target);

      if (d < bestDistance) {
        bestDistance = d;

        bestT = t;
      }
    }
  }

  return { t: bestT, point: cubicAt(curve, bestT), distance: bestDistance };
}

/**
 * Nearest point of straight segment a-b to given point.
 */
export function nearestOnSegment(a: Point, b: Point, target: Point): { t: number; point: Point; distance: number } {
  const dx = b.x - a.x;

  const dy = b.y - a.y;

  const lengthSquared = dx * dx + dy * dy;

  const raw = lengthSquared === 0 ? 0 : ((target.x - a.x) * dx + (target.y - a.y) * dy) / lengthSquared;

  const t = Math.min(1, Math.max(0, raw));

  const point = lerp(a, b, t);

  return { t, point, distance: distance(point, target) };
}
