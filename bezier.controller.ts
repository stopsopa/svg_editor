/**
 * The part of the bezier tool with the mouse: draws anchors and handles of one path on the overlay and turns gestures
 * into calls of bezier.lib.ts. No rules about points live here.
 *
 * Gestures (keys are registered by the page, see bezierShortcuts()):
 *   drag anchor / handle       move, with shift snapped to 45 degrees on the screen
 *   alt + drag handle          only this one, the anchor becomes a corner
 *   alt + drag anchor          pulls out a missing handle
 *   alt + click anchor         delete (ctrl + click also, not on mac where it is the right button)
 *   double click anchor        sharp <-> curved
 *   drag / double click line   new anchor
 *   click, shift + click       selection
 */
import {
  anchorOf,
  canHaveHandle,
  curvesTo,
  fromAbsolute,
  insertAnchor,
  moveAnchors,
  moveHandle,
  nearestSegment,
  neighbours,
  removeAnchors,
  removeHandle,
  setNodeType,
  toAbsoluteSegments,
  toggleSharp,
  type BezierPath,
  type NodeType,
  type Ref,
  type Side,
} from "./bezier.lib.ts";
import { localToScreen, localUnitsPerPx, screenMatrix, screenToLocal, snapOnScreen } from "./coords.lib.ts";
import { add, apply, distance, precisionFor, subtract, type Point } from "./geometry.lib.ts";
import { drawHandle, followPointer, svgElement, type Overlay } from "./overlay.lib.ts";
import { parsePath, toAbsolute, writePath, type WrittenPath } from "./pathdata.lib.ts";
import type { Shortcut } from "./shortcuts.lib.ts";

export type BezierOptions = {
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
  nudge: { small: number; big: number };
};

export type BezierEvents = {
  /** d was changed, also many times during one drag */
  onChange?: (written: WrittenPath) => void;
  /** one finished action of the user: one step of the history */
  onCommit?: () => void;
  onSelect?: () => void;
};

export type SelectedHandle = Ref & { side: Side };

export type BezierController = {
  path: () => BezierPath;
  selected: () => Ref[];
  selectedHandle: () => SelectedHandle | null;
  select: (refs: Ref[]) => void;
  selectAll: () => void;
  setType: (type: NodeType) => void;
  toggle: () => void;
  removeSelected: () => void;
  nudge: (direction: Point) => void;
  /** any other operation of bezier.lib.ts as one action of the user */
  apply: (change: (path: BezierPath) => BezierPath) => void;
  /** d was changed by somebody else */
  reload: () => void;
  destroy: () => void;
};

const sameRef = (a: Ref, b: Ref): boolean => a.sub === b.sub && a.index === b.index;

