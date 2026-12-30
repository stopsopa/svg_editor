/**
 * Pen tool: drawing a new path point by point (PLAN.md section 4.12).
 *
 * Creating a path is different logic from editing one (bezier.lib.ts): there is no path yet, the shape
 * grows with every press, and the same press means different things depending on what came before.
 *
 *   click                    a corner anchor, straight segment from the previous one
 *   press + drag             a curved anchor, the drag pulls its two handles out
 *   alt while dragging       only the outgoing handle follows, the incoming one stays: a corner
 *   shift                    45 degree steps, measured on screen
 *   press the first anchor   closes the path (dragging there shapes the closing curve)
 *   Enter                    finishes the path open
 *   Backspace                removes the last anchor, drawing goes on
 *   Esc                      throws the path away
 *
 * What goes wrong (gallery of pen.html):
 *   N1  a click with a trembling hand creates a curved anchor with microscopic handles
 *   N2  closing the path loses or distorts the handle of the first anchor
 *   N3  drawing inside of a scaled / rotated group puts anchors away from the cursor
 *   N4  switching the tool or pressing Esc in the middle leaves a half made path, or loses work
 *   N5  a second press on the same spot creates a zero length segment
 *
 * Two layers:
 *   pure core  - a small state machine, penReduce(state, event) -> state, and the text of the path.
 *                It knows nothing about pixels: the controller tells it whether the pointer moved far
 *                enough to be a drag and whether it is on the first / last anchor. Tested in node
 *   controller - mountPen(): pointer handling, the path growing in the drawing, marks and the rubber band
 *                in the overlay. Tested by pen.e2e.ts
 *
 * Usage:
 *
 *   const pen = mountPen(canvas, overlay, { parent: () => group, create, commit, ...options });
 *   pen.finish();   pen.cancel();   pen.removeLast();   pen.drawing()
 */
import { precisionOf, screenMatrix, screenToLocalPoint, localToScreenPoint, snapInScreen } from "./coords.lib.ts";
import { formatNumber } from "./geometry.lib.ts";
import type { Matrix, Point } from "./geometry.lib.ts";
import { capturePointer, drawAnchor, drawLine } from "./overlay.lib.ts";
import type { Overlay } from "./overlay.lib.ts";

export type PenAnchor = { x: number; y: number; in: Point | null; out: Point | null };

export type PenState = {
  anchors: PenAnchor[];
  closed: boolean;
  // "drawing": presses add anchors. "finished": the path is kept. "cancelled": it is thrown away
  status: "drawing" | "finished" | "cancelled";
  // the anchor being placed while the button is down
  pressed: { index: number; closing: boolean } | null;
  // where the pointer is, for the rubber band
  cursor: Point | null;
};

export type PenEvent =
  // onFirst / onLast: the pointer is on the first / the last placed anchor (decided on screen)
  | { type: "press"; point: Point; onFirst: boolean; onLast: boolean }
  // moved: the pointer went further from the press than a hand trembles
  | { type: "drag"; point: Point; moved: boolean; alt: boolean }
  | { type: "release" }
  | { type: "move"; point: Point }
  | { type: "enter" }
  | { type: "escape" }
  | { type: "backspace" };

export const penStart: PenState = { anchors: [], closed: false, status: "drawing", pressed: null, cursor: null };

const mirror = (around: Point, point: Point): Point => ({ x: 2 * around.x - point.x, y: 2 * around.y - point.y });

/**
 * A path is worth keeping when it has at least one segment.
 */
export function penKeeps(state: PenState): boolean {
  return state.anchors.length >= 2;
}

export function penReduce(state: PenState, event: PenEvent): PenState {
  if (state.status !== "drawing") {
    return state;
  }

  if (event.type === "press") {
    if (state.pressed !== null) {
      return state;
    }

    // the first anchor again: the path is being closed
    if (event.onFirst && state.anchors.length >= 2) {
      return { ...state, pressed: { index: 0, closing: true } };
    }

    // the same spot again (a double click): no zero length segment (N5)
    if (event.onLast && state.anchors.length > 0) {
      return state;
    }

    return { ...state, anchors: [...state.anchors, { x: event.point.x, y: event.point.y, in: null, out: null }], pressed: { index: state.anchors.length, closing: false }, cursor: event.point };
  }

  if (event.type === "drag") {
    // a tremor of the hand is not a drag: the anchor stays a corner (N1)
    if (state.pressed === null || !event.moved) {
      return state;
    }

    const anchors = [...state.anchors];

    const anchor = anchors[state.pressed.index];

    if (state.pressed.closing) {
      // the drag points where the curve would go on: only the incoming side of the first anchor is shaped,
      // its outgoing handle, drawn at the very beginning, is kept (N2)
      anchors[state.pressed.index] = { ...anchor, in: mirror(anchor, event.point) };
    } else if (event.alt) {
      anchors[state.pressed.index] = { ...anchor, out: event.point };
    } else {
      anchors[state.pressed.index] = { ...anchor, out: event.point, in: mirror(anchor, event.point) };
    }

    return { ...state, anchors, cursor: event.point };
  }

  if (event.type === "release") {
    if (state.pressed === null) {
      return state;
    }

    if (state.pressed.closing) {
      return { ...state, pressed: null, closed: true, status: "finished" };
    }

    return { ...state, pressed: null };
  }

  if (event.type === "move") {
    return { ...state, cursor: event.point };
  }

  if (event.type === "enter") {
    return { ...state, pressed: null, status: penKeeps(state) ? "finished" : "cancelled" };
  }

  if (event.type === "escape") {
    return { ...state, pressed: null, status: "cancelled" };
  }

  // backspace: one anchor back, drawing goes on
  return { ...state, anchors: state.anchors.slice(0, -1), pressed: null };
}

