/**
 * What is selected, and operations on selected elements which don't depend on their kind.
 *
 * Selection works on one level at a time (scope): on the canvas a click selects a child of the scope, so a group is
 * one thing until it is entered with a double click. Layers can select anything.
 * Browser only, tested by selection.e2e.ts.
 */
import { identity, multiply, parseTransform, type Point, type Rect } from "./geometry.lib.ts";
import { isDefinition } from "./tree.lib.ts";
import { formatMatrix, screenBox } from "./transform.lib.ts";

export type Selection = {
  elements: () => SVGGraphicsElement[];
  scope: () => SVGElement;
  set: (elements: Element[]) => void;
  toggle: (element: Element) => void;
  clear: () => void;
  /** go inside of a group */
  enter: (group: SVGElement) => void;
  /** one level up, selects the group which was left. false: already at the top */
  leave: () => boolean;
  selectAll: () => void;
  /** after any change of the document: forgets elements which don't exist any more */
  prune: () => void;
  subscribe: (listener: () => void) => () => void;
};

export const isGraphics = (element: Element): element is SVGGraphicsElement =>
  element instanceof SVGGraphicsElement && !isDefinition(element);

export function createSelection(root: () => SVGSVGElement, isLocked: (element: Element) => boolean): Selection {
  let selected: SVGGraphicsElement[] = [];

  let entered: SVGElement | null = null;

  const listeners = new Set<() => void>();

  const notify = (): void => listeners.forEach((listener) => listener());

  const scope = (): SVGElement => (entered && root().contains(entered) ? entered : root());

  /** order of the document, whatever the order of clicking */
  const sorted = (list: SVGGraphicsElement[]): SVGGraphicsElement[] =>
    [...new Set(list)].sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));

  function set(elements: Element[]): void {
    const usable = elements.filter((e): e is SVGGraphicsElement => isGraphics(e) && e !== root());

    // a group together with something from its inside would be moved twice
    selected = sorted(usable.filter((e) => !usable.some((other) => other !== e && other.contains(e))));

    notify();
  }

  return {
    elements: () => selected,
    scope,
    set,
    toggle: (element) =>
      set(
        selected.includes(element as SVGGraphicsElement)
          ? selected.filter((e) => e !== element)
          : [...selected, element],
      ),
    clear: () => {
      if (selected.length > 0) {
        set([]);
      }
    },
    enter: (group) => {
      entered = group;

      set([]);
    },
    leave: () => {
      const from = scope();

      if (from === root()) {
        return false;
      }

      const parent = from.parentElement as unknown as SVGElement;

      entered = parent === (root() as SVGElement) ? null : parent;

      set([from]);

      return true;
    },
    selectAll: () => set([...scope().children].filter((e) => !isLocked(e))),
    prune: () => {
      const alive = selected.filter((e) => root().contains(e));

      if (alive.length !== selected.length) {
        set(alive);
      } else {
        notify();
      }
    },
    subscribe: (listener) => {
      listeners.add(listener);

      return () => listeners.delete(listener);
    },
  };
}

/** Child of the scope under the mouse. Outside of an entered group: child of the root */
export function pickAt(
  artwork: ShadowRoot,
  root: SVGSVGElement,
  scope: SVGElement,
  at: Point,
  isLocked: (element: Element) => boolean,
): SVGGraphicsElement | null {
  for (const hit of artwork.elementsFromPoint(at.x, at.y)) {
    if (hit === root || !root.contains(hit)) {
      continue;
    }

    const parent = scope.contains(hit) && hit !== scope ? scope : root;

    let element: Element = hit;

    while (element.parentElement !== null && element.parentElement !== (parent as Element)) {
      element = element.parentElement;
    }

    if (isGraphics(element) && !isLocked(element) && !isLocked(hit)) {
      return element;
    }
  }

  return null;
}

/** Children of the scope touched by a rectangle on the screen */
export function pickInside(
  scope: SVGElement,
  area: Rect,
  isLocked: (element: Element) => boolean,
): SVGGraphicsElement[] {
  return [...scope.children].filter(isGraphics).filter((element) => {
    const box = isLocked(element) ? null : screenBox(element);

    return (
      box !== null &&
      box.x <= area.x + area.width &&
      box.x + box.width >= area.x &&
      box.y <= area.y + area.height &&
      box.y + box.height >= area.y
    );
  });
}

// ---- operations

const NS = "http://www.w3.org/2000/svg";

