/**
 * Select tool: picking with the mouse, marquee, moving, handles for scaling and rotating.
 * Calculations are in selection.lib.ts and transform.lib.ts.
 */
import {
  apply,
  boxOf,
  distance,
  invert,
  rotation,
  snapAngle,
  subtract,
  unionBox,
  type Matrix,
  type Point,
  type Rect,
} from "./geometry.lib.ts";
import { drawHandle, followPointer, svgElement, type Overlay } from "./overlay.lib.ts";
import { pickAt, pickInside, type Selection } from "./selection.lib.ts";
import type { Shortcut } from "./shortcuts.lib.ts";
import { isKnown } from "./opaque.lib.ts";
import {
  around,
  changeElement,
  lineEnds,
  moveElement,
  moveLineEnd,
  ownBox,
  partsOf,
  resizeElement,
  rotationAngle,
  scaleFromHandle,
  screenBox,
  takeSnapshot,
  type Corner,
  type LineEnd,
  type OwnBox,
  type Precision,
  type Snapshot,
} from "./transform.lib.ts";

export type SelectOptions = {
  overlay: { handleSizePx: number; hitTolerancePx: number; colors: { selection: string } };
  pointer: { clickTolerancePx: number };
  precision: Precision;
  snap: { angleDeg: number };
  nudge: { small: number; big: number };
};

export type SelectHost = {
  overlay: Overlay;
  root: () => SVGSVGElement;
  selection: Selection;
  isLocked: (element: Element) => boolean;
  active: () => boolean;
  /** attributes were changed. finished: end of the gesture, one step of the history */
  changed: (finished: boolean) => void;
  /** double click on something what isn't a group */
  open: (element: SVGGraphicsElement) => void;
};

export type SelectController = {
  /** units of the document, along the axes of the screen */
  nudge: (direction: Point) => void;
  destroy: () => void;
};

/** points of the overlay */
type Turning = { corners: Point[]; knob: Point; centre: Point; angle: number };

const CORNERS: [Corner, number, number][] = [
  ["nw", 0, 0], ["n", 0.5, 0], ["ne", 1, 0], ["e", 1, 0.5], ["se", 1, 1], ["s", 0.5, 1], ["sw", 0, 1], ["w", 0, 0.5],
]; // prettier-ignore

/** space for the handles around small elements */
const PAD = 6;

const SNAP = 5; // degrees are multiplied by it for rotation with shift: 45 / 3 = 15

