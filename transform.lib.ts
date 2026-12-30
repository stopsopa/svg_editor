/**
 * Transform: moving, scaling, rotating and flipping whole objects (PLAN.md section 4, "Editing").
 *
 * Everything here is done "from the outside": the object keeps its own numbers, only its transform
 * attribute changes. That is why it works for any element, also for ones the editor has no tool for.
 * The change the user makes is seen on screen, in screen pixels, and is turned into the coordinates
 * of the parent of each object, so it lands where it was seen whatever groups the object is inside of.
 *
 * What goes wrong (gallery of transform.html):
 *   X1  an object inside of a rotated / scaled group moves in another direction or by another distance
 *       than the mouse
 *   X2  an object which already has a transform jumps: the new change is written behind the old one
 *       instead of in front of it
 *   X3  the transform attribute grows with every nudge: translate(1,0) translate(1,0) translate(1,0)...
 *   X4  several selected objects each scale around their own centre and lose their arrangement
 *   X5  a handle dragged through its opposite side gives NaN or an object which cannot be got back
 *   X6  "apply transform" changes the picture: arcs, relative commands, the width of the stroke
 *
 * Applying a transform into the coordinates is a one-way action (PLAN.md 4.13): the transform and the
 * original numbers are gone.
 *
 * Two layers:
 *   pure core  - a change given in screen space as the shortest readable transform text in parent space,
 *                merging with what is there, scale and angle from a drag, a matrix applied to path data
 *                and points. Tested in node (transform.lib.test.ts)
 *   controller - mountTransform(): the box with its handles in the overlay, dragging, nudging, flipping.
 *                Tested by transform.e2e.ts
 *
 * Usage:
 *
 *   const transform = mountTransform(canvas, overlay, { selected, select, pick, corners, commit, enabled, ...options });
 *   transform.nudge(1, 0);   transform.flip("horizontal");   transform.cancel();
 *   const reason = applyToCoordinates(element, decimals);
 */
import { screenMatrix, precisionOf } from "./coords.lib.ts";
import { apply, formatNumber, invert, multiply, parseTransform, rotate, scale, translate } from "./geometry.lib.ts";
import type { Matrix, Point } from "./geometry.lib.ts";
import { capturePointer, drawAnchor, drawLine, drawOutline } from "./overlay.lib.ts";
import type { Overlay } from "./overlay.lib.ts";
import { parsePath, toAbsolute } from "./pathdata.lib.ts";
import { boxOf } from "./selection.lib.ts";
import type { Box } from "./selection.lib.ts";

const EPS = 1e-9;

const near = (a: number, b: number): boolean => Math.abs(a - b) < EPS;

/**
 * The same change seen from inside of a parent: screenOp happens in screen pixels,
 * parent is the matrix parent -> screen. The result acts on the coordinates of the parent (X1).
 */
export function toParentSpace(parent: Matrix, screenOp: Matrix): Matrix | null {
  const back = invert(parent);

  return back === null ? null : multiply(multiply(back, screenOp), parent);
}

export function scaleAbout(pivot: Point, sx: number, sy: number): Matrix {
  return multiply(multiply(translate(pivot.x, pivot.y), scale(sx, sy)), translate(-pivot.x, -pivot.y));
}

/**
 * A matrix as the shortest text a person can read: translate, scale, rotate around a point, or, when it
 * is none of them, matrix(). "" for no change at all.
 * decimals: for positions. Scale factors and angles get more, they multiply.
 */
