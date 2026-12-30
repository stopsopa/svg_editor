/**
 * Resizing the frame of the document (viewBox) with the mouse. The drawing stays in place on the screen, only the
 * frame around it moves. Maths is in viewport.lib.ts, the switch is in viewport.panel.ts.
 */
import { formatNumber, invert, type Rect } from "./geometry.lib.ts";
import { drawHandle, followPointer, type Overlay } from "./overlay.lib.ts";
import { parseLength, parseViewBox, resizeBox, type Edge, type Viewport } from "./viewport.lib.ts";

export type FrameHost = {
  overlay: Overlay;
  viewport: Viewport;
  root: () => SVGSVGElement;
  /** finished: end of the drag, one step of the history */
  changed: (finished: boolean) => void;
};

const EDGES: [Edge, number, number][] = [
  ["nw", 0, 0],
  ["n", 0.5, 0],
  ["ne", 1, 0],
  ["e", 1, 0.5],
  ["se", 1, 1],
  ["s", 0.5, 1],
  ["sw", 0, 1],
  ["w", 0, 0.5],
];

export function mountFrame(
  { overlay, viewport, root, changed }: FrameHost,
  options: { handleSizePx: number; hitTolerancePx: number; color: string },
): { set: (on: boolean) => void } {
  let on = false;

  const text = (n: number): string => formatNumber(n, 3);

  function start(event: PointerEvent, edge: Edge): void {
    event.stopPropagation();

    const element = root();

    const { rect } = viewport.frame();

    // a document without viewBox gets one, equal to the frame it had
    const box = parseViewBox(element.getAttribute("viewBox")) || rect;

    const matrix = element.getScreenCTM();

    const inverse = matrix && invert(matrix);

    if (!inverse) {
      return;
    }

    const from = { x: event.clientX, y: event.clientY };

    const [width, height] = ["width", "height"].map((name) => parseLength(element.getAttribute(name)));

    let moved = false;

    const write = (next: Rect): void => {
      element.setAttribute("viewBox", [next.x, next.y, next.width, next.height].map(text).join(" "));

      // size on a page keeps the same scale, otherwise the drawing would be stretched or get empty sides
      if (width) {
        element.setAttribute("width", text((width / box.width) * next.width));
      }

      if (height) {
        element.setAttribute("height", text((height / box.height) * next.height));
      }
    };

    followPointer(overlay.canvas, event, {
      move: (client, e) => {
        const delta = { x: (client.x - from.x) * inverse.a, y: (client.y - from.y) * inverse.d };

        moved = true;

        // whole units are what one wants in an icon, alt gives any numbers
        viewport.still(() => write(resizeBox(box, edge, delta, e.altKey ? (n) => n : Math.round)));

        changed(false);

        overlay.flush();
      },
      end: () => {
        if (moved) {
          changed(true);
        }
      },
    });
  }

  overlay.layer("frame", (g) => {
    if (!on) {
      return;
    }

    const { rect } = viewport.frame();

    const { x, y, zoom } = viewport.view();

    for (const [edge, dx, dy] of EDGES) {
      const handle = drawHandle(g, {
        at: { x: (rect.x + rect.width * dx - x) * zoom, y: (rect.y + rect.height * dy - y) * zoom },
        shape: "square",
        size: options.handleSizePx + 3,
        hitTolerance: options.hitTolerancePx + 3,
        color: options.color,
        filled: true,
        testid: `frame-${edge}`,
      });

      handle.addEventListener("pointerdown", (event) => start(event, edge));
    }
  });

  return {
    set: (value) => {
      on = value;

      overlay.redraw();
    },
  };
}
