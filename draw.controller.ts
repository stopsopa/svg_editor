/**
 * Drawing tools: pen (rules in pen.lib.ts) and shapes made by dragging (shapes.lib.ts).
 * A new element gets paint from config and lands in the group which is entered now, or in the root.
 */
import { fromAbsolute, reverse, toAbsoluteSegments, type Anchor } from "./bezier.lib.ts";
import { localToScreen, localUnitsPerPx, screenToLocal, snapOnScreen } from "./coords.lib.ts";
import { distance, precisionFor, type Point } from "./geometry.lib.ts";
import { drawHandle, followPointer, svgElement, type Overlay } from "./overlay.lib.ts";
import { parsePath, toAbsolute, writePath } from "./pathdata.lib.ts";
import { penReduce, penStart, type PenEvent } from "./pen.lib.ts";
import { shapeFromDrag, type Attributes } from "./shapes.lib.ts";
import type { Shortcut } from "./shortcuts.lib.ts";

export type DrawTool = "pen" | "rect" | "ellipse" | "line";

export type DrawOptions = {
  overlay: {
    anchorSizePx: number;
    handleSizePx: number;
    hitTolerancePx: number;
    colors: { anchor: string; handle: string };
  };
  pointer: { clickTolerancePx: number };
  precision: { max: number; stepsPerPx: number };
  nodeType: { angleToleranceDeg: number; lengthTolerancePct: number };
  snap: { angleDeg: number };
  color: { defaultFill: string; defaultStroke: string };
  stroke: { defaultWidth: number; defaultLinecap: string; defaultLinejoin: string };
};

export type DrawHost = {
  overlay: Overlay;
  scope: () => SVGElement;
  /** path which can be continued from its end */
  selectedPath: () => SVGPathElement | null;
  tool: () => DrawTool | null;
  created: (element: SVGGraphicsElement) => void;
};

export type DrawController = {
  /** keys: enter, escape, backspace. false: nothing is being drawn */
  key: (type: "enter" | "escape" | "backspace") => boolean;
  /** another tool was chosen: what is drawn stays */
  finish: () => void;
  busy: () => boolean;
  destroy: () => void;
};