export function mountSelect(host: SelectHost, options: SelectOptions): SelectController {
  const { overlay, root, selection, isLocked, active, changed, open } = host;

  const { handleSizePx, hitTolerancePx, colors } = options.overlay;

  const controller = new AbortController();

  const { signal } = controller;

  let marquee: Rect | null = null;

  let turning: Turning | null = null;

  let hovered: SVGGraphicsElement | null = null;

  const toOverlay = (box: Rect): Rect => ({ ...box, ...overlay.toOverlay(box) });

  const outline = (box: Rect, attributes: Record<string, string | number>): SVGRectElement =>
    svgElement("rect", { ...toOverlay(box), fill: "none", stroke: colors.selection, ...attributes });

  const boxes = (): Rect[] =>
    selection
      .elements()
      .map(screenBox)
      .filter((box) => box !== null);

  function draw(g: SVGGElement): void {
    if (!active()) {
      return;
    }

    if (turning) {
      drawTurning(g, turning);

      return;
    }

    const scope = selection.scope();

    if (scope !== (root() as SVGElement)) {
      const box = screenBox(scope as SVGGraphicsElement);

      if (box) {
        g.append(outline(box, { "stroke-opacity": 0.4, "stroke-dasharray": "2 4", "data-testid": "scope" }));
      }
    }

    if (hovered && root().contains(hovered) && !selection.elements().includes(hovered)) {
      const box = screenBox(hovered);

      if (box) {
        g.append(outline(box, { "stroke-opacity": 0.5, "data-testid": "hover" }));
      }
    }

    const [only, ...others] = selection.elements();

    const ends = only && others.length === 0 ? lineEnds(only) : null;

    if (ends) {
      drawLine(g, ends);

      return;
    }

    const own = only && others.length === 0 ? ownBox(only) : null;

    if (own) {
      drawOwnBox(g, only, own);

      return;
    }

    for (const element of selection.elements()) {
      const box = screenBox(element);

      if (box) {
        const opaque = !isKnown(element);

        g.append(
          outline(box, {
            "stroke-dasharray": opaque ? "5 4" : "none",
            "data-testid": "selected",
            "data-kind": opaque ? "opaque" : "known",
          }),
        );
      }
    }

    const all = unionBox(boxes());

    if (all) {
      drawCommonBox(g, all);
    }

    if (marquee) {
      g.append(outline(marquee, { fill: colors.selection, "fill-opacity": 0.08, "data-testid": "marquee" }));
    }
  }

  /** One line: only its two ends */
  function drawLine(g: SVGGElement, ends: [Point, Point]): void {
    const [a, b] = ends.map(overlay.toOverlay);

    g.append(
      svgElement("line", {
        ...{ x1: a.x, y1: a.y, x2: b.x, y2: b.y, stroke: colors.selection },
        "data-testid": "selected",
        "data-kind": "known",
      }),
    );

    const middle = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };

    const size = distance(a, b) || 1;

    // always on the upper side
    const side = b.x < a.x ? -1 : 1;

    const knob = {
      x: middle.x + ((b.y - a.y) / size) * 28 * side,
      y: middle.y - ((b.x - a.x) / size) * 28 * side,
    };

    drawKnob(g, middle, knob, (event) => startRotate(event, boxOf(ends) as Rect, [a, b], knob));

    ([1, 2] as LineEnd[]).forEach((end) => {
      const mark = drawHandle(g, {
        at: [a, b][end - 1],
        shape: "circle",
        size: handleSizePx + 3,
        hitTolerance: hitTolerancePx,
        color: colors.selection,
        testid: `line-end-${end}`,
      });

      mark.addEventListener("pointerdown", (event) => {
        if (event.button === 0) {
          event.stopPropagation();

          startLineEnd(event, end, ends);
        }
      });
    });
  }

  function startLineEnd(event: PointerEvent, end: LineEnd, ends: [Point, Point]): void {
    const [moved, other] = end === 1 ? ends : [ends[1], ends[0]];

    const offset = { x: event.clientX - moved.x, y: event.clientY - moved.y };

    follow(event, (client, e, [snapshot]) => {
      const to = subtract(client, offset);

      moveLineEnd(snapshot, end, e.shiftKey ? snapAngle(other, to, options.snap.angleDeg) : to, options.precision);
    });
  }

  /** The round handle for turning, on a short stick */
  function drawKnob(g: SVGGElement, from: Point, at: Point, start: (event: PointerEvent) => void): void {
    g.append(svgElement("line", { x1: at.x, y1: at.y, x2: from.x, y2: from.y, stroke: colors.selection }));

    const mark = drawHandle(g, {
      at,
      shape: "circle",
      size: handleSizePx + 1,
      hitTolerance: hitTolerancePx,
      color: colors.selection,
      testid: "transform-rotate",
    });

    mark.addEventListener("pointerdown", (event) => {
      if (event.button === 0) {
        event.stopPropagation();

        start(event);
      }
    });
  }

  /** While turning: the box from the beginning goes round with the mouse. A new one would jump and change its size */
  function drawTurning(g: SVGGElement, { corners, knob, centre, angle }: Turning): void {
    const turn = (p: Point): Point => apply(around(centre, rotation(angle)), p);

    const at = turn(knob);

    g.append(
      svgElement("polygon", {
        points: corners
          .map(turn)
          .map((p) => `${p.x},${p.y}`)
          .join(" "),
        fill: "none",
        stroke: colors.selection,
        "data-testid": "turning",
      }),
      svgElement("line", {
        x1: centre.x,
        y1: centre.y,
        x2: at.x,
        y2: at.y,
        stroke: colors.selection,
        "stroke-opacity": 0.4,
      }),
    );

    drawKnob(g, at, at, () => {});

    const label = svgElement("text", {
      x: at.x + 14,
      y: at.y - 8,
      fill: colors.selection,
      "font-size": 13,
      "font-weight": 600,
      "font-family": "sans-serif",
      "paint-order": "stroke",
      stroke: "#fff",
      "stroke-width": 4,
      "data-testid": "turning-angle",
    });

    // in the range which is easy to read: 270 is -90
    label.textContent = `${Number((((((angle + 180) % 360) + 360) % 360) - 180).toFixed(1))}°`;

    g.append(label);
  }

  /** Handles around any box. place: part of its width and height, and pixels outside of it -> point of the overlay */
  function drawHandles(
    g: SVGGElement,
    place: (x: number, y: number, outside: number) => Point,
    scale: (event: PointerEvent, corner: Corner) => void,
    rotate: (event: PointerEvent) => void,
  ): void {
    const handle = (
      name: string,
      at: Point,
      shape: "square" | "circle",
      start: (event: PointerEvent) => void,
    ): void => {
      const mark = drawHandle(g, {
        at,
        shape,
        size: handleSizePx + 1,
        hitTolerance: hitTolerancePx,
        color: colors.selection,
        testid: `transform-${name}`,
      });

      mark.addEventListener("pointerdown", (event) => {
        if (event.button === 0) {
          event.stopPropagation();

          start(event);
        }
      });
    };

    for (const [name, x, y] of CORNERS) {
      handle(name, place(x, y, PAD), "square", (event) => scale(event, name));
    }

    drawKnob(g, place(0.5, 0, PAD), place(0.5, 0, PAD + 22), rotate);
  }

  /** Box along the sides of the screen, around everything what is selected */
  function drawCommonBox(g: SVGGElement, all: Rect): void {
    const box = toOverlay(all);

    const place = (x: number, y: number, outside: number): Point => ({
      x: box.x + box.width * x + (x * 2 - 1) * outside,
      y: box.y + box.height * y + (y * 2 - 1) * outside,
    });

    drawHandles(
      g,
      place,
      (event, corner) => startScale(event, all, corner),
      (event) =>
        startRotate(
          event,
          all,
          [place(0, 0, 0), place(1, 0, 0), place(1, 1, 0), place(0, 1, 0)],
          place(0.5, 0, PAD + 22),
        ),
    );
  }

  /** One rectangle or oval: the box is turned with it, so its width and height can be changed also when it is rotated */
  function drawOwnBox(g: SVGGElement, element: SVGGraphicsElement, own: OwnBox): void {
    const { box, matrix } = own;

    const onScreen = (x: number, y: number): Point =>
      apply(matrix, { x: box.x + box.width * x, y: box.y + box.height * y });

    const direction = (x: number, y: number): Point => {
      const size = Math.hypot(x, y) || 1;

      return { x: x / size, y: y / size };
    };

    const [u, v] = [direction(matrix.a, matrix.b), direction(matrix.c, matrix.d)];

    const corners = [onScreen(0, 0), onScreen(1, 0), onScreen(1, 1), onScreen(0, 1)].map(overlay.toOverlay);

    g.append(
      svgElement("polygon", {
        points: corners.map((p) => `${p.x},${p.y}`).join(" "),
        fill: "none",
        stroke: colors.selection,
        "data-testid": "selected",
        "data-kind": "known",
      }),
    );

    const place = (x: number, y: number, outside: number): Point => {
      const p = overlay.toOverlay(onScreen(x, y));

      const [along, down] = [(x * 2 - 1) * outside, (y * 2 - 1) * outside];

      return { x: p.x + u.x * along + v.x * down, y: p.y + u.y * along + v.y * down };
    };

    drawHandles(
      g,
      place,
      (event, corner) => startResize(event, own, corner),
      (event) => startRotate(event, screenBox(element) as Rect, corners, place(0.5, 0, PAD + 22)),
    );
  }

  function startResize(event: PointerEvent, { box, matrix }: OwnBox, handle: Corner): void {
    const [, x, y] = CORNERS.find(([name]) => name === handle) as [Corner, number, number];

    const back = invert(matrix);

    if (back === null) {
      return;
    }

    const grabbed = apply(matrix, { x: box.x + box.width * x, y: box.y + box.height * y });

    const offset = { x: event.clientX - grabbed.x, y: event.clientY - grabbed.y };

    follow(event, (client, e, list) => {
      const scaled = scaleFromHandle(box, handle, apply(back, subtract(client, offset)), {
        proportional: e.shiftKey,
        centred: e.altKey,
      });

      const [snapshot] = list;

      const element = resizeElement(snapshot, box, scaled, options.precision);

      if (element !== snapshot.element) {
        list[0] = { ...snapshot, element };

        selection.set([element]);
      }
    });
  }

  const snapshotsOf = (elements: SVGGraphicsElement[]): Snapshot[] =>
    elements.map(takeSnapshot).filter((s) => s !== null);

  const snapshots = (): Snapshot[] => snapshotsOf(selection.elements());

  /** Scaling and turning, everything what is selected at once. Replaced elements stay selected */
  function change(list: Snapshot[], onScreen: Matrix): void {
    const replaced = new Map<Element, SVGGraphicsElement>();

    list.forEach((snapshot, i) => {
      const element = changeElement(snapshot, onScreen, options.precision);

      if (element !== snapshot.element) {
        replaced.set(snapshot.element, element);

        list[i] = { ...snapshot, element };
      }
    });

    if (selection.elements().some((e) => replaced.has(e))) {
      selection.set(selection.elements().map((e) => replaced.get(e) || e));
    }
  }

  /** gesture changing elements: applied from the same beginning at every movement */
  function follow(
    event: PointerEvent,
    step: (client: Point, e: PointerEvent, list: Snapshot[]) => void,
    { click, list = snapshots(), end }: { click?: () => void; list?: Snapshot[]; end?: () => void } = {},
  ): void {
    const start = { x: event.clientX, y: event.clientY };

    let moved = false;

    followPointer(overlay.canvas, event, {
      move: (client, e) => {
        if (!moved && distance(client, start) <= options.pointer.clickTolerancePx) {
          return;
        }

        moved = true;

        step(client, e, list);

        changed(false);

        overlay.flush();
      },
      end: () => {
        end?.();

        if (moved) {
          changed(true);
        } else {
          click?.();
        }
      },
    });
  }

  function startMove(event: PointerEvent, click?: () => void): void {
    const start = { x: event.clientX, y: event.clientY };

    follow(
      event,
      (client, e, list) => {
        let by = subtract(client, start);

        if (e.shiftKey) {
          // along the closest of 8 directions
          const angle = rotationAngle({ x: 0, y: 0 }, { x: 1, y: 0 }, by, options.snap.angleDeg) * (Math.PI / 180);

          const size = by.x * Math.cos(angle) + by.y * Math.sin(angle);

          by = { x: size * Math.cos(angle), y: size * Math.sin(angle) };
        }

        list.forEach((snapshot) => moveElement(snapshot, by, options.precision));
      },
      { click },
    );
  }

  function startScale(event: PointerEvent, box: Rect, handle: Corner): void {
    const [, x, y] = CORNERS.find(([name]) => name === handle) as [Corner, number, number];

    // handles are drawn next to the box and grabbed somewhere around their middle
    const offset = { x: event.clientX - (box.x + box.width * x), y: event.clientY - (box.y + box.height * y) };

    follow(
      event,
      (client, e, list) => {
        const matrix = scaleFromHandle(box, handle, subtract(client, offset), {
          proportional: e.shiftKey,
          centred: e.altKey,
        });

        change(list, matrix);
      },
      { list: parts() },
    );
  }

  const parts = (): Snapshot[] => snapshotsOf(selection.elements().flatMap(partsOf));

  /** corners, knob: how it looks at the beginning, in points of the overlay */
  function startRotate(event: PointerEvent, box: Rect, corners: Point[], knob: Point): void {
    const centre = { x: box.x + box.width / 2, y: box.y + box.height / 2 };

    const start = { x: event.clientX, y: event.clientY };

    follow(
      event,
      (client, e, list) => {
        const angle = rotationAngle(centre, start, client, e.shiftKey ? (options.snap.angleDeg / 15) * SNAP : 0);

        change(list, around(centre, rotation(angle)));

        turning = { corners, knob, centre: overlay.toOverlay(centre), angle };
      },
      {
        list: parts(),
        end: () => {
          turning = null;
        },
      },
    );
  }

  function startMarquee(event: PointerEvent): void {
    const start = { x: event.clientX, y: event.clientY };

    const before = event.shiftKey ? selection.elements() : [];

    if (!event.shiftKey) {
      selection.clear();
    }

    let area: Rect | null = null;

    followPointer(overlay.canvas, event, {
      move: (client) => {
        area = boxOf([start, client]) as Rect;

        marquee = distance(start, client) > options.pointer.clickTolerancePx ? area : null;

        overlay.flush();
      },
      end: () => {
        const used = marquee;

        marquee = null;

        if (used) {
          selection.set([...before, ...pickInside(selection.scope(), used, isLocked)]);
        } else if (!event.shiftKey && selection.scope() !== (root() as SVGElement)) {
          // click on an empty place leaves the group
          while (selection.leave()) {
            // up to the root
          }

          selection.clear();
        }

        overlay.redraw();
      },
    });
  }

  const pick = (event: MouseEvent): SVGGraphicsElement | null =>
    pickAt(overlay.artwork, root(), selection.scope(), { x: event.clientX, y: event.clientY }, isLocked);

  function down(event: PointerEvent): void {
    if (event.button !== 0 || !active() || event.defaultPrevented) {
      return;
    }

    const element = pick(event);

    if (element === null) {
      startMarquee(event);

      return;
    }

    if (event.shiftKey) {
      const was = selection.elements().includes(element);

      if (!was) {
        selection.toggle(element);
      }

      // deselecting waits: it could be a beginning of moving with shift
      startMove(event, () => was && selection.toggle(element));

      return;
    }

    if (!selection.elements().includes(element)) {
      selection.set([element]);

      startMove(event);
    } else {
      startMove(event, () => selection.set([element]));
    }
  }

  function doubleClick(event: MouseEvent): void {
    if (!active()) {
      return;
    }

    const element = pick(event);

    if (element?.localName === "g" || element?.localName === "a") {
      selection.enter(element);

      const inside = pick(event);

      if (inside) {
        selection.set([inside]);
      }
    } else if (element) {
      open(element);
    }
  }

  function hover(event: PointerEvent): void {
    const element = active() && event.buttons === 0 ? pick(event) : null;

    if (element !== hovered) {
      hovered = element;

      overlay.redraw();
    }
  }

  overlay.canvas.addEventListener("pointerdown", down, { signal });

  overlay.canvas.addEventListener("pointermove", hover, { signal });

  overlay.canvas.addEventListener("dblclick", doubleClick, { signal });

  overlay.layer("selection", draw);

  const stop = selection.subscribe(overlay.redraw);

  return {
    nudge: ({ x, y }) => {
      const list = snapshots();

      if (list.length > 0) {
        // one unit of the document, also when it is zoomed
        const size = Math.abs(root().getScreenCTM()?.a || 1);

        list.forEach((snapshot) =>
          moveElement(snapshot, { x: x * size, y: y * size }, { ...options.precision, stepsPerPx: 1000 }),
        );

        changed(true);
      }
    },
    destroy: () => {
      controller.abort();

      stop();

      overlay.layer("selection", () => {});
    },
  };
}