/**
 * Text of the "d" attribute. A segment with no handle on either side is a line, else a cubic curve
 * (a missing handle sits on its anchor).
 */
export function penPath(state: { anchors: PenAnchor[]; closed: boolean }, decimals: number): string {
  if (state.anchors.length === 0) {
    return "";
  }

  const n = (value: number): string => formatNumber(value, decimals);

  const segment = (from: PenAnchor, to: PenAnchor): string => {
    if (from.out === null && to.in === null) {
      return `L${n(to.x)} ${n(to.y)}`;
    }

    const c1 = from.out || from;

    const c2 = to.in || to;

    return `C${n(c1.x)} ${n(c1.y)} ${n(c2.x)} ${n(c2.y)} ${n(to.x)} ${n(to.y)}`;
  };

  const parts = [`M${n(state.anchors[0].x)} ${n(state.anchors[0].y)}`];

  for (let index = 1; index < state.anchors.length; index += 1) {
    parts.push(segment(state.anchors[index - 1], state.anchors[index]));
  }

  if (state.closed) {
    const last = state.anchors[state.anchors.length - 1];

    const first = state.anchors[0];

    // a straight way back is drawn by Z itself
    if (last.out !== null || first.in !== null) {
      parts.push(segment(last, first));
    }

    parts.push("Z");
  }

  return parts.join(" ");
}

// ---- controller -----------------------------------------------------------------------------------------

export type PenOptions = {
  // the element new paths are drawn into (the root or the entered group); its coordinates are used
  parent: () => SVGGraphicsElement | null;
  // makes the <path> element with the paint of a new object (the page knows the defaults)
  create: () => SVGPathElement;
  // a finished path is in the drawing: one step of history
  commit: () => void;
  enabled: () => boolean;
  clickTolerancePx: number;
  hitTolerancePx: number;
  snapAngleDeg: number;
  precision: { stepsPerPx: number; max: number };
  // prefix of data-testid of the marks. Default "pen"
  testId?: string;
  onChange?: () => void;
  // the path was kept (finished with at least two anchors)
  onFinish?: (path: SVGPathElement) => void;
};

export type Pen = {
  // a path is being drawn
  drawing: () => boolean;
  state: () => PenState;
  // keeps what was drawn so far as an open path (Enter, or the tool is switched)
  finish: () => void;
  // throws it away (Esc)
  cancel: () => void;
  // one anchor back (Backspace). false when nothing was being drawn
  removeLast: () => boolean;
  destroy: () => void;
};

