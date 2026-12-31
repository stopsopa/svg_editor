/**
 * Layers panel: the document as a tree. Rules are in tree.lib.ts, here is drawing, dragging of rows and renaming.
 *
 * Eye and lock are for work only: nothing is written to the document. Hiding is done with an animation of the browser,
 * the only way of changing how an element looks without touching its attributes.
 */
import { escapeHtml } from "./common.ts";
import type { Editor } from "./editor.core.ts";
import { isKnown, kindOf } from "./opaque.lib.ts";
import { isGraphics } from "./selection.lib.ts";
import { mountActions, ORDER_ACTIONS } from "./toolbar.view.ts";
import { isContainer, isDefinition, labelOf, refuseId, refuseMove, renameInCss, renameInValue } from "./tree.lib.ts";

export type TreeOptions = {
  /** the element is hovered in the panel, null: nothing */
  onHover?: (element: Element | null) => void;
  onProblem?: (message: string) => void;
};

export type TreeView = { render: () => void; hidden: (element: Element) => boolean };

type Filter = "all" | "shape" | "text" | "opaque";

const FILTERS: [Filter, string, string][] = [
  ["all", "all", "Everything, as a tree"],
  ["shape", "shapes", "Only paths, rectangles, ovals and lines"],
  ["text", "text", "Only texts"],
  ["opaque", "opaque", "Only elements without a tool: images, use, switch… They can be moved, scaled and removed"],
];

/** Changes an id and everything what points to it. Returns text of an error */
export function renameId(root: SVGSVGElement, element: Element, id: string): string | null {
  const from = element.id;

  if (id === from) {
    return null;
  }

  if (id === "") {
    element.removeAttribute("id");

    return null;
  }

  const refused = refuseId(id, (name) => root.id === name || root.querySelector(`#${CSS.escape(name)}`) !== null);

  if (refused) {
    return refused;
  }

  element.id = id;

  if (from) {
    for (const e of [root, ...root.querySelectorAll("*")]) {
      for (const attribute of [...e.attributes]) {
        const value =
          attribute.name === "id" ? attribute.value : renameInValue(attribute.name, attribute.value, from, id);

        if (value !== attribute.value) {
          attribute.value = value;
        }
      }

      if (e.localName === "style" && e.textContent) {
        const css = renameInCss(e.textContent, from, id);

        if (css !== e.textContent) {
          e.textContent = css;
        }
      }
    }
  }

  return null;
}