export function mountBezier(
  overlay: Overlay,
  element: SVGPathElement,
  options: BezierOptions,
  events: BezierEvents = {},
): BezierController {
  const { anchorSizePx, handleSizePx, hitTolerancePx, colors } = options.overlay;

  let path: BezierPath = [];

  let selection: Ref[] = [];

  let handle: SelectedHandle | null = null;

  const controller = new AbortController();

  const { signal } = controller;

  function reload(): void {
    path = fromAbsolute(toAbsolute(parsePath(element.getAttribute("d") || "")), options.nodeType);

    const exists = (ref: Ref): boolean => path[ref.sub]?.anchors[ref.index] !== undefined;

    selection = selection.filter(exists);

    handle = handle && exists(handle) && anchorOf(path, handle)[handle.side] !== null ? handle : null;

    overlay.redraw();

    events.onSelect?.();
  }

  /** types chosen by the user live in the model, so it is kept and not read again from d */
  function write(next: BezierPath): void {
    path = next;

    const written = writePath(toAbsoluteSegments(path), precisionFor(localUnitsPerPx(element), options.precision));

    element.setAttribute("d", written.d);

    // origins point to pieces of the old text, the next edit has to start from the new one
    const fresh = fromAbsolute(toAbsolute(parsePath(written.d)), options.nodeType);

    if (fresh.length === path.length && fresh.every((s, i) => s.anchors.length === path[i].anchors.length)) {
      path = path.map((subpath, sub) => ({
        ...fresh[sub],
        anchors: subpath.anchors.map((a, i) => ({
          ...fresh[sub].anchors[i],
          type: keepType(a.type, fresh[sub].anchors[i]),
        })),
      }));
    } else {
      path = fresh;

      selection = [];

      handle = null;
    }

    events.onChange?.(written);

    overlay.flush();
  }

  const keepType = (type: NodeType, fresh: { in: Point | null; out: Point | null }): NodeType =>
    fresh.in && fresh.out ? type : "corner";

  function commit(next: BezierPath): void {
    write(next);

    events.onCommit?.();

    events.onSelect?.();
  }

  function select(refs: Ref[], selectedHandle: SelectedHandle | null = null): void {
    selection = refs;

    handle = selectedHandle;

    overlay.redraw();

    events.onSelect?.();
  }

  // ---- drawing

  function draw(g: SVGGElement): void {
    const matrix = screenMatrix(element);

    if (matrix === null) {
      return;
    }

    const place = (p: Point): Point => overlay.toOverlay(apply(matrix, p));

    const text = (p: Point): string => {
      const { x, y } = place(p);

      return `${x} ${y}`;
    };

    path.forEach(({ anchors }, sub) =>
      anchors.forEach((_, index) => {
        const curves = curvesTo(path, { sub, index });

        if (curves.length > 0) {
          const d = curves.map((c) => `C${text(c[1])} ${text(c[2])} ${text(c[3])}`).join("");

          const start = `M${text(curves[0][0])}`;

          g.append(
            svgElement("path", { d: start + d, fill: "none", stroke: colors.anchor, "stroke-width": 1 }),
            svgElement("path", {
              d: start + d,
              fill: "none",
              stroke: "transparent",
              "stroke-width": hitTolerancePx * 2,
              "data-hit": "segment",
              "data-ref": `${sub}.${index}`,
              "data-testid": `segment-${sub}-${index}`,
            }),
          );
        }
      }),
    );

    // handles of selected anchors and those of neighbours which shape the same segments
    const shown: SelectedHandle[] = [];

    const show = (ref: Ref, side: Side): void => {
      if (anchorOf(path, ref)[side] !== null && !shown.some((h) => sameRef(h, ref) && h.side === side)) {
        shown.push({ ...ref, side });
      }
    };

    for (const ref of selection) {
      const near = neighbours(path, ref);

      show(ref, "in");

      show(ref, "out");

      if (near.in !== null) {
        show({ sub: ref.sub, index: near.in }, "out");
      }

      if (near.out !== null) {
        show({ sub: ref.sub, index: near.out }, "in");
      }
    }

    for (const { sub, index, side } of shown) {
      const anchor = path[sub].anchors[index];

      const from = place(anchor);

      const to = place(anchor[side] as Point);

      g.append(
        svgElement("line", { x1: from.x, y1: from.y, x2: to.x, y2: to.y, stroke: colors.handle, "stroke-width": 1 }),
      );
    }

    path.forEach(({ anchors }, sub) =>
      anchors.forEach((anchor, index) => {
        const shapes = { symmetric: "diamond", smooth: "circle", corner: "square" } as const;

        const mark = drawHandle(g, {
          at: place(anchor),
          shape: shapes[anchor.type],
          size: anchorSizePx,
          hitTolerance: hitTolerancePx,
          color: colors.anchor,
          filled: selection.some((r) => sameRef(r, { sub, index })),
          testid: `anchor-${sub}-${index}`,
        });

        mark.dataset.hit = "anchor";

        mark.dataset.ref = `${sub}.${index}`;

        mark.dataset.type = anchor.type;
      }),
    );

    for (const { sub, index, side } of shown) {
      const mark = drawHandle(g, {
        at: place(path[sub].anchors[index][side] as Point),
        shape: "circle",
        size: handleSizePx,
        hitTolerance: hitTolerancePx,
        color: colors.handle,
        filled: handle !== null && sameRef(handle, { sub, index }) && handle.side === side,
        testid: `handle-${sub}-${index}-${side}`,
      });

      mark.dataset.hit = "handle";

      mark.dataset.ref = `${sub}.${index}`;

      mark.dataset.side = side;
    }
  }

  // ---- mouse

  type Target = { kind: "anchor" | "handle" | "segment"; ref: Ref; side: Side };

  function targetOf(event: MouseEvent): Target | null {
    // elements are drawn again after every change, so event.target of a double click can be already gone
    const found = document
      .elementsFromPoint(event.clientX, event.clientY)
      .find((e) => overlay.svg.contains(e))
      ?.closest<SVGElement>("[data-ref]");

    if (!found) {
      return null;
    }

    const [sub, index] = (found.dataset.ref as string).split(".").map(Number);

    return { kind: found.dataset.hit as Target["kind"], ref: { sub, index }, side: found.dataset.side as Side };
  }

  const isDelete = (event: MouseEvent): boolean => event.altKey || (event.ctrlKey && !/mac/i.test(navigator.platform));

  function snapped(origin: Point, client: Point, event: PointerEvent): Point | null {
    return event.shiftKey
      ? snapOnScreen(element, origin, client, options.snap.angleDeg)
      : screenToLocal(element, client);
  }

  function down(event: PointerEvent): void {
    const target = event.button === 0 ? targetOf(event) : null;

    if (target === null) {
      return;
    }

    event.stopPropagation();

    const startClient = { x: event.clientX, y: event.clientY };

    const start = path;

    let { ref } = target;

    const alone = event.altKey;

    let dragging = false;

    let begin = start;

    // chosen when the mouse really starts to move, a click must not change anything
    let step: ((client: Point, e: PointerEvent) => BezierPath) | null = null;

    // the mouse rarely hits the exact centre, without this the point would jump at the first movement
    const grabbed = (p: Point): Point => subtract(startClient, localToScreen(element, p) as Point);

    if (target.kind === "anchor") {
      const already = selection.some((r) => sameRef(r, ref));

      if (event.shiftKey) {
        select(already ? selection.filter((r) => !sameRef(r, ref)) : [...selection, ref]);
      } else if (!already) {
        select([ref]);
      } else {
        select(selection);
      }
    } else if (target.kind === "handle") {
      select(selection, { ...ref, side: target.side });
    }

    function prepare(): void {
      if (target?.kind === "segment") {
        const local = screenToLocal(element, startClient);

        const hit = local && nearestSegment(start, local);

        if (!hit) {
          return;
        }

        const inserted = insertAnchor(start, hit.ref, hit.t);

        begin = inserted.path;

        ref = inserted.ref;

        selection = [ref];

        handle = null;
      }

      const anchor = anchorOf(begin, ref);

      if (target?.kind === "handle") {
        const { side } = target;

        const offset = grabbed(anchor[side] as Point);

        step = (client, e) => {
          const to = snapped(anchor, subtract(client, offset), e);

          return to ? moveHandle(begin, ref, side, to, alone || e.altKey) : begin;
        };

        return;
      }

      if (target?.kind === "anchor" && alone) {
        const side = (["out", "in"] as const).find((s) => anchor[s] === null && canHaveHandle(begin, ref, s));

        if (side) {
          handle = { ...ref, side };

          selection = [ref];

          step = (client, e) => {
            const to = snapped(anchor, client, e);

            return to ? moveHandle(begin, ref, side, to, true) : begin;
          };
        }

        return;
      }

      const offset = grabbed(anchor);

      const moving = selection.some((r) => sameRef(r, ref)) ? selection : [ref];

      step = (client, e) => {
        const to = snapped(anchor, subtract(client, offset), e);

        return to ? moveAnchors(begin, moving, subtract(to, anchor)) : begin;
      };
    }

    followPointer(overlay.canvas, event, {
      move: (client, e) => {
        if (!dragging) {
          if (distance(client, startClient) <= options.pointer.clickTolerancePx) {
            return;
          }

          dragging = true;

          prepare();
        }

        if (step) {
          write(step(client, e));
        }
      },
      end: () => {
        if (dragging) {
          if (step) {
            events.onCommit?.();

            events.onSelect?.();
          }
        } else if (target.kind === "anchor" && isDelete(event)) {
          selection = [];

          commit(removeAnchors(path, [ref]));
        }
      },
    });
  }

  function doubleClick(event: MouseEvent): void {
    const target = targetOf(event);

    if (target === null || event.altKey) {
      return;
    }

    event.stopPropagation();

    if (target.kind === "anchor") {
      selection = [target.ref];

      handle = null;

      commit(toggleSharp(path, target.ref));
    } else if (target.kind === "segment") {
      const local = screenToLocal(element, { x: event.clientX, y: event.clientY });

      const hit = local && nearestSegment(path, local);

      if (hit) {
        const inserted = insertAnchor(path, hit.ref, hit.t);

        selection = [inserted.ref];

        handle = null;

        commit(inserted.path);
      }
    }
  }

  overlay.svg.addEventListener("pointerdown", down, { signal });

  // on the canvas: it has captured the pointer, so it is the target of clicks
  overlay.canvas.addEventListener("dblclick", doubleClick, { signal });

  overlay.layer("tool", draw);

  reload();

  return {
    path: () => path,
    selected: () => selection,
    selectedHandle: () => handle,
    select: (refs) => select(refs),
    selectAll: () => select(path.flatMap(({ anchors }, sub) => anchors.map((_, index) => ({ sub, index })))),
    setType: (type) => {
      if (selection.length > 0) {
        commit(
          selection.reduce(
            (all, ref) => setNodeType(all, ref, type, handle && sameRef(handle, ref) ? handle.side : null),
            path,
          ),
        );
      }
    },
    toggle: () => {
      if (selection.length > 0) {
        commit(selection.reduce(toggleSharp, path));
      }
    },
    removeSelected: () => {
      if (handle) {
        const { side, ...ref } = handle;

        handle = null;

        commit(removeHandle(path, ref, side));
      } else if (selection.length > 0) {
        const refs = selection;

        selection = [];

        commit(removeAnchors(path, refs));
      }
    },
    nudge: (direction) => {
      if (handle) {
        const { side, ...ref } = handle;

        commit(moveHandle(path, ref, side, add(anchorOf(path, ref)[side] as Point, direction)));
      } else if (selection.length > 0) {
        commit(moveAnchors(path, selection, direction));
      }
    },
    apply: (change) => commit(change(path)),
    reload,
    destroy: () => {
      controller.abort();

      overlay.layer("tool", () => {});
    },
  };
}