export function matrixToText(m: Matrix, decimals: number): string {
  const n = (value: number): string => formatNumber(value, decimals);

  const fine = (value: number): string => formatNumber(value, Math.max(decimals + 3, 5));

  const straight = near(m.b, 0) && near(m.c, 0);

  if (straight && near(m.a, 1) && near(m.d, 1)) {
    return n(m.e) === "0" && n(m.f) === "0" ? "" : `translate(${n(m.e)},${n(m.f)})`;
  }

  if (straight) {
    const factors = fine(m.a) === fine(m.d) ? fine(m.a) : `${fine(m.a)},${fine(m.d)}`;

    const move = n(m.e) === "0" && n(m.f) === "0" ? "" : `translate(${n(m.e)},${n(m.f)}) `;

    return `${move}scale(${factors})`;
  }

  // a pure rotation: turned by an angle around some point
  if (near(m.a, m.d) && near(m.b, -m.c) && near(m.a * m.a + m.b * m.b, 1)) {
    const degrees = (Math.atan2(m.b, m.a) * 180) / Math.PI;

    // the point which stays in place: (I - R) c = t
    const k = 2 - 2 * m.a;

    const cx = ((1 - m.a) * m.e - m.b * m.f) / k;

    const cy = (m.b * m.e + (1 - m.a) * m.f) / k;

    return n(cx) === "0" && n(cy) === "0" ? `rotate(${fine(degrees)})` : `rotate(${fine(degrees)} ${n(cx)} ${n(cy)})`;
  }

  return `matrix(${fine(m.a)} ${fine(m.b)} ${fine(m.c)} ${fine(m.d)} ${n(m.e)} ${n(m.f)})`;
}

/**
 * New value of a transform attribute: the change goes IN FRONT of what is there, because it happens
 * in the coordinates of the parent, after the object's own transform (X2).
 * A move in front of a move is added to it instead of piling up (X3). "" = no transform needed.
 */
export function prependTransform(existing: string, change: Matrix, decimals: number): string {
  const old = existing.trim();

  const pureMove = near(change.a, 1) && near(change.b, 0) && near(change.c, 0) && near(change.d, 1);

  const leading = /^translate\(\s*([^\s,)]+)(?:[\s,]+([^\s,)]+))?\s*\)\s*/.exec(old);

  if (pureMove && leading !== null) {
    const x = Number(leading[1]);

    const y = leading[2] === undefined ? 0 : Number(leading[2]);

    if (Number.isFinite(x) && Number.isFinite(y)) {
      const merged = matrixToText(translate(x + change.e, y + change.f), decimals);

      return `${merged} ${old.slice(leading[0].length)}`.trim();
    }
  }

  return `${matrixToText(change, decimals)} ${old}`.trim();
}

export type Handle = "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w";

export const handles: Handle[] = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];

/**
 * Where a handle sits on a box.
 */
export function handlePoint(box: Box, handle: Handle): Point {
  const x = handle.includes("w") ? box.left : handle.includes("e") ? box.right : (box.left + box.right) / 2;

  const y = handle.includes("n") ? box.top : handle.includes("s") ? box.bottom : (box.top + box.bottom) / 2;

  return { x, y };
}

const opposite: Record<Handle, Handle> = { nw: "se", n: "s", ne: "sw", e: "w", se: "nw", s: "n", sw: "ne", w: "e" };

/**
 * Scale factors and the fixed point for a handle dragged to "pointer".
 *   - the opposite handle stays in place; with fromCentre the centre of the box does
 *   - a side handle scales one direction only
 *   - proportional: both directions by the same factor (the bigger change wins)
 *   - dragging through the fixed point flips the object; a factor never becomes 0 or NaN (X5)
 */
export function scaleFromDrag(box: Box, handle: Handle, pointer: Point, options: { proportional?: boolean; fromCentre?: boolean } = {}): { sx: number; sy: number; pivot: Point } {
  const grabbed = handlePoint(box, handle);

  const pivot = options.fromCentre ? { x: (box.left + box.right) / 2, y: (box.top + box.bottom) / 2 } : handlePoint(box, opposite[handle]);

  const factor = (from: number, to: number, fixed: number): number => {
    const span = from - fixed;

    if (Math.abs(span) < 1e-6) {
      return 1;
    }

    const value = (to - fixed) / span;

    // never nothing: the smallest size is a hundredth, on the side the pointer is
    return Math.abs(value) < 0.01 ? (value < 0 ? -0.01 : 0.01) : value;
  };

  let sx = handle === "n" || handle === "s" ? 1 : factor(grabbed.x, pointer.x, pivot.x);

  let sy = handle === "e" || handle === "w" ? 1 : factor(grabbed.y, pointer.y, pivot.y);

  if (options.proportional) {
    if (handle === "n" || handle === "s") {
      sx = Math.abs(sy);
    } else if (handle === "e" || handle === "w") {
      sy = Math.abs(sx);
    } else {
      const size = Math.max(Math.abs(sx), Math.abs(sy));

      sx = (sx < 0 ? -1 : 1) * size;

      sy = (sy < 0 ? -1 : 1) * size;
    }
  }

  return { sx, sy, pivot };
}