export function mountTree(host: HTMLElement, editor: Editor, options: TreeOptions = {}): TreeView {
  const { doc, selection, locked, changed } = editor;

  const { onHover = () => {}, onProblem = () => {} } = options;

  const folded = new Set<Element>();

  const hidden = new Map<Element, Animation>();

  /** rows drawn now, address of a row is its index */
  let rows: Element[] = [];

  let filter: Filter = "all";

  let dragged: Element[] = [];

  host.classList.add("tree");

  host.innerHTML = `
    <div class="tree-top gcp-css gcp-small">
      <div class="button-group">${FILTERS.map(([id, label, tip]) => `<button type="button" data-filter="${id}" data-testid="tree-filter-${id}" data-tip="${tip}">${label}</button>`).join("")}</div>
      <button type="button" class="secondary" data-testid="tree-select-shown" data-tip="Select everything what is on the list">select shown</button>
    </div>
    <div class="tree-order" data-testid="tree-order"></div>
    <div class="tree-rows" data-testid="tree-rows" role="tree" aria-label="Layers"></div>
    <small class="tree-note">👁 and 🔒 are for editing only, not saved in the SVG</small>`;

  const list = host.querySelector(".tree-rows") as HTMLElement;

  mountActions(host.querySelector(".tree-order") as HTMLElement, editor, ORDER_ACTIONS);

  const shownBy = (element: Element): boolean =>
    filter === "all" || (isGraphics(element) && kindOf(element) === filter);

  function row(element: Element, depth: number): string {
    const index = rows.push(element) - 1;

    const { name, hint } = labelOf(element);

    const open = !folded.has(element);

    const foldable = element.children.length > 0 && filter === "all";

    const graphics = isGraphics(element);

    const selected = selection.elements().includes(element as SVGGraphicsElement);

    const entered = selection.scope() === element && element !== doc.root();

    return `
      <div class="tree-row ${selected ? "selected" : ""} ${entered ? "entered" : ""} ${hidden.has(element) ? "is-hidden" : ""}" role="treeitem"
        aria-selected="${selected}" draggable="true" data-row="${index}" data-name="${escapeHtml(name)}" data-testid="tree-row" style="padding-left: ${depth * 14 + 4}px">
        <button type="button" class="tree-fold" data-do="fold" aria-label="fold" data-tip="Show or hide what is inside" ${foldable ? "" : 'style="visibility: hidden"'}>${open ? "▾" : "▸"}</button>
        <span class="tree-name">${escapeHtml(name)}</span>
        <span class="tree-hint">${escapeHtml(hint)}</span>
        ${graphics && !isKnown(element) ? '<span class="tree-badge" data-tip="No tool for it: can be moved, scaled and removed. Edit the rest in the source">opaque</span>' : ""}
        ${element.localName === "g" ? '<button type="button" data-do="children" data-testid="tree-children" aria-label="select all in group" data-tip="Select all in the group">▣</button>' : ""}
        ${
          graphics
            ? `<button type="button" data-do="lock" data-testid="tree-lock" aria-pressed="${locked.has(element)}" aria-label="lock" data-tip="Can't be picked on the canvas">${locked.has(element) ? "🔒" : "🔓"}</button>
        <button type="button" data-do="hide" data-testid="tree-hide" aria-pressed="${hidden.has(element)}" aria-label="hide" data-tip="Hide while working">${hidden.has(element) ? "🚫" : "👁"}</button>`
            : ""
        }
      </div>`;
  }

  /** the highest on the picture goes first */
  function branch(parent: Element, depth: number): string {
    return [...parent.children]
      .reverse()
      .filter((e) => !isDefinition(e))
      .map(
        (e) =>
          (shownBy(e) ? row(e, filter === "all" ? depth : 0) : "") +
          (folded.has(e) && filter === "all" ? "" : branch(e, depth + 1)),
      )
      .join("");
  }

  function render(): void {
    rows = [];

    const root = doc.root();

    for (const [element, animation] of hidden) {
      if (!root.contains(element)) {
        animation.cancel();

        hidden.delete(element);
      }
    }

    const definitions = [...root.querySelectorAll("*")].filter(
      (e) =>
        isDefinition(e) &&
        e.localName !== "defs" &&
        !(e.parentElement && isDefinition(e.parentElement) && e.parentElement.localName !== "defs"),
    );

    const main = branch(root, 0);

    const rest =
      filter === "all" && definitions.length > 0
        ? `<details open data-testid="tree-definitions"><summary>Definitions</summary>${definitions.map((e) => row(e, 0)).join("")}</details>`
        : "";

    list.innerHTML = (main || "<p>empty</p>") + rest;

    host.querySelectorAll<HTMLElement>("[data-filter]").forEach((button) => {
      button.classList.toggle("secondary", button.dataset.filter !== filter);
    });
  }

  const elementOf = (target: EventTarget | null): Element | null => {
    const found = (target as Element | null)?.closest<HTMLElement>("[data-row]");

    return found ? rows[Number(found.dataset.row)] : null;
  };

  /** element which can be selected on its own: its parent becomes the scope, so tools see the same level */
  function choose(element: Element, event: MouseEvent): void {
    if (!isGraphics(element)) {
      return;
    }

    if (event.metaKey || event.ctrlKey || event.shiftKey) {
      selection.toggle(element);

      return;
    }

    const [only, ...rest] = selection.elements();

    // drawing the rows again now would take the row away from under a double click
    if (only === element && rest.length === 0) {
      return;
    }

    const parent = element.parentElement as Element;

    if (selection.scope() !== (parent as unknown as SVGElement)) {
      selection.enter(parent as unknown as SVGElement);
    }

    selection.set([element]);
  }

  function toggleHidden(element: Element): void {
    const animation = hidden.get(element);

    if (animation) {
      animation.cancel();

      hidden.delete(element);
    } else {
      hidden.set(
        element,
        element.animate([{ visibility: "hidden" }, { visibility: "hidden" }], { duration: 1, fill: "forwards" }),
      );
    }
  }

  function rename(line: HTMLElement, element: Element): void {
    const name = line.querySelector(".tree-name") as HTMLElement;

    const input = document.createElement("input");

    input.value = element.id;

    input.placeholder = "id";

    input.dataset.testid = "tree-rename";

    name.replaceWith(input);

    line.draggable = false;

    input.focus();

    input.select();

    let done = false;

    const finish = (save: boolean): void => {
      if (done) {
        return;
      }

      done = true;

      if (save && input.value.trim() !== element.id) {
        const error = renameId(doc.root(), element, input.value.trim());

        if (error) {
          onProblem(error);
        } else {
          changed(true);
        }
      }

      render();
    };

    input.addEventListener("blur", () => finish(true));

    // "change" comes with enter, "cancel" doesn't exist for text: escape is handled as leaving without a change
    input.addEventListener("change", () => finish(true));

    input.addEventListener("beforeinput", (event) => {
      if (event.inputType === "insertLineBreak") {
        finish(true);
      }
    });
  }

  list.addEventListener("click", (event) => {
    const element = elementOf(event.target);

    if (!element) {
      return;
    }

    const what = (event.target as Element).closest<HTMLElement>("[data-do]")?.dataset.do;

    if (what === "fold") {
      if (!folded.delete(element)) {
        folded.add(element);
      }
    } else if (what === "lock") {
      if (!locked.delete(element)) {
        locked.add(element);
      }
    } else if (what === "hide") {
      toggleHidden(element);
    } else if (what === "children") {
      selection.enter(element as SVGElement);

      selection.selectAll();
    } else if (!(event.target instanceof HTMLInputElement)) {
      choose(element, event);

      return;
    }

    render();
  });

  list.addEventListener("dblclick", (event) => {
    // the first click has selected the element and rows were drawn again, so the target of the event is already gone
    const target = document.elementFromPoint(event.clientX, event.clientY);

    const element = elementOf(target);

    if (target && element && !target.closest("[data-do]")) {
      rename(target.closest("[data-row]") as HTMLElement, element);
    }
  });

  list.addEventListener("pointerover", (event) => onHover(elementOf(event.target)));

  list.addEventListener("pointerleave", () => onHover(null));

  host.querySelector(".tree-top")?.addEventListener("click", (event) => {
    const button = (event.target as Element).closest<HTMLElement>("button");

    if (button?.dataset.filter) {
      filter = button.dataset.filter as Filter;

      render();
    } else if (button) {
      selection.set(
        rows.filter((e) => isGraphics(e) && !(filter === "all" && e.parentElement !== (selection.scope() as Element))),
      );
    }
  });

  // ---- dragging rows

  const placeOf = (event: DragEvent, line: HTMLElement, element: Element): "above" | "below" | "inside" => {
    const box = line.getBoundingClientRect();

    const y = (event.clientY - box.y) / box.height;

    if (isContainer(element) && y > 0.25 && y < 0.75) {
      return "inside";
    }

    return y < 0.5 ? "above" : "below";
  };

  const clean = (): void => list.querySelectorAll("[data-drop]").forEach((e) => e.removeAttribute("data-drop"));

  list.addEventListener("dragstart", (event) => {
    const element = elementOf(event.target);

    if (element && filter === "all") {
      const all = selection.elements();

      dragged = all.includes(element as SVGGraphicsElement) ? all : [element];

      event.dataTransfer?.setData("text/x-layer", "");
    }
  });

  list.addEventListener("dragover", (event) => {
    const line = (event.target as Element).closest<HTMLElement>("[data-row]");

    clean();

    if (line && dragged.length > 0) {
      const element = rows[Number(line.dataset.row)];

      const place = placeOf(event, line, element);

      const parent = place === "inside" ? element : (element.parentElement as Element);

      if (refuseMove(dragged, parent) === null && !dragged.includes(element)) {
        event.preventDefault();

        line.dataset.drop = place;
      }
    }
  });

  list.addEventListener("drop", (event) => {
    const line = (event.target as Element).closest<HTMLElement>("[data-row]");

    if (line?.dataset.drop) {
      event.preventDefault();

      const element = rows[Number(line.dataset.row)];

      // the list goes from the top of the picture, the document from the bottom
      if (line.dataset.drop === "inside") {
        element.append(...dragged);
      } else {
        element[line.dataset.drop === "above" ? "after" : "before"](...dragged);
      }

      changed(true);
    }

    dragged = [];

    clean();
  });

  list.addEventListener("dragend", () => {
    dragged = [];

    clean();
  });

  doc.subscribe(({ preview }) => {
    if (!preview) {
      render();
    }
  });

  selection.subscribe(render);

  render();

  return { render, hidden: (element) => hidden.has(element) };
}
