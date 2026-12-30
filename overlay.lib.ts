/**
 * Overlay: the layer where everything the editor draws ABOUT the artwork lives - anchor dots, handle lines,
 * selection boxes, canvas border, guides (PLAN.md section 4.6). Think of a sheet of glass laid over the drawing:
 * it shows where things are and gives the mouse something to grab, but it is not part of the picture
 * and must never end up in the file.
 *
 * It is a separate <svg> stacked exactly over the artwork, living in screen pixels (1 unit = 1 px, no viewBox).
 * Positions come from coords.lib.ts (client pixels), sizes from config in pixels.
 *
 * Errors this layout prevents (each demonstrated and measured on overlay.html):
 *   O1 editor graphics leak into the file     O6 styles of the user's svg repaint the editor
 *   O2 a text edit (morph) wipes the handles  O7 drag stops at the edge of the canvas
 *   O3 handles change size with zoom          O8 hit area too small
 *   O4 handles get deformed by transforms     O9 drift: artwork moved, overlay not redrawn
 *   O5 handles hidden under shapes / clipped
 *
 * How:
 *   - nothing is ever inserted into the artwork (O1, O2), overlay is another element above it (O5)
 *   - sizes are pixels (O3, O4); every visible mark has a bigger invisible hit zone (O8)
 *   - overlay root ignores the pointer, only hit zones take it: a click on empty overlay reaches the artwork
 *   - looks are set as inline !important styles, so no style sheet can repaint them (O6);
 *     artwork can be hosted in a shadow root (createArtworkRoot) so its <style> stays inside
 *   - capturePointer() uses Pointer Events with capture: a drag goes on outside of the canvas (O7)
 *   - one redraw() for everything, coalesced to one per animation frame, called on every cause of movement (O9)
 *
 * Usage:
 *
 *   const overlay = mountOverlay(canvas, config.overlay);
 *   overlay.layer("bezier", (g, ctx) => {
 *     const screen = localToScreen(path, anchor);                 // coords.lib.ts
 *     if (screen !== null) drawAnchor(g, ctx, screen, { testId: "anchor-0" });
 *   });
 *   overlay.redraw();   // after anything moved: document change, selection, zoom, pan
 */
import type { Point } from "./geometry.lib.ts";

export type OverlayOptions = {
  anchorSizePx: number;
  handleSizePx: number;
  hitTolerancePx: number;
  colors: { anchor: string; handle: string; selection: string; guide: string; canvasBorder: string };
};

// fixed order = drawing order, later ones are on top
export const layerNames = ["viewport", "selection", "transform", "bezier", "pen", "guides"] as const;

export type LayerName = (typeof layerNames)[number];

export type AnchorShape = "circle" | "square" | "diamond";

// ---------------------------------------------------------------------------------------------------------
// pure core
// ---------------------------------------------------------------------------------------------------------

/**
 * Client pixels -> coordinates of the overlay svg (its top left corner is 0,0).
 */
export function toOverlayPoint(client: Point, rect: { left: number; top: number }): Point {
  return { x: client.x - rect.left, y: client.y - rect.top };
}

/**
 * Radius of the invisible hit zone around a mark: never smaller than the mark itself.
 */
export function hitRadius(sizePx: number, tolerancePx: number): number {
  return Math.max(sizePx / 2, tolerancePx);
}

/**
 * Outline of an anchor mark as path data, in overlay coordinates. size = full width in pixels.
 * Shape encodes the node type: diamond = symmetric, circle = smooth, square = corner (PLAN.md section 5).
 */
export function anchorOutline(shape: AnchorShape, center: Point, size: number): string {
  const r = size / 2;

  const { x, y } = center;

  if (shape === "square") {
    return `M${x - r} ${y - r} H${x + r} V${y + r} H${x - r} Z`;
  }

  if (shape === "diamond") {
    const d = r * 1.25;

    return `M${x} ${y - d} L${x + d} ${y} L${x} ${y + d} L${x - d} ${y} Z`;
  }

  return `M${x - r} ${y} A${r} ${r} 0 1 0 ${x + r} ${y} A${r} ${r} 0 1 0 ${x - r} ${y} Z`;
}

export type Scheduler = { schedule: () => void; flush: () => void; cancel: () => void; pending: () => boolean };

/**
 * Coalesces any number of schedule() calls into one run per frame.
 * request / cancelRequest are injected (requestAnimationFrame in the browser, a fake in tests).
 */
export function createScheduler(
  run: () => void,
  request: (callback: () => void) => number,
  cancelRequest: (handle: number) => void,
): Scheduler {
  let handle: number | null = null;

  function fire(): void {
    handle = null;

    run();
  }

  return {
    schedule: () => {
      if (handle === null) {
        handle = request(fire);
      }
    },
    flush: () => {
      if (handle !== null) {
        cancelRequest(handle);
      }

      fire();
    },
    cancel: () => {
      if (handle !== null) {
        cancelRequest(handle);

        handle = null;
      }
    },
    pending: () => handle !== null,
  };
}