/** Puts elements in a new <g> in the place of the highest of them */
export function groupElements(elements: SVGGraphicsElement[]): SVGGElement | null {
  const last = elements.at(-1);

  if (!last) {
    return null;
  }

  const group = document.createElementNS(NS, "g");

  last.after(group);

  group.append(...elements);

  return group;
}

/** Attributes which can't be given to children one by one: effect on the whole group is something else */
const WHOLE_GROUP = ["opacity", "filter", "clip-path", "mask"];

export function refuseUngroup(group: Element): string | null {
  const found = WHOLE_GROUP.find(
    (name) => group.hasAttribute(name) || (group as SVGElement).style?.getPropertyValue(name) !== "",
  );

  return found ? `the group has ${found}, which works on all of it together` : null;
}

/** Children go up, transform and paint of the group go to them */
export function ungroupElement(group: SVGGElement): SVGGraphicsElement[] {
  const children = [...group.children];

  const outer = parseTransform(group.getAttribute("transform") || "");

  const inherited = [...group.attributes].filter(({ name }) => !["id", "transform", "class", "style"].includes(name));

  for (const child of children.filter(isGraphics)) {
    const own = child.getAttribute("transform");

    if (group.hasAttribute("transform")) {
      // written by hand on both sides: joined as text, nothing is calculated again
      const text = own ? `${group.getAttribute("transform")} ${own}` : (group.getAttribute("transform") as string);

      child.setAttribute("transform", text);

      if (formatMatrix(multiply(outer, parseTransform(own || "")), 6) === formatMatrix(identity, 6)) {
        child.removeAttribute("transform");
      }
    }

    for (const { name, value } of inherited) {
      if (!child.hasAttribute(name) && child.style.getPropertyValue(name) === "") {
        child.setAttribute(name, value);
      }
    }

    // what the child says itself is stronger, so it goes after
    for (const name of group.style) {
      const byAttribute = child.hasAttribute(name);

      if (child.style.getPropertyValue(name) === "" && !byAttribute) {
        child.style.setProperty(name, group.style.getPropertyValue(name));
      }
    }

    if (group.hasAttribute("class")) {
      child.setAttribute("class", `${group.getAttribute("class")} ${child.getAttribute("class") || ""}`.trim());
    }
  }

  group.replaceWith(...group.childNodes);

  return children.filter(isGraphics);
}

export type Direction = "forward" | "backward" | "front" | "back";

/** Later in the document = higher in the picture */
export function reorder(elements: SVGGraphicsElement[], direction: Direction): void {
  const up = direction === "forward" || direction === "front";

  // from the side of the movement, so selected elements don't jump over each other
  const order = up ? [...elements].reverse() : elements;

  for (const element of order) {
    const step = up ? "nextElementSibling" : "previousElementSibling";

    let target = element[step];

    if (direction === "front" || direction === "back") {
      while (target?.[step] && !elements.includes(target[step] as SVGGraphicsElement)) {
        target = target[step];
      }
    }

    // definitions have no place in the picture, jumping over them would change nothing visible
    while (target && !isGraphics(target) && target[step]) {
      target = target[step];
    }

    if (target && !elements.includes(target as SVGGraphicsElement)) {
      target[up ? "after" : "before"](element);
    }
  }
}

const REFERENCES = /url\(\s*['"]?#([^'")]+)|^#(.+)$/g;

/** Copies are given new ids, references inside of copies point to copies */
export function cloneWithNewIds(elements: Element[], taken: (id: string) => boolean): Element[] {
  const copies = elements.map((e) => e.cloneNode(true) as Element);

  const names = new Map<string, string>();

  const all = copies.flatMap((copy) => [copy, ...copy.querySelectorAll("*")]);

  for (const element of all) {
    const { id } = element;

    if (id && taken(id)) {
      const base = id.replace(/-\d+$/, "");

      let n = 2;

      while (taken(`${base}-${n}`) || [...names.values()].includes(`${base}-${n}`)) {
        n += 1;
      }

      names.set(id, `${base}-${n}`);

      element.id = `${base}-${n}`;
    }
  }

  for (const element of all) {
    for (const attribute of [...element.attributes]) {
      if (attribute.name !== "id" && attribute.value.includes("#")) {
        const value = attribute.value.replace(REFERENCES, (found, a?: string, b?: string) => {
          const id = (a ?? b) as string;

          return names.has(id) ? found.replace(`#${id}`, `#${names.get(id)}`) : found;
        });

        if (value !== attribute.value) {
          attribute.value = value;
        }
      }
    }
  }

  return copies;
}