/** Shortcuts of the tool. current: the controller is created again for every edited path */
export function bezierShortcuts(current: () => BezierController | null, options: BezierOptions): Shortcut[] {
  const { small, big } = options.nudge;

  const arrows = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] } as const;

  const nudge =
    (size: number) =>
    (event: KeyboardEvent): void => {
      const [x, y] = arrows[event.key as keyof typeof arrows];

      current()?.nudge({ x: x * size, y: y * size });
    };

  const type = (id: string, key: string, name: NodeType, explanation: string): Shortcut => ({
    id,
    keys: [key],
    context: "node",
    action: `${name} anchor`,
    explanation,
    run: () => current()?.setType(name),
  });

  const gesture = (id: string, keys: string, action: string, explanation: string): Shortcut => ({
    id,
    keys: [keys],
    context: "node",
    action,
    explanation,
  });

  return [
    type("nodeSymmetric", "1", "symmetric", "both handles in one line, equal lengths"),
    type("nodeSmooth", "2", "smooth", "both handles in one line, each has its own length"),
    type("nodeCorner", "3", "corner", "handles don't affect each other"),
    {
      id: "nodeDelete",
      keys: ["Delete", "Backspace"],
      context: "node",
      action: "delete anchor or handle",
      explanation: "without a handle this side of the anchor becomes straight",
      run: () => current()?.removeSelected(),
    },
    {
      id: "nodeAll",
      keys: ["Mod+A"],
      context: "node",
      action: "select all anchors",
      overridesBrowser: true,
      run: () => current()?.selectAll(),
    },
    {
      id: "nodeNudge",
      keys: Object.keys(arrows),
      context: "node",
      action: "move selected anchors",
      explanation: `by ${small}`,
      fixed: true,
      run: nudge(small),
    },
    {
      id: "nodeNudgeBig",
      keys: Object.keys(arrows).map((key) => `Shift+${key}`),
      context: "node",
      action: "move selected anchors more",
      explanation: `by ${big}`,
      fixed: true,
      run: nudge(big),
    },
    gesture("nodeToggle", "double click anchor", "sharp ↔ curved", "no handles ↔ symmetric handles"),
    gesture("nodeInsert", "drag line", "new anchor", "or double click the line, the shape stays the same"),
    gesture("nodeAltClick", "Alt+click anchor", "delete anchor", "also ⌃ click on Windows and Linux"),
    gesture("nodeAltHandle", "Alt+drag handle", "move only one handle", "the anchor becomes a corner"),
    gesture("nodeAltAnchor", "Alt+drag anchor", "pull out a missing handle", ""),
    gesture("nodeShift", "Shift+drag", "snap to 45°", "measured on the screen"),
    gesture("nodeSelect", "Shift+click anchor", "add to selection", ""),
  ];
}
