/**
 * Selection: which whole objects of the drawing the user is working with (PLAN.md section 4, "Editing").
 *   click, shift + click, marquee, going inside of groups, group / ungroup, drawing order, delete.
 *
 * Why it is a module of its own: "the thing under the cursor" is not what the user means most of the time.
 *   - a drawing is nested: a click hits a leaf, the user means its group. So the selection works on one
 *     LEVEL at a time (the "scope"): the root, or a group which was entered with a double click. A click
 *     selects the child of the scope which contains the thing hit
 *   - the outline has to follow the transform of the element, not be an upright box around it
 *   - grouping, ungrouping and reordering change the file: they must keep the picture, or refuse
 *
 * The selection itself is editor state, never written to the file.
 *
 * Two layers:
 *   pure core  - which element of a level a click means, toggling, rectangles of the marquee, new order
 *                of siblings, what ungrouping does with attributes. Tested in node (selection.lib.test.ts)
 *   controller - mountSelection(): pointer handling on the canvas, outlines in the "selection" layer of the
 *                overlay, and the actions changing the tree. Tested by selection.e2e.ts
 *
 * Usage:
 *
 *   const selection = mountSelection(canvas, overlay, { root: doc.root, shadow: doc.shadow, commit: () => doc.commit("canvas"), ...options });
 *   selection.select([element]);   selection.group();   selection.bringForward();
 *   selection.sync();              // after the document changed from outside
 */
import { localToScreen } from "./coords.lib.ts";
import type { Point } from "./geometry.lib.ts";
import { capturePointer, drawOutline } from "./overlay.lib.ts";
import type { Overlay } from "./overlay.lib.ts";

export type Box = { left: number; top: number; right: number; bottom: number };

// elements which are never an object of the drawing: nothing of them is painted where they stand
const notObjects = ["defs", "style", "title", "desc", "metadata", "script", "linearGradient", "radialGradient", "pattern", "clipPath", "mask", "marker", "symbol", "filter"];

export function isObjectTag(tag: string): boolean {
  return !notObjects.includes(tag);
}

/**
 * Which element of the current level a click means.
 * chain: the element hit with all its ancestors, from the root down: [root, group, inner group, path].
 * scope: the level being worked on (the root, or an entered group).
 * Returns the child of the scope on the way to the hit; null when the hit is not inside of the scope.
 */
export function pickAtLevel<T>(chain: T[], scope: T): T | null {
  const index = chain.indexOf(scope);

  if (index === -1 || index === chain.length - 1) {
    return null;
  }

  return chain[index + 1];
}

/**
 * The deepest entered level which still contains the hit: a click outside of the entered group
 * leaves it, level by level. scopes: from the root down to the current scope.
 */
export function scopeFor<T>(chain: T[], scopes: T[]): T {
  for (let index = scopes.length - 1; index > 0; index -= 1) {
    if (chain.includes(scopes[index]) && chain[chain.length - 1] !== scopes[index]) {
      return scopes[index];
    }
  }

  return scopes[0];
}

/**
 * shift + click: the item is added, or removed when it was there.
 */
export function toggle<T>(selection: T[], item: T): T[] {
  return selection.includes(item) ? selection.filter((other) => other !== item) : [...selection, item];
}

export function boxFrom(a: Point, b: Point): Box {
  return { left: Math.min(a.x, b.x), top: Math.min(a.y, b.y), right: Math.max(a.x, b.x), bottom: Math.max(a.y, b.y) };
}

/**
 * Box around points (corners of an outline). null for no points.
 */
export function boxOf(points: Point[]): Box | null {
  if (points.length === 0) {
    return null;
  }

  return {
    left: Math.min(...points.map((point) => point.x)),
    top: Math.min(...points.map((point) => point.y)),
    right: Math.max(...points.map((point) => point.x)),
    bottom: Math.max(...points.map((point) => point.y)),
  };
}

/**
 * Do two boxes touch (sharing an edge counts).
 */
