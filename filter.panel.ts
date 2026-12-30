/** Effect of the selected element: shadow, glow, blur with sliders. Rules are in filter.lib.ts. */
import type { Config } from "./config.ts";
import { buildFilter, recogniseFilter, type Effect, type FilterNode } from "./filter.lib.ts";
import { formatNumber } from "./geometry.lib.ts";
import { defsOf, freeId, idFromUrl, ownDefinition, removeUnused } from "./paint.lib.ts";
import { toHex } from "./styleprop.lib.ts";

export type FilterHost = {
  element: () => SVGGraphicsElement | null;
  root: () => SVGSVGElement;
  /** size of the frame of the document, effects are counted from it */
  size: () => number;
  changed: (finished: boolean) => void;
};

const NS = "http://www.w3.org/2000/svg";

const describe = (element: Element): FilterNode => ({
  name: element.localName,
  attributes: Object.fromEntries([...element.attributes].map((a) => [a.name, a.value])),
  children: [...element.children].map(describe),
});

function toElement({ name, attributes, children }: FilterNode): Element {
  const element = document.createElementNS(NS, name);

  Object.entries(attributes).forEach(([key, value]) => element.setAttribute(key, value));

  element.append(...children.map(toElement));

  return element;
}

const filterOf = (element: SVGElement): string | null =>
  idFromUrl(element.style.getPropertyValue("filter") || element.getAttribute("filter"));

/** The region depends on the box of the shape, so it is counted again when the shape changes */
export function refreshEffect(root: SVGSVGElement, element: SVGGraphicsElement): void {
  const id = filterOf(element);

  const definition = id ? root.querySelector(`filter#${CSS.escape(id)}`) : null;

  const effect = definition && recogniseFilter(describe(definition));

  if (definition && effect && effect !== "custom") {
    const { attributes } = toNode(element, definition.id, effect);

    ["x", "y", "width", "height"].forEach((name) => {
      if (definition.getAttribute(name) !== attributes[name]) {
        definition.setAttribute(name, attributes[name]);
      }
    });
  }
}

function toNode(element: SVGGraphicsElement, id: string, effect: Effect): FilterNode {
  const { stroke, strokeWidth } = getComputedStyle(element);

  const { x, y, width, height } = element.getBBox();

  // miter corners reach further than a half of the line
  return buildFilter(id, effect, { x, y, width, height }, stroke === "none" ? 0 : parseFloat(strokeWidth) * 2);
}

export function applyEffect(root: SVGSVGElement, element: SVGGraphicsElement, effect: Effect | null): void {
  const old = filterOf(element);

  if (effect === null) {
    element.removeAttribute("filter");

    element.style.removeProperty("filter");

    if (element.getAttribute("style") === "") {
      element.removeAttribute("style");
    }

    const definition = old ? root.querySelector(`#${CSS.escape(old)}`) : null;

    // somebody's own filter is never removed
    if (definition && recogniseFilter(describe(definition)) !== "custom") {
      removeUnused(root, old);
    }

    return;
  }

  const existing = old
    ? ownDefinition(root, element, old, (id) => element.setAttribute("filter", `url(#${id})`))
    : null;

  if (existing && recogniseFilter(describe(existing)) !== "custom") {
    existing.replaceWith(toElement(toNode(element, existing.id, effect)));

    return;
  }

  const id = freeId(root, effect.preset);

  defsOf(root).append(toElement(toNode(element, id, effect)));

  element.setAttribute("filter", `url(#${id})`);
}

export function mountFilter(
  host: HTMLElement,
  { element, root, size, changed }: FilterHost,
  config: Config,
): { render: () => void } {
  let busy = false;

  const current = (): Effect | "custom" | null => {
    const target = element();

    const id = target && filterOf(target);

    if (!id) {
      return null;
    }

    const definition = root().querySelector(`#${CSS.escape(id)}`);

    return definition ? recogniseFilter(describe(definition)) : "custom";
  };

  /** config has parts of the frame, the file needs units */
  function fresh(preset: Effect["preset"]): Effect {
    const unit = (part: number): number => Number(formatNumber(part * size(), 2));

    const { shadow, glow, blur } = config.filter;

    return preset === "shadow"
      ? { preset, ...shadow, dx: unit(shadow.dx), dy: unit(shadow.dy), blur: unit(shadow.blur) }
      : preset === "glow"
        ? { preset, ...glow, blur: unit(glow.blur) }
        : { preset, amount: unit(blur.amount) };
  }

  function render(): void {
    if (busy) {
      return;
    }

    host.hidden = element() === null;

    if (host.hidden) {
      return;
    }

    const effect = current();

    const max = config.filter.max * size();

    const slider = (key: string, value: number, from: number, to: number): string =>
      `<label class="paint-row">${key} <input type="range" min="${from}" max="${to}" step="${to / 100}" value="${value}" data-key="${key}" data-testid="effect-${key}" /></label>`;

    const color = (value: string): string =>
      `<label class="paint-row">color <input type="color" value="${toHex(value) || "#000000"}" data-key="color" data-testid="effect-color" /></label>`;

    const controls =
      effect === null
        ? ""
        : effect === "custom"
          ? `<p data-testid="effect-custom">Custom filter: visible and kept, edit it in the source.</p>`
          : effect.preset === "blur"
            ? slider("amount", effect.amount, 0, max)
            : (effect.preset === "shadow"
                ? slider("dx", effect.dx, -max, max) + slider("dy", effect.dy, -max, max)
                : "") +
              slider("blur", effect.blur, 0, max) +
              color(effect.color) +
              slider("opacity", effect.opacity, 0, 1);

    const chosen = effect === null ? "none" : effect === "custom" ? "custom" : effect.preset;

    host.classList.add("paint-panel");

    host.innerHTML = `<fieldset><legend>effect</legend>
      <select data-testid="effect" aria-label="effect">${[
        "none",
        "shadow",
        "glow",
        "blur",
        ...(chosen === "custom" ? ["custom"] : []),
      ]
        .map((name) => `<option ${name === chosen ? "selected" : ""}>${name}</option>`)
        .join("")}</select>${controls}</fieldset>`;
  }

  function apply(target: HTMLInputElement, finished: boolean): void {
    const shape = element();

    if (!shape) {
      return;
    }

    if (!target.dataset.key) {
      applyEffect(root(), shape, target.value === "none" ? null : fresh(target.value as Effect["preset"]));
    } else {
      const effect = current();

      if (effect && effect !== "custom") {
        const value = target.type === "color" ? target.value : Number(target.value);

        applyEffect(root(), shape, { ...effect, [target.dataset.key]: value } as Effect);
      }
    }

    changed(finished);
  }

  host.addEventListener("input", (event) => {
    const target = event.target as HTMLInputElement;

    if (target.dataset.key) {
      busy = true;

      apply(target, false);
    }
  });

  host.addEventListener("change", (event) => {
    busy = false;

    apply(event.target as HTMLInputElement, true);

    render();
  });

  render();

  return { render };
}
