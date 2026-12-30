/**
 * Drawing a path point by point, as a small state machine: (state, event) -> state. Pure.
 *
 * The same press of the mouse means different things depending on what was before, so all of that is kept here and the
 * controller only translates the mouse to events. The path under construction is a subpath of bezier.lib.ts.
 */
import type { Anchor, BezierPath, Subpath } from "./bezier.lib.ts";
import { distance, type Point } from "./geometry.lib.ts";

export type PenState = {
  anchors: Anchor[];
  /** what the pressed mouse is doing */
  pressed: null | "anchor" | "closing";
  /** set when the path is finished. null: nothing worth keeping was drawn */
  done: undefined | BezierPath | null;
};

export type PenEvent =
  | { type: "press"; at: Point; onFirst?: boolean }
  | { type: "drag"; at: Point; alone?: boolean }
  | { type: "release" }
  | { type: "enter" }
  | { type: "escape" }
  | { type: "backspace" };

export const penStart = (anchors: Anchor[] = []): PenState => ({ anchors, pressed: null, done: undefined });

const mirror = (p: Point, centre: Point): Point => ({ x: 2 * centre.x - p.x, y: 2 * centre.y - p.y });

const EPSILON = 1e-6;

function finish(anchors: Anchor[], closed: boolean): PenState {
  if (anchors.length < 2) {
    return { anchors: [], pressed: null, done: null };
  }

  const last = anchors.length - 1;

  // handle pulled out of the last point leads nowhere when the path is open
  const cleaned = closed
    ? anchors
    : anchors.map((a, i): Anchor => (i === last && a.out ? { ...a, out: null, type: "corner" } : a));

  const subpath: Subpath = { anchors: cleaned, closed, move: {}, close: {} };

  return { anchors: [], pressed: null, done: [subpath] };
}

export function penReduce(state: PenState, event: PenEvent): PenState {
  const { anchors, pressed } = state;

  const last = anchors[anchors.length - 1];

  switch (event.type) {
    case "press": {
      if (event.onFirst && anchors.length > 1) {
        return { ...state, pressed: "closing", done: undefined };
      }

      // second click in the same place would make a segment without length
      if (last && distance(last, event.at) <= EPSILON) {
        return { ...state, pressed: "anchor", done: undefined };
      }

      const created: Anchor = { ...event.at, in: null, out: null, type: "corner", arc: null, origin: null };

      return { anchors: [...anchors, created], pressed: "anchor", done: undefined };
    }
    case "drag": {
      if (pressed === "closing") {
        // only the arriving handle of the first point, the leaving one was already decided
        const first = anchors[0];

        const inside = mirror(event.at, first);

        const changed: Anchor = { ...first, in: distance(inside, first) <= EPSILON ? null : inside, type: "corner" };

        return { ...state, anchors: [changed, ...anchors.slice(1)] };
      }

      if (pressed !== "anchor") {
        return state;
      }

      const out = distance(event.at, last) <= EPSILON ? null : event.at;

      const linked = !event.alone && out !== null;

      const changed: Anchor = {
        ...last,
        out,
        in: linked ? mirror(event.at, last) : last.in,
        type: linked ? "symmetric" : "corner",
      };

      return { ...state, anchors: [...anchors.slice(0, -1), changed] };
    }
    case "release":
      return pressed === "closing" ? finish(anchors, true) : { ...state, pressed: null };
    case "enter":
      return finish(anchors, false);
    case "escape":
      return { anchors: [], pressed: null, done: null };
    case "backspace": {
      const rest = anchors.slice(0, -1);

      return rest.length === 0
        ? { anchors: [], pressed: null, done: null }
        : { ...state, anchors: rest, pressed: null };
    }
  }
}