export function boxesTouch(a: Box, b: Box): boolean {
  return a.left <= b.right && b.left <= a.right && a.top <= b.bottom && b.top <= a.bottom;
}

/**
 * New order of siblings after "bring forward": every selected one moves one step towards the end
 * (drawn later = on top). Selected neighbours move together and never jump over each other.
 */
export function moveForward<T>(order: T[], selected: T[]): T[] {
  const result = [...order];

  for (let index = result.length - 2; index >= 0; index -= 1) {
    if (selected.includes(result[index]) && !selected.includes(result[index + 1])) {
      [result[index], result[index + 1]] = [result[index + 1], result[index]];
    }
  }

  return result;
}

export function moveBackward<T>(order: T[], selected: T[]): T[] {
  return moveForward([...order].reverse(), selected).reverse();
}

// effects of a group which apply to the group as a whole: giving them to each child is another picture
const groupEffects = ["opacity", "filter", "clip-path", "mask", "mix-blend-mode", "isolation"];

// what belongs to the group itself and is not passed on
const ownAttributes = ["id", "class", "transform"];

/**
 * Why a group cannot be dissolved without changing the picture; "" when it can.
 */
export function ungroupBlocker(group: Record<string, string>): string {
  const found = groupEffects.filter((name) => name in group || new RegExp(`(^|;)\\s*${name}\\s*:`).test(group.style || ""));

  if (found.length === 0) {
    return "";
  }

  return `the group has ${found.join(", ")}: applied to each child separately it would be another picture`;
}

/**
 * Attributes a child gets when its group is dissolved, so that it looks the same:
 * the transform of the group goes in front of its own, an attribute the child does not have is copied
 * (it was inherited from the group), an attribute the child has stays (it was overriding the group).
 * Returns only the attributes to set.
 */
export function pushDown(group: Record<string, string>, child: Record<string, string>): Record<string, string> {
  const result: Record<string, string> = {};

  if (group.transform !== undefined && group.transform.trim() !== "") {
    result.transform = child.transform === undefined || child.transform.trim() === "" ? group.transform : `${group.transform} ${child.transform}`;
  }

  for (const [name, value] of Object.entries(group)) {
    if (!ownAttributes.includes(name) && name !== "style" && !(name in child)) {
      result[name] = value;
    }
  }

  // declarations of the group's style come first, so those of the child still win
  if (group.style !== undefined && group.style.trim() !== "") {
    const own = (child.style || "").trim();

    result.style = own === "" ? group.style : `${group.style.trim().replace(/;?$/, ";")} ${own}`;
  }

  return result;
}

// ---- controller -----------------------------------------------------------------------------------------

export type SelectionOptions = {
  root: () => SVGSVGElement | null;
  shadow: () => ShadowRoot;
  // the tree was changed: text, history and everybody else follow
  commit: () => void;
  // pointer handling on / off (off while another tool works on the canvas)
  enabled: () => boolean;
  clickTolerancePx: number;
  doubleClickMs: number;
  colors: { selection: string; guide: string };
  // prefix of data-testid of the marks. Default "selection"
  testId?: string;
  onChange?: () => void;
  // double click on something which is not a group (a path: the page switches to the node tool)
  onOpen?: (element: SVGGraphicsElement) => void;
  // an element (or one of its ancestors) is locked in the Layers panel: the canvas does not select it
  locked?: (element: Element) => boolean;
  // a press which belongs to somebody else (a handle of the transform box): the selection leaves it alone
  yields?: (event: PointerEvent) => boolean;
  // an element the editor has no tool for: its outline is dashed (a sealed box, not an editable shape)
  sealed?: (element: Element) => boolean;
};