// ---------------------------------------------------------------------------------------------------------
// controller (browser)
// ---------------------------------------------------------------------------------------------------------

const SVG = "http://www.w3.org/2000/svg";

export type DrawContext = {
  options: OverlayOptions;
  // client pixels -> overlay coordinates
  toOverlay: (client: Point) => Point;
};

export type DrawLayer = (group: SVGGElement, context: DrawContext) => void;

export type Overlay = {
  root: SVGSVGElement;
  // registers (or with null removes) the function drawing given layer. Each tool owns one layer.
  layer: (name: LayerName, draw: DrawLayer | null) => void;
  // schedules one redraw in the next animation frame
  redraw: () => void;
  // redraws at once (used when the artwork was mutated in this very frame, e.g. during a drag)
  redrawNow: () => void;
  destroy: () => void;
};

function create(tag: string): SVGElement {
  return document.createElementNS(SVG, tag);
}

/**
 * Sets looks as inline !important styles: stronger than any rule of any style sheet (O6).
 */
function paint(element: SVGElement, styles: Record<string, string>): void {
  for (const [name, value] of Object.entries(styles)) {
    element.style.setProperty(name, value, "important");
  }
}

/**
 * Creates the overlay svg as the last child of canvas, covering it exactly.
 * canvas: the positioned box shared by artwork and overlay (gets position: relative when it is static).
 */
export function mountOverlay(canvas: HTMLElement, options: OverlayOptions): Overlay {
  if (getComputedStyle(canvas).position === "static") {
    canvas.style.position = "relative";
  }

  const root = create("svg") as SVGSVGElement;

  root.setAttribute("data-overlay", "");

  paint(root, {
    position: "absolute",
    left: "0",
    top: "0",
    width: "100%",
    height: "100%",
    overflow: "visible",
    "pointer-events": "none",
    display: "block",
  });

  const groups = new Map<LayerName, SVGGElement>();

  const draws = new Map<LayerName, DrawLayer>();

  for (const name of layerNames) {
    const group = create("g") as SVGGElement;

    group.setAttribute("data-layer", name);

    groups.set(name, group);

    root.append(group);
  }

  canvas.append(root);

  function drawAll(): void {
    const rect = root.getBoundingClientRect();

    const context: DrawContext = { options, toOverlay: (client) => toOverlayPoint(client, rect) };

    for (const name of layerNames) {
      const group = groups.get(name) as SVGGElement;

      const draw = draws.get(name);

      group.replaceChildren();

      if (draw !== undefined) {
        draw(group, context);
      }
    }
  }

  const scheduler = createScheduler(
    drawAll,
    (callback) => requestAnimationFrame(callback),
    (handle) => cancelAnimationFrame(handle),
  );

  const observer = new ResizeObserver(() => scheduler.schedule());

  observer.observe(canvas);

  const onResize = (): void => scheduler.schedule();

  window.addEventListener("resize", onResize);

  return {
    root,
    layer: (name, draw) => {
      if (draw === null) {
        draws.delete(name);
      } else {
        draws.set(name, draw);
      }

      scheduler.schedule();
    },
    redraw: () => scheduler.schedule(),
    redrawNow: () => scheduler.flush(),
    destroy: () => {
      scheduler.cancel();

      observer.disconnect();

      window.removeEventListener("resize", onResize);

      root.remove();
    },
  };
}

export type MarkOptions = {
  // "anchor" (default) or the smaller "handle"
  kind?: "anchor" | "handle";
  shape?: AnchorShape;
  selected?: boolean;
  // data-testid of the visible mark; the hit zone gets `${testId}-hit`
  testId?: string;
};

/**
 * Draws a mark (anchor or handle) at given client position: the visible shape of constant pixel size
 * and a bigger invisible hit zone, which is the only part taking the pointer (O8).
 * Returns the group; listen for pointer events on it (see capturePointer).
 */
export function drawAnchor(group: SVGGElement, context: DrawContext, client: Point, options: MarkOptions = {}): SVGGElement {
  const { options: config } = context;

  const kind = options.kind || "anchor";

  const size = kind === "anchor" ? config.anchorSizePx : config.handleSizePx;

  const color = kind === "anchor" ? config.colors.anchor : config.colors.handle;

  const center = context.toOverlay(client);

  const mark = create("g") as SVGGElement;

  mark.setAttribute("data-mark", kind);

  const hit = create("circle");

  hit.setAttribute("cx", String(center.x));

  hit.setAttribute("cy", String(center.y));

  hit.setAttribute("r", String(hitRadius(size, config.hitTolerancePx)));

  paint(hit, { fill: "transparent", stroke: "none", "pointer-events": "all", cursor: "pointer", display: "inline", opacity: "1" });

  const visible = create("path");

  visible.setAttribute("d", anchorOutline(options.shape || "circle", center, size));

  paint(visible, {
    fill: options.selected ? color : "#ffffff",
    stroke: color,
    "stroke-width": "1.5",
    "pointer-events": "none",
    display: "inline",
    opacity: "1",
    visibility: "visible",
  });

  // readable by tests and by anything which wants to know what the mark says
  visible.setAttribute("data-shape", options.shape || "circle");

  visible.setAttribute("data-selected", options.selected ? "true" : "false");

  if (options.testId) {
    visible.setAttribute("data-testid", options.testId);

    hit.setAttribute("data-testid", `${options.testId}-hit`);
  }

  mark.append(hit, visible);

  group.append(mark);

  return mark;
}

