/**
 * Conversion between the two worlds every svg shape lives in (PLAN.md section 4.4):
 *   - local coordinates : numbers written in the file (d="M10 10 ..."), the only thing the editor may change
 *   - screen coordinates: where the user sees the shape and where the mouse is (client pixels of the viewport)
 *
 * Between them stands the whole chain: viewBox, preserveAspectRatio, zoom, transform of every parent group
 * and own transform of the element. The browser already knows that chain (it needs it to draw)
 * and gives it as element.getScreenCTM(). This lib never computes the chain itself: it takes that matrix,
 * and everything else is plain matrix maths from geometry.lib.ts.
 *
 * Built before bezier: every tool which draws handles or reads the mouse goes through here.
 *
 * Errors this lib exists to prevent (each demonstrated and measured on coords.html):
 *   E1 handles in the wrong place      E5 wrong snap angle
 *   E2 drag by the wrong distance      E6 zero scale (no inverse -> NaN written to the file)
 *   E3 drag in the wrong direction     E7 float noise written to the file
 *   E4 hit test never matches          E8 element not rendered (no screen position)
 *
 * Two layers:
 *   pure core  - functions taking a Matrix (local -> screen), tested in node (coords.lib.test.ts)
 *   controller - functions taking an SVG element, reading its matrix from the browser, tested by coords.e2e.ts
 *
 * Usage:
 *
 *   const screen = localToScreen(path, { x: 10, y: 10 });   // where to draw the anchor dot (client px)
 *   const local = screenToLocal(path, { x: event.clientX, y: event.clientY });   // what to write to "d"
 *   if (local === null) { ... element cannot be edited on canvas (E6 / E8), write nothing }
 */
import { apply, distance, formatNumber, invert, precisionFor, snapAngle, unitsPerPx } from "./geometry.lib.ts";
import type { Matrix, Point } from "./geometry.lib.ts";

export type PrecisionOptions = { stepsPerPx: number; max: number };

// ---------------------------------------------------------------------------------------------------------
// pure core
// ---------------------------------------------------------------------------------------------------------

/**
 * matrix: local -> screen. Returns null when the result is not a usable position.
 */
export function localToScreenPoint(matrix: Matrix, local: Point): Point | null {
  const result = apply(matrix, local);

  if (Number.isFinite(result.x) && Number.isFinite(result.y)) {
    return result;
  }

  return null;
}

/**
 * matrix: local -> screen. Returns null when the matrix has no inverse (E6).
 */
export function screenToLocalPoint(matrix: Matrix, screen: Point): Point | null {
  const inverse = invert(matrix);

  if (inverse === null) {
    return null;
  }

  const result = apply(inverse, screen);

  if (Number.isFinite(result.x) && Number.isFinite(result.y)) {
    return result;
  }

  return null;
}

/**
 * Index of the point (given in local coordinates) lying within tolerance - measured in SCREEN pixels -
 * of the screen position. The nearest one wins. -1 when nothing is hit (E4).
 */
export function hitTest(matrix: Matrix, localPoints: Point[], screen: Point, tolerancePx: number): number {
  let best = -1;

  let bestDistance = Infinity;

  for (const [index, local] of localPoints.entries()) {
    const position = localToScreenPoint(matrix, local);

    if (position !== null) {
      const d = distance(position, screen);

      if (d <= tolerancePx && d < bestDistance) {
        best = index;

        bestDistance = d;
      }
    }
  }

  return best;
}

/**
 * Angle snapping done where the user sees it: in screen space (E5).
 * origin is given in local coordinates (the other end of the segment), target in screen coordinates.
 * Returns the snapped position in local coordinates, or null when conversion is not possible.
 */
export function snapInScreen(matrix: Matrix, originLocal: Point, targetScreen: Point, stepDeg: number): Point | null {
  const originScreen = localToScreenPoint(matrix, originLocal);

  if (originScreen === null) {
    return null;
  }

  return screenToLocalPoint(matrix, snapAngle(originScreen, targetScreen, stepDeg));
}

/**
 * Number of decimals a value of this element should be written with (PLAN.md 4.7):
 * derived from how big one local unit is on screen, capped by options.max.
 */
export function precisionOf(matrix: Matrix, options: PrecisionOptions): number {
  return precisionFor(unitsPerPx(matrix), options);
}

/**
 * Formats a local coordinate for writing into the file: rounded to derived precision, no float noise (E7).
 */
export function formatLocal(matrix: Matrix, value: number, options: PrecisionOptions): string {
  return formatNumber(value, precisionOf(matrix, options));
}

// ---------------------------------------------------------------------------------------------------------
// controller (browser)
// ---------------------------------------------------------------------------------------------------------

// content of these elements is never drawn where it is defined
const NOT_RENDERED_CONTAINERS = "defs, clipPath, mask, pattern, symbol, marker, linearGradient, radialGradient, filter";

/**
 * Is the element drawn on the canvas at all? Content of <defs> and friends and anything with
 * display:none (own or of any parent) has no screen position (E8).
 */
export function isRendered(element: SVGGraphicsElement): boolean {
  if (!element.isConnected) {
    return false;
  }

  if (element.closest(NOT_RENDERED_CONTAINERS) !== null) {
    return false;
  }

  let current: Element | null = element;

  while (current !== null) {
    if (getComputedStyle(current).display === "none") {
      return false;
    }

    current = current.parentElement;
  }

  return true;
}

/**
 * The local -> screen matrix of the element, straight from the browser. null when there is none.
 */
export function screenMatrix(element: SVGGraphicsElement): Matrix | null {
  if (!isRendered(element)) {
    return null;
  }

  const ctm = element.getScreenCTM();

  if (ctm === null) {
    return null;
  }

  const matrix: Matrix = { a: ctm.a, b: ctm.b, c: ctm.c, d: ctm.d, e: ctm.e, f: ctm.f };

  if (Object.values(matrix).every(Number.isFinite)) {
    return matrix;
  }

  return null;
}

/**
 * Can points of this element be edited on the canvas? false for not rendered elements (E8)
 * and for elements whose matrix has no inverse, like scale(0) (E6).
 */
export function isEditableOnCanvas(element: SVGGraphicsElement): boolean {
  const matrix = screenMatrix(element);

  return matrix !== null && invert(matrix) !== null;
}

/**
 * Local point of the element -> client pixels. null = element has no usable screen position.
 */
export function localToScreen(element: SVGGraphicsElement, local: Point): Point | null {
  const matrix = screenMatrix(element);

  if (matrix === null || invert(matrix) === null) {
    return null;
  }

  return localToScreenPoint(matrix, local);
}

/**
 * Client pixels -> local point of the element. null = cannot be converted, caller writes nothing.
 */
export function screenToLocal(element: SVGGraphicsElement, screen: Point): Point | null {
  const matrix = screenMatrix(element);

  if (matrix === null) {
    return null;
  }

  return screenToLocalPoint(matrix, screen);
}