export type Selection = {
  selected: () => SVGGraphicsElement[];
  // the level being worked on: the root or an entered group. null without a document
  scope: () => SVGElement | null;
  select: (elements: SVGGraphicsElement[]) => void;
  // selects elements standing anywhere in the document (from the Layers panel): the level becomes
  // the group they are in, so that the canvas continues from there
  reveal: (elements: SVGGraphicsElement[]) => void;
  selectAll: () => void;
  // the object of the current level under a point of the window (what a click there would select), or null
  pickAt: (client: Point) => SVGGraphicsElement | null;
  enter: (group: SVGGElement) => void;
  // one level up; false when already at the root
  leave: () => boolean;
  // each returns "" when done, else the reason why nothing was done
  group: () => string;
  ungroup: () => string;
  bringForward: () => string;
  sendBackward: () => string;
  remove: () => string;
  // corners of the outline of an element in the window, in drawing order of the corners
  corners: (element: SVGGraphicsElement) => Point[];
  // drops what is no longer in the document, redraws
  sync: () => void;
  redraw: () => void;
  destroy: () => void;
};

const SVG = "http://www.w3.org/2000/svg";

function attributesOf(element: Element): Record<string, string> {
  const result: Record<string, string> = {};

  for (const attribute of [...element.attributes]) {
    result[attribute.name] = attribute.value;
  }

  return result;
}

