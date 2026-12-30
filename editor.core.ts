/**
 * The canvas of the editor with all its tools, without panels around it.
 *
 * index.ts adds the source, layers and side panels. Case study pages of single tools mount exactly the same core, so
 * what is tested there is what works in the editor. Only connections live here, rules are in *.lib.ts.
 */
import { createActions, type Action, type Actions } from "./actions.lib.ts";
import { bezierShortcuts, mountBezier, type BezierController } from "./bezier.controller.ts";
import { mountClipboard } from "./clipboard.controller.ts";
import type { Config } from "./config.ts";
import { drawShortcuts, mountDraw, type DrawTool } from "./draw.controller.ts";
import { refreshEffect } from "./filter.panel.ts";
import { scaling, unionBox, type Matrix } from "./geometry.lib.ts";
import { mountSelect, selectShortcuts } from "./select.controller.ts";
import {
  cloneWithNewIds,
  groupElements,
  isGraphics,
  refuseUngroup,
  reorder,
  ungroupElement,
  type Direction,
} from "./selection.lib.ts";
import { isPrimitive } from "./shapes.lib.ts";
import { createShortcuts, isMac, trackHeld, type Context, type Registry } from "./shortcuts.lib.ts";
import {
  applyTransform,
  around,
  changeElement,
  moveElement,
  partsOf,
  replaceWithPath,
  screenBox,
  takeSnapshot,
} from "./transform.lib.ts";
import type { ViewSettings } from "./viewport.lib.ts";
import { createWorkspace, isLockedIn, type Workspace } from "./workspace.ts";

export type Tool = "select" | "node" | "text" | DrawTool;

export type Editor = Workspace & {
  tool: () => Tool;
  setTool: (tool: Tool) => void;
  bezier: () => BezierController | null;
  shortcuts: Registry;
  actions: Actions;
  contexts: () => Context[];
  /** keyboard goes to the canvas */
  focus: () => void;
  /** tool or anything about it has changed */
  onTool: (listener: () => void) => void;
  /** double click on an element no core tool opens (text) */
  onOpen: (listener: (element: SVGGraphicsElement) => boolean) => void;
};

export type EditorOptions = {
  text: string;
  settings?: ViewSettings;
  announce?: (message: string) => void;
  /** something was done, and there is another thing the user could have meant */
  offer?: (message: string, label: string, run: () => void) => void;
  /** first tool, select when not given */
  tool?: Tool;
};

