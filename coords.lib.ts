/**
 * Conversion between coordinates written in the file (local) and pixels on the screen.
 *
 * Every shape lives in two worlds: its numbers are in local units, but transforms of all parent groups, viewBox and
 * zoom of the editor decide where it is visible. The browser knows the whole chain and gives it as getScreenCTM().
 * Every tool which draws a handle or reads the mouse goes through this file, see coords.html for what happens if not.
 *
 * "screen" means client coordinates, the same as event.clientX / clientY and getBoundingClientRect().
 */
import { apply, invert, snapAngle, unitsPerPx, type Matrix, type Point } from "./geometry.lib.ts";

/** local -> screen, null when the element is not rendered or squashed to nothing (scale(0)) */
export function screenMatrix(element: SVGGraphicsElement): Matrix | null {
  // getScreenCTM gives a matrix also for elements inside <defs>, display: none... which are nowhere on the screen
  if (!element.isConnected || element.getClientRects().length === 0) {
    return null;
  }

  const matrix = element.getScreenCTM();

  return matrix !== null && invert(matrix) !== null ? matrix : null;
}

export function isEditableOnCanvas(element: SVGGraphicsElement): boolean {
  return screenMatrix(element) !== null;
}

export function localToScreen(element: SVGGraphicsElement, p: Point): Point | null {
  const matrix = screenMatrix(element);

  return matrix && apply(matrix, p);
}

export function screenToLocal(element: SVGGraphicsElement, p: Point): Point | null {
  const matrix = screenMatrix(element);

  const inverse = matrix && invert(matrix);

  return inverse && apply(inverse, p);
}

/** How many units of the element fit in one screen pixel, for precisionFor() */
export function localUnitsPerPx(element: SVGGraphicsElement): number {
  const matrix = screenMatrix(element);

  return matrix ? unitsPerPx(matrix) : 1;
}

/**
 * Snapping of an angle as the user sees it: done on the screen, then converted.
 * Multiples of 45 degrees in a skewed or unevenly scaled group are other angles on the screen.
 */
export function snapOnScreen(
  element: SVGGraphicsElement,
  origin: Point,
  screenPoint: Point,
  stepDegrees: number,
): Point | null {
  const from = localToScreen(element, origin);

  return from && screenToLocal(element, snapAngle(from, screenPoint, stepDegrees));
}