export function mountDraw(host: DrawHost, options: DrawOptions): DrawController {
  const { overlay, scope, selectedPath, tool, created } = host;

  const { anchorSizePx, handleSizePx, hitTolerancePx, colors } = options.overlay;

  const controller = new AbortController();

  const { signal } = controller;

  let pen = penStart();

  /** path continued from its end, instead of making a new one */
  let continued: { element: SVGPathElement; before: Anchor[]; flavour: string } | null = null;

  let mouse: Point | null = null;

  let preview: SVGGraphicsElement | null = null;

  // the new element is a child of the scope, so its coordinates are those of the scope
  const space = (): SVGGraphicsElement => scope() as SVGGraphicsElement;

  const toLocal = (client: Point): Point | null => screenToLocal(space(), client);

  const decimals = (): number => precisionFor(localUnitsPerPx(space()), options.precision);

  const paint = (): Attributes => ({
    fill: options.color.defaultFill,
    stroke: options.color.defaultStroke,
    "stroke-width": String(options.stroke.defaultWidth),
    "stroke-linecap": options.stroke.defaultLinecap,
    "stroke-linejoin": options.stroke.defaultLinejoin,
  });

  // ---- pen

  const dOf = (anchors: Anchor[], closed: boolean): string =>
    writePath(toAbsoluteSegments([{ anchors, closed, move: {}, close: {} }]), decimals()).d;

  function send(event: PenEvent): void {
    pen = penReduce(pen, event);

    if (pen.done !== undefined) {
      const result = pen.done;

      const target = continued;

      pen = penStart();

      continued = null;

      if (result) {
        const d = dOf(result[0].anchors, result[0].closed);

        if (target) {
          target.element.setAttribute("d", target.flavour + d);

          created(target.element);
        } else {
          const path = svgElement("path", { d, ...paint() });

          space().append(path);

          created(path);
        }
      }
    }

    overlay.redraw();
  }

  /** The mouse is over an end of the open path which is selected */
  function endUnder(client: Point): boolean {
    const element = selectedPath();

    if (!element || element.parentElement !== (scope() as Element) || element.hasAttribute("transform")) {
      return false;
    }

    const path = fromAbsolute(toAbsolute(parsePath(element.getAttribute("d") || "")), options.nodeType);

    const last = path.length - 1;

    const subpath = path[last];

    if (!subpath || subpath.closed) {
      return false;
    }

    const ends = [subpath.anchors[0], subpath.anchors[subpath.anchors.length - 1]].map((p) =>
      localToScreen(element, p),
    );

    const index = ends.findIndex((p) => p !== null && distance(p, client) <= hitTolerancePx);

    if (index === -1) {
      return false;
    }

    // drawing goes on from the last anchor, so from the beginning means backwards
    const anchors = (index === 0 ? reverse(path, last) : path)[last].anchors;

    const rest = writePath(toAbsoluteSegments(path.slice(0, last)), options.precision.max).d;

    continued = { element, before: anchors, flavour: rest === "" ? "" : `${rest} ` };

    pen = penStart(anchors.map((a) => ({ ...a, origin: null })));

    return true;
  }

  function penDown(event: PointerEvent): void {
    const client = { x: event.clientX, y: event.clientY };

    if (pen.anchors.length === 0 && endUnder(client)) {
      overlay.redraw();

      return;
    }

    const first = pen.anchors[0];

    const firstOnScreen = first && localToScreen(space(), first);

    const onFirst = !!firstOnScreen && pen.anchors.length > 1 && distance(firstOnScreen, client) <= hitTolerancePx;

    const last = pen.anchors[pen.anchors.length - 1];

    const at = event.shiftKey && last ? snapOnScreen(space(), last, client, options.snap.angleDeg) : toLocal(client);

    if (at === null) {
      return;
    }

    send({ type: "press", at, onFirst });

    const origin = onFirst ? first : pen.anchors[pen.anchors.length - 1];

    let dragging = false;

    followPointer(overlay.canvas, event, {
      move: (now, e) => {
        mouse = now;

        // trembling of the hand must not make tiny handles
        dragging = dragging || distance(now, client) > options.pointer.clickTolerancePx;

        const to = e.shiftKey ? snapOnScreen(space(), origin, now, options.snap.angleDeg) : toLocal(now);

        if (dragging && to) {
          send({ type: "drag", at: to, alone: e.altKey });
        }
      },
      end: () => send({ type: "release" }),
    });
  }

  function drawPen(g: SVGGElement): void {
    if (pen.anchors.length === 0) {
      return;
    }

    const place = (p: Point): Point => overlay.toOverlay(localToScreen(space(), p) as Point);

    const text = (p: Point): string => {
      const { x, y } = place(p);

      return `${x} ${y}`;
    };

    const { anchors } = pen;

    const line = (attributes: Record<string, string | number>): SVGPathElement =>
      svgElement("path", { fill: "none", stroke: colors.anchor, "stroke-width": 1.5, ...attributes });

    let d = `M${text(anchors[0])}`;

    anchors.slice(1).forEach((a, i) => {
      const from = anchors[i];

      d += a.arc ? `L${text(a)}` : `C${text(from.out || from)} ${text(a.in || a)} ${text(a)}`;
    });

    g.append(line({ d, "data-testid": "pen-path" }));

    const last = anchors[anchors.length - 1];

    if (mouse && pen.pressed === null) {
      const { x, y } = overlay.toOverlay(mouse);

      g.append(
        line({
          d: `M${text(last)}C${text(last.out || last)} ${x} ${y} ${x} ${y}`,
          "stroke-dasharray": "4 4",
          "data-testid": "rubber-band",
        }),
      );
    }

    for (const handle of [last.in, last.out]) {
      if (handle) {
        const [a, b] = [place(last), place(handle)];

        g.append(svgElement("line", { x1: a.x, y1: a.y, x2: b.x, y2: b.y, stroke: colors.handle }));

        g.append(svgElement("circle", { cx: b.x, cy: b.y, r: handleSizePx / 2, fill: "#fff", stroke: colors.handle }));
      }
    }

    anchors.forEach((a, i) => {
      const at = place(a);

      const closing =
        i === 0 && anchors.length > 1 && mouse !== null && distance(overlay.toOverlay(mouse), at) <= hitTolerancePx;

      drawHandle(g, {
        at,
        shape: "square",
        size: closing ? anchorSizePx * 1.5 : anchorSizePx,
        hitTolerance: 0,
        color: colors.anchor,
        filled: closing || i === anchors.length - 1,
        testid: `pen-anchor-${i}`,
      }).removeAttribute("data-hit");
    });
  }

  // ---- shapes

  function shapeDown(event: PointerEvent, name: "rect" | "ellipse" | "line"): void {
    const start = { x: event.clientX, y: event.clientY };

    const from = toLocal(start);

    if (from === null) {
      return;
    }

    const element = svgElement(name, paint());

    followPointer(overlay.canvas, event, {
      move: (client, e) => {
        const to = toLocal(client);

        if (to === null || (!preview && distance(client, start) <= options.pointer.clickTolerancePx)) {
          return;
        }

        if (!preview) {
          preview = element;

          space().append(element);
        }

        const attributes = shapeFromDrag(name, from, to, {
          constrain: e.shiftKey,
          centred: e.altKey,
          decimals: decimals(),
        });

        Object.entries(attributes).forEach(([key, value]) => element.setAttribute(key, value));
      },
      end: () => {
        // escape in the middle of drawing
        if (preview === element) {
          preview = null;

          created(element);
        }
      },
    });
  }

  function down(event: PointerEvent): void {
    const current = tool();

    if (event.button !== 0 || current === null) {
      return;
    }

    event.preventDefault();

    event.stopImmediatePropagation();

    if (current === "pen") {
      penDown(event);
    } else {
      shapeDown(event, current);
    }
  }

  overlay.canvas.addEventListener("pointerdown", down, { signal, capture: true });

  overlay.canvas.addEventListener(
    "pointermove",
    (event) => {
      mouse = { x: event.clientX, y: event.clientY };

      if (tool() === "pen" && pen.anchors.length > 0) {
        overlay.redraw();
      }
    },
    { signal },
  );

  overlay.layer("guides", drawPen);

  return {
    key: (type) => {
      if (preview && type === "escape") {
        preview.remove();

        preview = null;

        return true;
      }

      if (pen.anchors.length === 0) {
        return false;
      }

      if (type === "escape") {
        continued = null;
      }

      send({ type });

      return true;
    },
    finish: () => {
      if (pen.anchors.length > 0) {
        send({ type: "enter" });
      }
    },
    busy: () => pen.anchors.length > 0,
    destroy: () => {
      controller.abort();

      overlay.layer("guides", () => {});
    },
  };
}

export function drawShortcuts(current: () => DrawController | null): Shortcut[] {
  const gesture = (id: string, keys: string, action: string, explanation = ""): Shortcut => ({
    id,
    keys: [keys],
    context: "draw",
    action,
    explanation,
  });

  return [
    {
      id: "drawFinish",
      keys: ["Enter"],
      context: "draw",
      action: "finish the path",
      explanation: "leaves it open",
      run: () => current()?.key("enter"),
    },
    {
      id: "drawBack",
      keys: ["Backspace"],
      context: "draw",
      action: "remove the last point",
      run: () => current()?.key("backspace"),
    },
    gesture("drawCorner", "click", "corner", "pen: straight line to the new point"),
    gesture("drawCurve", "drag", "curve", "pen: pulls out handles. Shapes: size"),
    gesture("drawClose", "click first point", "close the path"),
    gesture("drawContinue", "click end of selected path", "continue it"),
    gesture("drawShift", "Shift+drag", "constrain", "square, circle, 45°"),
    gesture("drawAlt", "Alt+drag", "from the middle", "pen: moves only one handle"),
  ];
}