export function mountPen(canvas: HTMLElement, overlay: Overlay, options: PenOptions): Pen {
  const testId = options.testId || "pen";

  let state: PenState = penStart;

  // the path growing in the drawing, and the element it is drawn into
  let path: SVGPathElement | null = null;

  let parent: SVGGraphicsElement | null = null;

  let pressAt: Point | null = null;

  function matrix(): Matrix | null {
    return parent === null ? null : screenMatrix(parent);
  }

  function toScreen(local: Point): Point | null {
    const current = matrix();

    return current === null ? null : localToScreenPoint(current, local);
  }

  function decimals(): number {
    const current = matrix();

    return current === null ? options.precision.max : precisionOf(current, options.precision);
  }

  /**
   * Shows the state: the path in the drawing follows, a finished or cancelled one ends the drawing.
   */
  function apply(next: PenState): void {
    state = next;

    if (state.status === "drawing") {
      if (state.anchors.length === 0) {
        if (path !== null) {
          path.remove();

          path = null;
        }
      } else if (parent !== null) {
        if (path === null) {
          path = options.create();

          parent.append(path);
        }

        path.setAttribute("d", penPath(state, decimals()));
      }
    } else {
      const kept = state.status === "finished" && penKeeps(state) ? path : null;

      if (path !== null) {
        if (kept === null) {
          path.remove();
        } else {
          path.setAttribute("d", penPath(state, decimals()));
        }
      }

      path = null;

      state = penStart;

      if (kept !== null) {
        options.commit();

        if (options.onFinish) {
          options.onFinish(kept);
        }
      }
    }

    overlay.redrawNow();

    if (options.onChange) {
      options.onChange();
    }
  }

  function near(event: PointerEvent, anchor: PenAnchor | undefined): boolean {
    const position = anchor === undefined ? null : toScreen(anchor);

    return position !== null && Math.hypot(event.clientX - position.x, event.clientY - position.y) <= options.hitTolerancePx;
  }

  /**
   * The pointer in the coordinates of the parent; with shift on a 45 degree line from "from".
   */
  function local(event: PointerEvent, from: Point | null): Point | null {
    const current = matrix();

    if (current === null) {
      return null;
    }

    const screen = { x: event.clientX, y: event.clientY };

    return event.shiftKey && from !== null ? snapInScreen(current, from, screen, options.snapAngleDeg) : screenToLocalPoint(current, screen);
  }

  overlay.layer("pen", (group, context) => {
    if (state.anchors.length === 0) {
      return;
    }

    const last = state.anchors[state.anchors.length - 1];

    const lastScreen = toScreen(last);

    // rubber band: where the next segment would go
    if (state.pressed === null && state.cursor !== null && lastScreen !== null) {
      const cursor = toScreen(state.cursor);

      if (cursor !== null) {
        drawLine(group, context, lastScreen, cursor, { testId: `${testId}-band` });
      }
    }

    for (const [index, anchor] of state.anchors.entries()) {
      const center = toScreen(anchor);

      if (center === null) {
        continue;
      }

      for (const side of ["in", "out"] as const) {
        const end = anchor[side];

        const position = end === null ? null : toScreen(end);

        if (position !== null) {
          drawLine(group, context, center, position, {});

          drawAnchor(group, context, position, { kind: "handle", testId: `${testId}-${side}-${index}` });
        }
      }
    }

    for (const [index, anchor] of state.anchors.entries()) {
      const center = toScreen(anchor);

      if (center !== null) {
        // the first anchor is marked as the place which closes the path
        drawAnchor(group, context, center, { shape: index === 0 && state.anchors.length >= 2 ? "circle" : "square", selected: index === state.anchors.length - 1, testId: `${testId}-anchor-${index}` });
      }
    }
  });

  const release = capturePointer(canvas, () => options.enabled(), {
    start: (event) => {
      if (state.anchors.length === 0) {
        parent = options.parent();
      }

      const from = state.anchors.length === 0 ? null : state.anchors[state.anchors.length - 1];

      const point = local(event, from);

      if (point === null) {
        return false;
      }

      pressAt = { x: event.clientX, y: event.clientY };

      apply(penReduce(state, { type: "press", point, onFirst: near(event, state.anchors[0]), onLast: near(event, state.anchors[state.anchors.length - 1]) }));

      return state.pressed !== null;
    },
    move: (event) => {
      if (state.pressed === null || pressAt === null) {
        return;
      }

      const point = local(event, state.anchors[state.pressed.index]);

      if (point !== null) {
        apply(penReduce(state, { type: "drag", point, moved: Math.hypot(event.clientX - pressAt.x, event.clientY - pressAt.y) > options.clickTolerancePx, alt: event.altKey }));
      }
    },
    end: () => {
      pressAt = null;

      apply(penReduce(state, { type: "release" }));
    },
  });

  // rubber band while the button is up
  function hover(event: PointerEvent): void {
    if (!options.enabled() || state.anchors.length === 0 || state.pressed !== null) {
      return;
    }

    const point = local(event, state.anchors[state.anchors.length - 1]);

    if (point !== null) {
      state = penReduce(state, { type: "move", point });

      overlay.redraw();
    }
  }

  canvas.addEventListener("pointermove", hover);

  return {
    drawing: () => state.anchors.length > 0,
    state: () => state,
    finish: () => {
      if (state.anchors.length > 0) {
        apply(penReduce(state, { type: "enter" }));
      }
    },
    cancel: () => {
      if (state.anchors.length > 0) {
        apply(penReduce(state, { type: "escape" }));
      }
    },
    removeLast: () => {
      if (state.anchors.length === 0) {
        return false;
      }

      apply(penReduce(state, { type: "backspace" }));

      return true;
    },
    destroy: () => {
      release();

      canvas.removeEventListener("pointermove", hover);

      overlay.layer("pen", null);
    },
  };
}
