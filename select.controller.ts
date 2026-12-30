/**
 * Select tool: picking with the mouse, marquee, moving, handles for scaling and rotating.
 * Calculations are in selection.lib.ts and transform.lib.ts.
 */
import { boxOf, distance, rotation, snapAngle, subtract, unionBox, type Point, type Rect } from "./geometry.lib.ts";
import { drawHandle, followPointer, svgElement, type Overlay } from "./overlay.lib.ts";
import { pickAt, pickInside, type Selection } from "./selection.lib.ts";
import type { Shortcut } from "./shortcuts.lib.ts";
import { isKnown } from "./opaque.lib.ts";
import {
  around,
  lineEnds,
  moveElement,
  moveLineEnd,
  rotationAngle,
  scaleFromHandle,
  screenBox,
  takeSnapshot,
  transformElement,
  type Corner,
  type LineEnd,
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

const CORNERS: [Corner, number, number][] = [
  ["nw", 0, 0], ["n", 0.5, 0], ["ne", 1, 0], ["e", 1, 0.5], ["se", 1, 1], ["s", 0.5, 1], ["sw", 0, 1], ["w", 0, 0.5],
]; // prettier-ignore

const SNAP = 5; // degrees are multiplied by it for rotation with shift: 45 / 3 = 15

export function mountSelect(host: SelectHost, options: SelectOptions): SelectController {
  const { overlay, root, selection, isLocked, active, changed, open } = host;

  const { handleSizePx, hitTolerancePx, colors } = options.overlay;

  const controller = new AbortController();

  const { signal } = controller;

  let marquee: Rect | null = null;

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
      drawHandles(g, all);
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

  function drawHandles(g: SVGGElement, all: Rect): void {
    const box = toOverlay(all);

    // space for the handles around small elements
    const pad = 6;

    const area = { x: box.x - pad, y: box.y - pad, width: box.width + pad * 2, height: box.height + pad * 2 };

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
      handle(name, { x: area.x + area.width * x, y: area.y + area.height * y }, "square", (event) =>
        startScale(event, all, name),
      );
    }

    const top = { x: area.x + area.width / 2, y: area.y - 22 };

    g.append(svgElement("line", { x1: top.x, y1: top.y, x2: top.x, y2: area.y, stroke: colors.selection }));

    handle("rotate", top, "circle", (event) => startRotate(event, all));
  }

  const snapshots = (): Snapshot[] =>
    selection
      .elements()
      .map(takeSnapshot)
      .filter((s) => s !== null);

  /** gesture changing elements: applied from the same beginning at every movement */
  function follow(
    event: PointerEvent,
    step: (client: Point, e: PointerEvent, list: Snapshot[]) => void,
    click?: () => void,
  ): void {
    const start = { x: event.clientX, y: event.clientY };

    const list = snapshots();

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
      click,
    );
  }

  function startScale(event: PointerEvent, box: Rect, handle: Corner): void {
    const [, x, y] = CORNERS.find(([name]) => name === handle) as [Corner, number, number];

    // handles are drawn next to the box and grabbed somewhere around their middle
    const offset = { x: event.clientX - (box.x + box.width * x), y: event.clientY - (box.y + box.height * y) };

    follow(event, (client, e, list) => {
      const matrix = scaleFromHandle(box, handle, subtract(client, offset), {
        proportional: e.shiftKey,
        centred: e.altKey,
      });

      list.forEach((snapshot) => transformElement(snapshot, matrix, options.precision));
    });
  }

  function startRotate(event: PointerEvent, box: Rect): void {
    const centre = { x: box.x + box.width / 2, y: box.y + box.height / 2 };

    const start = { x: event.clientX, y: event.clientY };

    follow(event, (client, e, list) => {
      const angle = rotationAngle(centre, start, client, e.shiftKey ? (options.snap.angleDeg / 15) * SNAP : 0);

      list.forEach((snapshot) => transformElement(snapshot, around(centre, rotation(angle)), options.precision));
    });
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
  ];
}