/**
 * Thin line between two client positions (handle line, guide).
 */
export function drawLine(group: SVGGElement, context: DrawContext, from: Point, to: Point, options: { color?: string; testId?: string } = {}): SVGElement {
  const a = context.toOverlay(from);

  const b = context.toOverlay(to);

  const line = create("line");

  line.setAttribute("x1", String(a.x));

  line.setAttribute("y1", String(a.y));

  line.setAttribute("x2", String(b.x));

  line.setAttribute("y2", String(b.y));

  paint(line, {
    stroke: options.color || context.options.colors.handle,
    "stroke-width": "1",
    fill: "none",
    "pointer-events": "none",
    display: "inline",
    opacity: "1",
    visibility: "visible",
  });

  if (options.testId) {
    line.setAttribute("data-testid", options.testId);
  }

  group.append(line);

  return line;
}

/**
 * Outline given by its corners in client pixels, in order (a box which may be rotated or skewed on screen).
 */
export function drawOutline(group: SVGGElement, context: DrawContext, corners: Point[], options: { color?: string; dashed?: boolean; testId?: string } = {}): SVGElement {
  const points = corners.map((corner) => context.toOverlay(corner));

  const outline = create("polygon");

  outline.setAttribute("points", points.map((point) => `${point.x},${point.y}`).join(" "));

  paint(outline, {
    stroke: options.color || context.options.colors.selection,
    "stroke-width": "1",
    "stroke-dasharray": options.dashed ? "4 3" : "none",
    fill: "none",
    "pointer-events": "none",
    display: "inline",
    opacity: "1",
    visibility: "visible",
  });

  if (options.testId) {
    outline.setAttribute("data-testid", options.testId);
  }

  group.append(outline);

  return outline;
}

export type PointerHandlers = {
  // return false to refuse the drag
  start?: (event: PointerEvent) => boolean | void;
  move?: (event: PointerEvent) => void;
  end?: (event: PointerEvent) => void;
};

/**
 * Drag handling with Pointer Events and capture, one code path for mouse, pen and touch (O7):
 * after pointerdown on target every move and the final up are delivered to it, also when the pointer
 * is outside of the canvas or of the window. Listeners are put on a stable element (the overlay root
 * or a layer group), because marks are recreated on every redraw.
 *
 * filter: called on pointerdown, returns true when the event should start a drag (e.g. its target is a hit zone).
 * Returns function removing the listeners.
 */
export function capturePointer(target: Element, filter: (event: PointerEvent) => boolean, handlers: PointerHandlers): () => void {
  let active: number | null = null;

  const captureElement = target as Element & {
    setPointerCapture: (id: number) => void;
    releasePointerCapture: (id: number) => void;
    hasPointerCapture: (id: number) => boolean;
  };

  function down(event: Event): void {
    const pointer = event as PointerEvent;

    if (active !== null || pointer.button !== 0 || !filter(pointer)) {
      return;
    }

    if (handlers.start !== undefined && handlers.start(pointer) === false) {
      return;
    }

    active = pointer.pointerId;

    captureElement.setPointerCapture(pointer.pointerId);

    pointer.preventDefault();
  }

  function move(event: Event): void {
    const pointer = event as PointerEvent;

    if (active === pointer.pointerId && handlers.move !== undefined) {
      handlers.move(pointer);
    }
  }

  function up(event: Event): void {
    const pointer = event as PointerEvent;

    if (active !== pointer.pointerId) {
      return;
    }

    active = null;

    if (captureElement.hasPointerCapture(pointer.pointerId)) {
      captureElement.releasePointerCapture(pointer.pointerId);
    }

    if (handlers.end !== undefined) {
      handlers.end(pointer);
    }
  }

  target.addEventListener("pointerdown", down);

  target.addEventListener("pointermove", move);

  target.addEventListener("pointerup", up);

  target.addEventListener("pointercancel", up);

  return () => {
    target.removeEventListener("pointerdown", down);

    target.removeEventListener("pointermove", move);

    target.removeEventListener("pointerup", up);

    target.removeEventListener("pointercancel", up);
  };
}

/**
 * Hosts the artwork in a shadow root, so style sheets of the user's svg cannot reach the editor
 * and styles of the editor cannot reach the artwork (O6). Put the artwork <svg> into the returned root.
 */
export function createArtworkRoot(host: HTMLElement): ShadowRoot {
  if (host.shadowRoot !== null) {
    return host.shadowRoot;
  }

  return host.attachShadow({ mode: "open" });
}