/**
 * Angle in degrees the pointer went around the centre, from "start" to "pointer".
 * step: with a constraint, rounded to that many degrees.
 */
export function angleFromDrag(centre: Point, start: Point, pointer: Point, step: number | null = null): number {
  const from = Math.atan2(start.y - centre.y, start.x - centre.x);

  const to = Math.atan2(pointer.y - centre.y, pointer.x - centre.x);

  let degrees = ((to - from) * 180) / Math.PI;

  // the short way round
  if (degrees > 180) {
    degrees -= 360;
  } else if (degrees < -180) {
    degrees += 360;
  }

  return step === null ? degrees : Math.round(degrees / step) * step;
}

export type Applied = { ok: true; value: string } | { ok: false; reason: string };

/**
 * Path data with a matrix applied to every point: the result drawn without a transform is the same
 * picture as the original with it. Written as absolute M L C Q Z (H and V become L: after a rotation
 * they are no longer horizontal). A path with arcs is refused: an arc under a general matrix is not
 * an arc of the same kind any more (X6).
 */
export function applyMatrixToPath(d: string, m: Matrix, decimals: number): Applied {
  let segments;

  try {
    segments = toAbsolute(parsePath(d));
  } catch (error) {
    return { ok: false, reason: `its path data cannot be read: ${(error as Error).message}` };
  }

  if (segments.some((segment) => segment.type === "A")) {
    return { ok: false, reason: "the path has arcs: convert them to curves first" };
  }

  const p = (point: Point): string => {
    const moved = apply(m, point);

    return `${formatNumber(moved.x, decimals)} ${formatNumber(moved.y, decimals)}`;
  };

  const parts = segments.map((segment) => {
    if (segment.type === "M" || segment.type === "L") {
      return `${segment.type}${p(segment.to)}`;
    }

    if (segment.type === "C") {
      return `C${p(segment.c1)} ${p(segment.c2)} ${p(segment.to)}`;
    }

    if (segment.type === "Q") {
      return `Q${p(segment.c)} ${p(segment.to)}`;
    }

    return "Z";
  });

  return { ok: true, value: parts.join(" ") };
}

/**
 * The points attribute of a polyline / polygon with a matrix applied.
 */
export function applyMatrixToPoints(points: Point[], m: Matrix, decimals: number): string {
  return points
    .map((point) => {
      const moved = apply(m, point);

      return `${formatNumber(moved.x, decimals)},${formatNumber(moved.y, decimals)}`;
    })
    .join(" ");
}

/**
 * How much a matrix makes things bigger, as one number (for the width of a stroke). null when it
 * stretches differently in different directions: then no single width gives the same stroke.
 */
export function uniformScale(m: Matrix): number | null {
  const sx = Math.hypot(m.a, m.b);

  const sy = Math.hypot(m.c, m.d);

  const straight = Math.abs(m.a * m.c + m.b * m.d) < 1e-6;

  return straight && Math.abs(sx - sy) < 1e-6 ? sx : null;
}

// ---- controller -----------------------------------------------------------------------------------------

/**
 * Writes the transform of an element into its coordinates and removes the attribute.
 * Done for path (without arcs), line, polyline and polygon; other elements are refused with the reason.
 * Returns "" when done.
 */