export function createEditor(canvas: HTMLElement, config: Config, options: EditorOptions): Editor {
  const workspace = createWorkspace(canvas, config, options.text, options.settings);

  const { overlay, doc, selection, viewport } = workspace;

  /** area of an effect depends on the shape, so it has to follow every change of it */
  const changed = (finished = true): void => {
    selection.elements().forEach((e) => refreshEffect(doc.root(), e));

    workspace.changed(finished);
  };

  const isLocked = isLockedIn(workspace);

  let tool: Tool = options.tool || "select";

  let bezier: BezierController | null = null;

  let edited: SVGPathElement | null = null;

  const toolListeners = new Set<() => void>();

  const openers = new Set<(element: SVGGraphicsElement) => boolean>();

  canvas.tabIndex = 0;

  const focus = (): void => canvas.focus({ preventScroll: true });

  const hasFocus = (): boolean => canvas.contains(document.activeElement);

  // before any tool: they cancel the event, and a cancelled one doesn't move the focus on its own
  canvas.addEventListener(
    "pointerdown",
    (event) => {
      if (!(event.target instanceof HTMLTextAreaElement)) {
        focus();
      }
    },
    { capture: true },
  );

  const notify = (): void => toolListeners.forEach((listener) => listener());

  // ---- node tool follows the selection

  function closeBezier(): void {
    bezier?.destroy();

    bezier = null;

    edited = null;
  }

  function updateBezier(): void {
    const only = selection.elements().length === 1 ? selection.elements()[0] : null;

    const path = tool === "node" && only?.localName === "path" ? (only as SVGPathElement) : null;

    if (path === edited) {
      return;
    }

    closeBezier();

    if (path) {
      edited = path;

      bezier = mountBezier(overlay, path, config, {
        onChange: () => changed(false),
        onCommit: () => {
          // all points deleted: an empty path is not worth keeping
          if ((path.getAttribute("d") || "") === "") {
            path.remove();
          }

          changed(true);
        },
        onSelect: notify,
      });
    }

    notify();
  }

  function setTool(next: Tool): void {
    if (tool === next) {
      return;
    }

    // nothing drawn so far is lost by choosing another tool
    draw.finish();

    tool = next;

    canvas.dataset.tool = next;

    updateBezier();

    overlay.redraw();

    notify();
  }

  const select = mountSelect(
    {
      overlay,
      root: doc.root,
      selection,
      isLocked,
      active: () => tool === "select" || (tool === "node" && bezier === null),
      changed,
      open: (element) => {
        if ([...openers].some((open) => open(element))) {
          return;
        }

        if (element.localName === "path") {
          selection.set([element]);

          setTool("node");
        }
      },
    },
    config,
  );

  const draw = mountDraw(
    {
      overlay,
      scope: selection.scope,
      selectedPath: () => {
        const [only, ...rest] = selection.elements();

        return only?.localName === "path" && rest.length === 0 ? (only as SVGPathElement) : null;
      },
      tool: () => (tool === "select" || tool === "node" || tool === "text" ? null : tool),
      created: (element) => {
        selection.set([element]);

        changed(true);
      },
    },
    config,
  );

  // node tool: click on another shape goes to it, click on an empty place unselects points
  canvas.addEventListener("pointerdown", (event) => {
    if (tool === "node" && bezier && event.button === 0 && !event.defaultPrevented) {
      const hit = overlay.artwork
        .elementsFromPoint(event.clientX, event.clientY)
        .find((e) => e !== doc.root() && doc.root().contains(e) && isGraphics(e) && !isLocked(e));

      if (hit && hit !== edited && hit.localName === "path") {
        selection.set([hit]);
      } else if (!event.shiftKey) {
        bezier.select([]);
      }
    }
  });

  selection.subscribe(updateBezier);

  doc.subscribe(({ origin }) => {
    if (origin !== "canvas" && bezier) {
      if (edited && doc.root().contains(edited)) {
        try {
          bezier.reload();
        } catch {
          // d broken by an edit of the source: the browser draws what it can, there is nothing to edit
          closeBezier();
        }
      } else {
        closeBezier();
      }
    }
  });

  mountClipboard({
    active: () => hasFocus() && !(tool === "node" && (bezier?.selected().length || 0) > 0),
    root: doc.root,
    selection,
    problems: workspace.problems,
    changed: () => changed(true),
    foreign: (text) => {
      const after = doc.text();

      options.offer?.("Added to the document", "Replace the document", () => {
        // instead of the elements, not after them: one undo leads to the document from before pasting
        if (doc.text() === after) {
          workspace.undo();
        }

        workspace.replace(text);
      });
    },
  });

  // ---- panning

  let panning = false;

  trackHeld(document, " ", hasFocus, (held) => {
    panning = held;

    canvas.classList.toggle("panning", held);
  });

  canvas.addEventListener(
    "pointerdown",
    (event) => {
      if (!panning && event.button !== 1) {
        return;
      }

      event.preventDefault();

      event.stopImmediatePropagation();

      let last = { x: event.clientX, y: event.clientY };

      canvas.setPointerCapture(event.pointerId);

      const move = (e: PointerEvent): void => {
        viewport.pan({ x: e.clientX - last.x, y: e.clientY - last.y });

        last = { x: e.clientX, y: e.clientY };
      };

      canvas.addEventListener("pointermove", move);

      canvas.addEventListener("pointerup", () => canvas.removeEventListener("pointermove", move), { once: true });
    },
    { capture: true },
  );

  // ---- actions

  const actions = createActions({
    commit: () => {
      changed(true);

      updateBezier();
    },
    announce: options.announce || (() => {}),
  });

  const some = (): string | null => (selection.elements().length === 0 ? "nothing is selected" : null);

  /** everything what is selected at once, around its common middle */
  const flip = (id: string, label: string, explains: string, mirror: Matrix): Action => ({
    id,
    label,
    explains,
    disabled: some,
    run: () => {
      const elements = selection.elements();

      const box = unionBox(elements.map(screenBox).filter((b) => b !== null));

      if (box) {
        const middle = { x: box.x + box.width / 2, y: box.y + box.height / 2 };

        elements
          .flatMap(partsOf)
          .map(takeSnapshot)
          .forEach((s) => s && changeElement(s, around(middle, mirror), config.precision));
      }
    },
  });

  const move = (id: string, label: string, direction: Direction, explains: string): Action => ({
    id,
    label,
    explains,
    disabled: some,
    run: () => reorder(selection.elements(), direction),
  });

  actions.register([
    {
      id: "delete",
      label: "Delete",
      explains: "Removes selected elements.",
      disabled: some,
      run: () => {
        selection.elements().forEach((e) => e.remove());

        selection.clear();
      },
    },
    {
      id: "duplicate",
      label: "Duplicate",
      explains: "Makes a copy next to the original.",
      disabled: some,
      run: () => {
        const elements = selection.elements();

        const taken = (id: string): boolean => doc.root().querySelector(`#${CSS.escape(id)}`) !== null;

        const copies = cloneWithNewIds(elements, taken) as SVGGraphicsElement[];

        elements.forEach((element, i) => element.after(copies[i]));

        // next to the original, so it can be seen
        copies.map(takeSnapshot).forEach((s) => s && moveElement(s, { x: 12, y: 12 }, config.precision));

        selection.set(copies);
      },
    },
    {
      id: "group",
      label: "Group",
      explains: "Puts selected elements into one group, so they are moved and changed together.",
      disabled: some,
      run: () => {
        const group = groupElements(selection.elements());

        if (group) {
          selection.set([group]);
        }
      },
    },
    {
      id: "ungroup",
      label: "Ungroup",
      explains: "Takes elements out of the group.",
      loses: "The group with its id is gone, its attributes went to the elements.",
      disabled: () => {
        const groups = selection.elements().filter((e) => e.localName === "g");

        return groups.length === 0
          ? "no group is selected"
          : groups.map(refuseUngroup).find((why) => why !== null) || null;
      },
      run: () =>
        selection.set(
          selection.elements().flatMap((e) => (e.localName === "g" ? ungroupElement(e as SVGGElement) : [e])),
        ),
    },
    flip("flipX", "Flip horizontally", "Left and right change places, like in a mirror.", scaling(-1, 1)),
    flip("flipY", "Flip vertically", "Top and bottom change places.", scaling(1, -1)),
    move("forward", "Bring forward", "forward", "One step up: over the next element."),
    move("backward", "Send backward", "backward", "One step down: under the previous element."),
    move("front", "Bring to front", "front", "Over everything else in its group."),
    move("back", "Send to back", "back", "Under everything else in its group."),
    {
      id: "toPath",
      label: "Convert to path",
      explains: "Changes a rectangle, circle, line… to a path with points which can be moved one by one.",
      loses: "It is not a rectangle, circle… any more: no width, radius or corners to edit.",
      disabled: () =>
        selection.elements().some((e) => isPrimitive(e.localName)) ? null : "no rectangle, circle, line… is selected",
      run: () => selection.set(selection.elements().map((e) => replaceWithPath(e) || e)),
    },
    {
      id: "applyTransform",
      label: "Apply transform",
      explains: "Writes moving, turning and scaling into the numbers of the shape.",
      loses: "The transform attribute and the original numbers are gone, the shape is the same.",
      disabled: () =>
        selection
          .elements()
          .some((e) => e.hasAttribute("transform") && (e.localName === "path" || isPrimitive(e.localName)))
          ? null
          : "no shape with a transform is selected",
      run: () =>
        selection.set(
          selection
            .elements()
            .map((e) => (e.localName === "path" || isPrimitive(e.localName) ? applyTransform(e, config.precision) : e)),
        ),
    },
  ]);

  // ---- keyboard

  const contexts = (): Context[] => {
    if (!hasFocus()) {
      return [];
    }

    return ["canvas", tool === "select" ? "select" : tool === "node" ? "node" : "draw"];
  };

  const shortcuts = createShortcuts({ mac: isMac(), active: contexts, keys: config.shortcuts, target: document });

  const choose = (id: Tool, key: string, action: string, explanation: string) => ({
    id: `tool-${id}`,
    keys: [key],
    context: "canvas" as const,
    action,
    explanation,
    run: () => setTool(id),
  });

  const run = (id: string, keys: string[], action: string, explanation = "", overridesBrowser = false) => ({
    id: `action-${id}`,
    keys,
    context: "select" as const,
    action,
    explanation,
    overridesBrowser,
    run: () => void actions.run(id),
  });

  shortcuts.register([
    {
      id: "undo",
      keys: ["Mod+Z"],
      context: "everywhere",
      action: "undo",
      explanation: "one history for the canvas and the source",
      run: workspace.undo,
    },
    { id: "redo", keys: ["Mod+Shift+Z", "Mod+Y"], context: "everywhere", action: "redo", run: workspace.redo },
    choose("select", "V", "select tool", "whole objects"),
    choose("node", "A", "node tool", "points of a path"),
    choose("pen", "P", "pen", "new path point by point"),
    choose("rect", "R", "rectangle", ""),
    choose("ellipse", "E", "ellipse", ""),
    choose("line", "L", "line", ""),
    {
      id: "escape",
      keys: ["Escape"],
      context: "canvas",
      action: "one step back",
      explanation: "stops drawing, unselects points, leaves the tool, leaves the group, unselects",
      run: () => {
        if (draw.key("escape")) {
          return;
        }

        if (tool === "node" && bezier && bezier.selected().length > 0) {
          bezier.select([]);
        } else if (tool !== "select") {
          setTool("select");
        } else if (!selection.leave()) {
          selection.clear();
        }
      },
    },
    {
      id: "zoomFit",
      keys: ["Mod+0"],
      context: "canvas",
      action: "fit the drawing",
      overridesBrowser: true,
      run: viewport.fit,
    },
    {
      id: "zoomWheel",
      keys: ["Mod+wheel"],
      context: "canvas",
      action: "zoom",
      explanation: "or pinch on a trackpad. Wheel alone moves the view",
      overridesBrowser: true,
    },
    {
      id: "pan",
      keys: ["Space+drag"],
      context: "canvas",
      action: "move the view",
      explanation: "or drag with the middle button",
    },
    {
      id: "copy",
      keys: ["Mod+C", "Mod+X", "Mod+V"],
      context: "canvas",
      action: "copy, cut, paste",
      explanation: "as SVG, works with other programs",
    },
    {
      id: "selectAll",
      keys: ["Mod+A"],
      context: "select",
      action: "select all",
      explanation: "in the current group",
      overridesBrowser: true,
      run: selection.selectAll,
    },
    run("delete", ["Delete", "Backspace"], "delete"),
    run("duplicate", ["Mod+D"], "duplicate", "", true),
    run("group", ["Mod+G"], "group", "", true),
    run("ungroup", ["Mod+Shift+G"], "ungroup", "", true),
    run("forward", ["Mod+]"], "bring forward", "", true),
    run("backward", ["Mod+["], "send backward", "", true),
  ]);

  shortcuts.register(selectShortcuts(() => select, config));

  shortcuts.register(bezierShortcuts(() => bezier, config));

  shortcuts.register(drawShortcuts(() => draw));

  canvas.dataset.tool = tool;

  return {
    ...workspace,
    changed,
    tool: () => tool,
    setTool,
    bezier: () => bezier,
    shortcuts,
    actions,
    contexts,
    focus,
    onTool: (listener) => void toolListeners.add(listener),
    onOpen: (listener) => void openers.add(listener),
    destroy: () => {
      shortcuts.destroy();

      closeBezier();

      select.destroy();

      draw.destroy();

      workspace.destroy();
    },
  };
}