export function mountSelection(canvas: HTMLElement, overlay: Overlay, options: SelectionOptions): Selection {
  const testId = options.testId || "selection";

  let selected: SVGGraphicsElement[] = [];

  // entered groups, outermost first. Empty = working at the root
  let entered: SVGGElement[] = [];

  let marquee: { from: Point; to: Point } | null = null;

  function scope(): SVGElement | null {
    return entered.length > 0 ? entered[entered.length - 1] : options.root();
  }

  function changed(): void {
    overlay.redrawNow();

    if (options.onChange) {
      options.onChange();
    }
  }

  /**
   * The object and its ancestors, from the root down. Empty when it is not an object of the document.
   */
  function chainOf(element: Element): Element[] {
    const root = options.root();

    const chain: Element[] = [];

    let current: Element | null = element;

    while (current !== null && current !== root) {
      chain.unshift(current);

      current = current.parentElement;
    }

    return current === null || root === null ? [] : [root, ...chain];
  }

  function hitAt(client: Point): Element[] {
    const root = options.root();

    const hit = options
      .shadow()
      .elementsFromPoint(client.x, client.y)
      .find((element) => root !== null && element !== root && root.contains(element) && !isLocked(element));

    return hit === undefined ? [] : chainOf(hit);
  }

  function childrenOf(parent: Element): SVGGraphicsElement[] {
    return ([...parent.children] as SVGGraphicsElement[]).filter((child) => child.namespaceURI === SVG && isObjectTag(child.localName));
  }

  const isLocked = (element: Element): boolean => options.locked !== undefined && options.locked(element);

  function corners(element: SVGGraphicsElement): Point[] {
    let box: DOMRect;

    try {
      box = element.getBBox();
    } catch {
      return [];
    }

    const points = [
      { x: box.x, y: box.y },
      { x: box.x + box.width, y: box.y },
      { x: box.x + box.width, y: box.y + box.height },
      { x: box.x, y: box.y + box.height },
    ].map((point) => localToScreen(element, point));

    return points.some((point) => point === null) ? [] : (points as Point[]);
  }

  overlay.layer("selection", (group, context) => {
    if (entered.length > 0) {
      const points = corners(entered[entered.length - 1]);

      if (points.length > 0) {
        drawOutline(group, context, points, { color: options.colors.guide, dashed: true, testId: `${testId}-level` });
      }
    }

    for (const [index, element] of selected.entries()) {
      const points = corners(element);

      if (points.length > 0) {
        const sealed = options.sealed !== undefined && options.sealed(element);

        const outline = drawOutline(group, context, points, { color: options.colors.selection, dashed: sealed, testId: `${testId}-outline-${index}` });

        outline.setAttribute("data-id", element.getAttribute("id") || "");

        outline.setAttribute("data-sealed", String(sealed));
      }
    }

    if (marquee !== null) {
      const box = boxFrom(marquee.from, marquee.to);

      drawOutline(
        group,
        context,
        [
          { x: box.left, y: box.top },
          { x: box.right, y: box.top },
          { x: box.right, y: box.bottom },
          { x: box.left, y: box.bottom },
        ],
        { color: options.colors.selection, dashed: true, testId: `${testId}-marquee` },
      );
    }
  });

  function validScopes(): Element[] {
    const root = options.root();

    return root === null ? [] : [root, ...entered];
  }

  // double click is recognised here: the same way everywhere on the canvas, whatever is redrawn in between
  let lastClick: { time: number; point: Point } | null = null;

  function click(event: PointerEvent): void {
    const point = { x: event.clientX, y: event.clientY };

    const chain = hitAt(point);

    const double = lastClick !== null && event.timeStamp - lastClick.time <= options.doubleClickMs && Math.hypot(point.x - lastClick.point.x, point.y - lastClick.point.y) <= options.clickTolerancePx;

    lastClick = double ? null : { time: event.timeStamp, point };

    if (chain.length === 0) {
      // empty canvas: nothing selected, entered groups are left
      selected = [];

      entered = [];

      changed();

      return;
    }

    const scopes = validScopes();

    const level = scopeFor(chain, scopes);

    entered = entered.slice(0, scopes.indexOf(level));

    const picked = pickAtLevel(chain, level) as SVGGraphicsElement | null;

    if (picked === null) {
      return;
    }

    if (double) {
      if (picked.localName === "g") {
        entered = [...entered, picked as SVGGElement];

        const inner = pickAtLevel(chain, picked) as SVGGraphicsElement | null;

        selected = inner === null ? [] : [inner];
      } else {
        selected = [picked];

        if (options.onOpen) {
          options.onOpen(picked);
        }
      }
    } else if (event.shiftKey) {
      selected = toggle(selected, picked);
    } else {
      selected = [picked];
    }

    changed();
  }

  let press: { start: Point; moved: boolean; onObject: boolean } | null = null;

  const release = capturePointer(canvas, (event) => options.enabled() && options.root() !== null && !(options.yields !== undefined && options.yields(event)), {
    start: (event) => {
      const start = { x: event.clientX, y: event.clientY };

      press = { start, moved: false, onObject: hitAt(start).length > 0 };
    },
    move: (event) => {
      if (press === null) {
        return;
      }

      const point = { x: event.clientX, y: event.clientY };

      if (!press.moved && Math.hypot(point.x - press.start.x, point.y - press.start.y) > options.clickTolerancePx) {
        press.moved = true;
      }

      // a drag which starts on empty canvas is the marquee (moving an object is the transform tool)
      if (press.moved && !press.onObject) {
        marquee = { from: press.start, to: point };

        overlay.redrawNow();
      }
    },
    end: (event) => {
      const current = press;

      press = null;

      if (current === null) {
        return;
      }

      if (marquee !== null) {
        const box = boxFrom(marquee.from, marquee.to);

        marquee = null;

        const level = scope();

        const touched = level === null ? [] : childrenOf(level).filter((child) => {
          const own = boxOf(corners(child));

          // something with nothing to draw (an empty group) has a box of no size at the origin:
          // it is not caught by a rectangle which happens to pass there
          const drawn = own !== null && (own.right > own.left || own.bottom > own.top);

          return own !== null && drawn && boxesTouch(box, own) && !isLocked(child);
        });

        selected = event.shiftKey ? [...selected, ...touched.filter((element) => !selected.includes(element))] : touched;

        changed();
      } else if (!current.moved) {
        click(event);
      }
    },
  });

  /**
   * Selected elements in the order of the file, when they all are children of one parent.
   */
  function siblings(): { parent: Element; elements: SVGGraphicsElement[] } | string {
    if (selected.length === 0) {
      return "nothing is selected";
    }

    const parent = selected[0].parentElement;

    if (parent === null || selected.some((element) => element.parentElement !== parent)) {
      return "the selected objects are not in the same group";
    }

    return { parent, elements: childrenOf(parent).filter((child) => selected.includes(child)) };
  }

  function reorder(move: <T>(order: T[], chosen: T[]) => T[]): string {
    const found = siblings();

    if (typeof found === "string") {
      return found;
    }

    const before = childrenOf(found.parent);

    const after = move(before, found.elements);

    if (after.every((element, index) => element === before[index])) {
      return "already there";
    }

    // objects are taken out and put back in the new order, into the slots objects had:
    // everything else (comments, text between elements) stays where it was
    const slots = before.map((element) => {
      const slot = document.createComment("");

      element.replaceWith(slot);

      return slot;
    });

    for (const [index, slot] of slots.entries()) {
      slot.replaceWith(after[index]);
    }

    options.commit();

    changed();

    return "";
  }

  return {
    selected: () => [...selected],
    scope,
    select: (elements) => {
      selected = [...elements];

      changed();
    },
    selectAll: () => {
      const level = scope();

      selected = level === null ? [] : childrenOf(level).filter((child) => !isLocked(child));

      changed();
    },
    pickAt: (client) => {
      const chain = hitAt(client);

      if (chain.length === 0) {
        return null;
      }

      return pickAtLevel(chain, scopeFor(chain, validScopes())) as SVGGraphicsElement | null;
    },
    reveal: (elements) => {
      selected = [...elements];

      if (elements.length > 0) {
        entered = (chainOf(elements[0]).slice(1, -1) as SVGGElement[]).filter((element) => element.localName === "g");
      }

      changed();
    },
    enter: (group) => {
      entered = (chainOf(group).slice(1) as SVGGElement[]).filter((element) => element.localName === "g");

      selected = [];

      changed();
    },
    leave: () => {
      if (entered.length === 0) {
        return false;
      }

      const left = entered[entered.length - 1];

      entered = entered.slice(0, -1);

      selected = [left];

      changed();

      return true;
    },
    group: () => {
      const found = siblings();

      if (typeof found === "string") {
        return found;
      }

      const group = document.createElementNS(SVG, "g") as SVGGElement;

      // the group takes the place of the topmost selected object
      found.elements[found.elements.length - 1].after(group);

      group.append(...found.elements);

      selected = [group];

      options.commit();

      changed();

      return "";
    },
    ungroup: () => {
      const groups = selected.filter((element) => element.localName === "g");

      if (groups.length === 0 || groups.length !== selected.length) {
        return "select groups only";
      }

      for (const group of groups) {
        const blocker = ungroupBlocker(attributesOf(group));

        if (blocker !== "") {
          return blocker;
        }
      }

      const freed: SVGGraphicsElement[] = [];

      for (const group of groups) {
        const own = attributesOf(group);

        const children = childrenOf(group);

        for (const child of children) {
          for (const [name, value] of Object.entries(pushDown(own, attributesOf(child)))) {
            child.setAttribute(name, value);
          }
        }

        freed.push(...children);

        // everything of the group (also what is not an object) takes its place, in the same order
        group.replaceWith(...group.childNodes);
      }

      selected = freed;

      options.commit();

      changed();

      return "";
    },
    bringForward: () => reorder(moveForward),
    sendBackward: () => reorder(moveBackward),
    remove: () => {
      if (selected.length === 0) {
        return "nothing is selected";
      }

      for (const element of selected) {
        element.remove();
      }

      selected = [];

      options.commit();

      changed();

      return "";
    },
    corners,
    sync: () => {
      const root = options.root();

      const before = selected.length + entered.length;

      entered = entered.filter((element) => root !== null && root.contains(element) && element.localName === "g");

      selected = selected.filter((element) => root !== null && root.contains(element));

      if (selected.length + entered.length === before) {
        overlay.redraw();
      } else {
        changed();
      }
    },
    redraw: () => overlay.redraw(),
    destroy: () => {
      release();

      overlay.layer("selection", null);
    },
  };
}