export function applyToCoordinates(element: Element, decimals: number): string {
  const text = element.getAttribute("transform") || "";

  if (text.trim() === "") {
    return "it has no transform";
  }

  let m: Matrix;

  try {
    m = parseTransform(text);
  } catch (error) {
    return (error as Error).message;
  }

  const factor = uniformScale(m);

  const width = element.getAttribute("stroke-width");

  // a stroke stretched differently in two directions cannot be written as one width
  if (factor === null && (element.hasAttribute("stroke") || width !== null)) {
    return "the transform stretches unevenly: the stroke would change";
  }

  const tag = element.localName;

  if (tag === "path") {
    const result = applyMatrixToPath(element.getAttribute("d") || "", m, decimals);

    if (!result.ok) {
      return result.reason;
    }

    element.setAttribute("d", result.value);
  } else if (tag === "polyline" || tag === "polygon") {
    const numbers = (element.getAttribute("points") || "").trim().split(/[\s,]+/).filter(Boolean).map(Number);

    if (numbers.some((number) => !Number.isFinite(number))) {
      return "its points cannot be read";
    }

    const points: Point[] = [];

    for (let index = 0; index + 1 < numbers.length; index += 2) {
      points.push({ x: numbers[index], y: numbers[index + 1] });
    }

    element.setAttribute("points", applyMatrixToPoints(points, m, decimals));
  } else if (tag === "line") {
    const from = apply(m, { x: Number(element.getAttribute("x1") || 0), y: Number(element.getAttribute("y1") || 0) });

    const to = apply(m, { x: Number(element.getAttribute("x2") || 0), y: Number(element.getAttribute("y2") || 0) });

    for (const [name, value] of Object.entries({ x1: from.x, y1: from.y, x2: to.x, y2: to.y })) {
      element.setAttribute(name, formatNumber(value, decimals));
    }
  } else {
    return `<${tag}> keeps its transform: convert it to a path first`;
  }

  if (factor !== null && width !== null && Number.isFinite(Number(width)) && !near(factor, 1)) {
    element.setAttribute("stroke-width", formatNumber(Number(width) * factor, Math.max(decimals, 2)));
  }

  element.removeAttribute("transform");

  return "";
}

export type TransformOptions = {
  selected: () => SVGGraphicsElement[];
  select: (elements: SVGGraphicsElement[]) => void;
  // the object of the current level under a point of the window, or null
  pick: (client: Point) => SVGGraphicsElement | null;
  // corners of the outline of an element in the window
  corners: (element: SVGGraphicsElement) => Point[];
  // a gesture ended: one step of history
  commit: () => void;
  enabled: () => boolean;
  clickTolerancePx: number;
  hitTolerancePx: number;
  // steps of the angle with shift
  snapAngleDeg: number;
  precision: { stepsPerPx: number; max: number };
  // prefix of data-testid of the marks. Default "transform"
  testId?: string;
  onChange?: () => void;
};

export type Transform = {
  // moves the selection by a distance in the units of the drawing (of each object's parent)
  nudge: (dx: number, dy: number) => boolean;
  flip: (direction: "horizontal" | "vertical") => boolean;
  // a press there would grab a handle (the selection tool leaves such press alone)
  grabs: (client: Point) => boolean;
  // a gesture is going on
  busy: () => boolean;
  // gives back what the gesture going on has changed (Esc)
  cancel: () => boolean;
  redraw: () => void;
  destroy: () => void;
};

type Gesture = {
  kind: "move" | "scale" | "rotate";
  handle: Handle | null;
  start: Point;
  // pointer minus the point of the box which was grabbed: the handle does not jump under the pointer
  offset: Point;
  box: Box;
  // transform attribute of every object before the gesture, null = it had none
  base: Map<SVGGraphicsElement, string | null>;
  moved: boolean;
};