export function selectShortcuts(current: () => SelectController | null, options: SelectOptions): Shortcut[] {
  const { small, big } = options.nudge;

  const arrows = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] } as const;

  const nudge =
    (size: number) =>
    (event: KeyboardEvent): void => {
      const [x, y] = arrows[event.key as keyof typeof arrows];

      current()?.nudge({ x: x * size, y: y * size });
    };

  const gesture = (id: string, keys: string, action: string, explanation = ""): Shortcut => ({
    id,
    keys: [keys],
    context: "select",
    action,
    explanation,
  });

  return [
    {
      id: "selectNudge",
      keys: Object.keys(arrows),
      context: "select",
      action: "move",
      explanation: `by ${small}`,
      fixed: true,
      run: nudge(small),
    },
    {
      id: "selectNudgeBig",
      keys: Object.keys(arrows).map((key) => `Shift+${key}`),
      context: "select",
      action: "move more",
      explanation: `by ${big}`,
      fixed: true,
      run: nudge(big),
    },
    gesture("selectAdd", "Shift+click", "add or remove from selection"),
    gesture("selectMarquee", "drag empty place", "select everything it touches"),
    gesture("selectEnter", "double click", "go inside", "of a group, or edit points of a path"),
    gesture("selectShift", "Shift+drag", "constrain", "move along 45°, keep proportions, rotate by 15°, line at 45°"),
    gesture("selectAlt", "Alt+drag handle", "scale from the middle"),
    gesture("selectRotate", "drag round handle", "turn", "everything what is selected, around its middle"),
  ];
}