export function mountTransform(canvas: HTMLElement, overlay: Overlay, options: TransformOptions): Transform {
  const testId = options.testId || "transform";

  let gesture: Gesture | null = null;

  /**
   * The upright box around everything selected, in the window. null with nothing to show.
   */
  function selectionBox(): Box | null {
    const points = options.selected().flatMap((element) => options.corners(element));

    return boxOf(points);
  }

  // handles stand a little outside of the box: on a small object they would otherwise cover it
  // and take the clicks meant for it
  const OUT = 7;

  const rotateHandle = (box: Box): Point => ({ x: (box.left + box.right) / 2, y: box.top - OUT - 20 });

  /**
   * Where a handle is drawn and grabbed: its point of the box, pushed outwards.
   */
  function shownHandle(box: Box, handle: Handle): Point {
    const point = handlePoint(box, handle);

    return {
      x: point.x + (handle.includes("w") ? -OUT : handle.includes("e") ? OUT : 0),
      y: point.y + (handle.includes("n") ? -OUT : handle.includes("s") ? OUT : 0),
    };
  }

  overlay.layer("transform", (group, context) => {
    if (!options.enabled()) {
      return;
    }

    const box = selectionBox();

    if (box === null || (box.right - box.left < 1 && box.bottom - box.top < 1)) {
      return;
    }

    drawOutline(
      group,
      context,
      [
        { x: box.left, y: box.top },
        { x: box.right, y: box.top },
        { x: box.right, y: box.bottom },
        { x: box.left, y: box.bottom },
      ],
      { dashed: true, testId: `${testId}-box` },
    );

    drawLine(group, context, shownHandle(box, "n"), rotateHandle(box), {});

    drawAnchor(group, context, rotateHandle(box), { shape: "circle", testId: `${testId}-rotate` });

    for (const handle of handles) {
      drawAnchor(group, context, shownHandle(box, handle), { shape: "square", testId: `${testId}-handle-${handle}` });
    }
  });

  /**
   * What a press at that point of the window would grab: a handle, the rotate handle, or nothing.
   */
  function handleAt(client: Point): Handle | "rotate" | null {
    const box = options.enabled() ? selectionBox() : null;

    if (box === null) {
      return null;
    }

    const reach = options.hitTolerancePx;

    const turn = rotateHandle(box);

    if (Math.hypot(client.x - turn.x, client.y - turn.y) <= reach) {
      return "rotate";
    }

    for (const handle of handles) {
      const point = shownHandle(box, handle);

      if (Math.hypot(client.x - point.x, client.y - point.y) <= reach) {
        return handle;
      }
    }

    return null;
  }

  /**
   * Gives every object the change (a matrix in screen pixels), on top of the transform it had when
   * the gesture started.
   */
  function applyScreen(base: Map<SVGGraphicsElement, string | null>, screenOp: Matrix): void {
    for (const [element, before] of base) {
      const parent = element.parentElement as SVGGraphicsElement | null;

      const parentMatrix = parent === null ? null : screenMatrix(parent);

      const change = parentMatrix === null ? null : toParentSpace(parentMatrix, screenOp);

      if (parentMatrix === null || change === null) {
        continue;
      }

      const value = prependTransform(before || "", change, precisionOf(parentMatrix, options.precision));

      if (value === "") {
        element.removeAttribute("transform");
      } else {
        element.setAttribute("transform", value);
      }
    }

    overlay.redrawNow();

    if (options.onChange) {
      options.onChange();
    }
  }

  function restore(base: Map<SVGGraphicsElement, string | null>): void {
    for (const [element, before] of base) {
      if (before === null) {
        element.removeAttribute("transform");
      } else {
        element.setAttribute("transform", before);
      }
    }

    overlay.redrawNow();
  }

  const remember = (): Map<SVGGraphicsElement, string | null> => new Map(options.selected().map((element) => [element, element.getAttribute("transform")]));

  const release = capturePointer(
    canvas,
    (event) => {
      if (!options.enabled()) {
        return false;
      }

      const client = { x: event.clientX, y: event.clientY };

      return handleAt(client) !== null || options.pick(client) !== null;
    },
    {
      start: (event) => {
        const start = { x: event.clientX, y: event.clientY };

        const grabbed = handleAt(start);

        const box = selectionBox();

        if (grabbed !== null && box !== null) {
          const point = grabbed === "rotate" ? start : handlePoint(box, grabbed);

          gesture = { kind: grabbed === "rotate" ? "rotate" : "scale", handle: grabbed === "rotate" ? null : grabbed, start, offset: { x: start.x - point.x, y: start.y - point.y }, box, base: remember(), moved: false };
        } else {
          // on an object: a move, decided when the pointer really travels
          gesture = { kind: "move", handle: null, start, offset: { x: 0, y: 0 }, box: box || { left: 0, top: 0, right: 0, bottom: 0 }, base: new Map(), moved: false };
        }
      },
      move: (event) => {
        if (gesture === null) {
          return;
        }

        const pointer = { x: event.clientX, y: event.clientY };

        if (!gesture.moved) {
          if (Math.hypot(pointer.x - gesture.start.x, pointer.y - gesture.start.y) <= options.clickTolerancePx) {
            return;
          }

          gesture.moved = true;

          if (gesture.kind === "move") {
            // dragging something which is not selected selects it first
            const picked = options.pick(gesture.start);

            if (picked !== null && !options.selected().includes(picked)) {
              options.select([picked]);
            }

            gesture.base = remember();
          }
        }

        if (gesture.kind === "move") {
          let dx = pointer.x - gesture.start.x;

          let dy = pointer.y - gesture.start.y;

          // shift: along one axis of the screen
          if (event.shiftKey) {
            if (Math.abs(dx) > Math.abs(dy)) {
              dy = 0;
            } else {
              dx = 0;
            }
          }

          applyScreen(gesture.base, translate(dx, dy));
        } else if (gesture.kind === "scale" && gesture.handle !== null) {
          const onBox = { x: pointer.x - gesture.offset.x, y: pointer.y - gesture.offset.y };

          const { sx, sy, pivot } = scaleFromDrag(gesture.box, gesture.handle, onBox, { proportional: event.shiftKey, fromCentre: event.altKey });

          applyScreen(gesture.base, scaleAbout(pivot, sx, sy));
        } else {
          const centre = { x: (gesture.box.left + gesture.box.right) / 2, y: (gesture.box.top + gesture.box.bottom) / 2 };

          const degrees = angleFromDrag(centre, gesture.start, pointer, event.shiftKey ? options.snapAngleDeg / 3 : null);

          applyScreen(gesture.base, rotate(degrees, centre.x, centre.y));
        }
      },
      end: () => {
        const done = gesture;

        gesture = null;

        if (done !== null && done.moved) {
          options.commit();

          overlay.redrawNow();
        }
      },
    },
  );

  /**
   * A change given in the units of the drawing, the same for every selected object: one step.
   */
  function step(change: (element: SVGGraphicsElement, parent: Matrix) => Matrix | null): boolean {
    const selected = options.selected();

    if (selected.length === 0) {
      return false;
    }

    for (const element of selected) {
      const parent = element.parentElement as SVGGraphicsElement | null;

      const parentMatrix = parent === null ? null : screenMatrix(parent);

      const matrix = parentMatrix === null ? null : change(element, parentMatrix);

      if (parentMatrix === null || matrix === null) {
        continue;
      }

      const value = prependTransform(element.getAttribute("transform") || "", matrix, precisionOf(parentMatrix, options.precision));

      if (value === "") {
        element.removeAttribute("transform");
      } else {
        element.setAttribute("transform", value);
      }
    }

    options.commit();

    overlay.redrawNow();

    return true;
  }

  return {
    nudge: (dx, dy) => step(() => translate(dx, dy)),
    flip: (direction) => {
      const box = selectionBox();

      if (box === null) {
        return false;
      }

      // mirrored around the middle of everything selected, as seen on screen
      const centre = { x: (box.left + box.right) / 2, y: (box.top + box.bottom) / 2 };

      const mirror = scaleAbout(centre, direction === "horizontal" ? -1 : 1, direction === "horizontal" ? 1 : -1);

      return step((_element, parent) => toParentSpace(parent, mirror));
    },
    grabs: (client) => handleAt(client) !== null,
    busy: () => gesture !== null && gesture.moved,
    cancel: () => {
      if (gesture === null || !gesture.moved) {
        return false;
      }

      restore(gesture.base);

      // the rest of the drag does nothing
      gesture = null;

      if (options.onChange) {
        options.onChange();
      }

      return true;
    },
    redraw: () => overlay.redraw(),
    destroy: () => {
      release();

      overlay.layer("transform", null);
    },
  };
}
