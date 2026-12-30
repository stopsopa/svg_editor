/**
 * Filter effects: a small set of ready effects with sliders - drop shadow, glow, blur (PLAN.md section 4.17).
 *
 * Not a general filter editor: svg filters are small programs (about 17 building blocks wired into a
 * graph), editing any of them is a product of its own. Here three presets are written and recognised;
 * every other filter is "custom": it keeps working, is never touched, and can only be taken off a shape.
 *
 *   drop shadow   <filter><feDropShadow dx dy stdDeviation flood-color flood-opacity/></filter>
 *   glow          the same with no offset
 *   blur          <filter><feGaussianBlur stdDeviation/></filter>
 *
 * What goes wrong (gallery of filter.html; ids as in the plan):
 *   L1  the shadow or blur is cut off: a filter draws only inside of its region, by default barely
 *       bigger than the shape
 *   L2  the effect vanishes on a horizontal or vertical line: the default region is a percentage of a
 *       box which has no height
 *   L3  changing a slider changes another shape too: both used the same filter
 *   L4  unused <filter> elements pile up in <defs>
 *   L5  a custom filter which only looks similar is rewritten as a preset
 *   L6  the id of a new filter is one which exists already
 *
 * Two layers:
 *   pure core  - description of a preset filter, recognising one, the region it needs. Tested in node
 *   controller - mountFilterPanel(): presets and sliders for the one selected shape. Tested by filter.e2e.ts
 *
 * Usage:
 *
 *   const panel = mountFilterPanel(host, { target, root, commit, defaults, max, normalize, testId: "fx" });
 *   panel.render();     // after the selection or the document changed
 */
import { freeId } from "./clipboard.lib.ts";
import { usersOf } from "./paint.lib.ts";
import { resetProp, resolveProp, writeProp } from "./styleprop.lib.ts";

export type Preset = "shadow" | "glow" | "blur";

export type Params = { dx: number; dy: number; blur: number; color: string; opacity: number };

export type FilterDesc = { tag: string; attributes: Record<string, string>; children: FilterDesc[] };

export type Region = { x: number; y: number; width: number; height: number };

export type FilterDefaults = {
  shadow: { dx: number; dy: number; blur: number; color: string; opacity: number };
  glow: { blur: number; color: string; opacity: number };
  blur: { amount: number };
  max: { offset: number; blur: number };
};

const n = (value: number): string => String(Math.round(value * 1000) / 1000);

/**
 * The parameters a preset starts with, from the defaults of the config.
 */
export function startParams(preset: Preset, defaults: FilterDefaults): Params {
  if (preset === "shadow") {
    return { ...defaults.shadow };
  }

  if (preset === "glow") {
    return { dx: 0, dy: 0, ...defaults.glow };
  }

  return { dx: 0, dy: 0, blur: defaults.blur.amount, color: "#000000", opacity: 1 };
}

/**
 * The part of the drawing a filter is allowed to draw in: the box of the shape with room on every side
 * for the blur (it fades out over about three times its amount) and the offset (L1). Given in absolute
 * units, so a box of no height still has a region (L2).
 * stroke: the width of the stroke of the shape, which its box does not include.
 */
export function regionFor(box: Region, params: Params, stroke = 0): Region {
  const room = 3 * Math.max(0, params.blur) + stroke / 2 + 1;

  const left = box.x - room + Math.min(0, params.dx);

  const top = box.y - room + Math.min(0, params.dy);

  const right = box.x + box.width + room + Math.max(0, params.dx);

  const bottom = box.y + box.height + room + Math.max(0, params.dy);

  return { x: left, y: top, width: right - left, height: bottom - top };
}

/**
 * The <filter> of a preset, as a description. The id is given by the caller.
 */
export function buildFilter(preset: Preset, params: Params, region: Region): FilterDesc {
  const attributes = { filterUnits: "userSpaceOnUse", x: n(region.x), y: n(region.y), width: n(region.width), height: n(region.height) };

  if (preset === "blur") {
    return { tag: "filter", attributes, children: [{ tag: "feGaussianBlur", attributes: { stdDeviation: n(params.blur) }, children: [] }] };
  }

  const offset = preset === "glow" ? { dx: "0", dy: "0" } : { dx: n(params.dx), dy: n(params.dy) };

  return {
    tag: "filter",
    attributes,
    children: [{ tag: "feDropShadow", attributes: { ...offset, stdDeviation: n(params.blur), "flood-color": params.color, "flood-opacity": n(params.opacity) }, children: [] }],
  };
}

const regionNames = ["id", "filterUnits", "x", "y", "width", "height"];

/**
 * Is this filter one of the presets, exactly? Then its sliders can be shown again after a reload.
 * Anything else, also a filter with one more attribute or one more primitive, is "custom" (L5).
 */
export function recognise(filter: FilterDesc): { preset: Preset; params: Params } | "custom" {
  if (filter.tag !== "filter" || filter.children.length !== 1 || Object.keys(filter.attributes).some((name) => !regionNames.includes(name))) {
    return "custom";
  }

  // only the kind of region this module writes
  if (filter.attributes.filterUnits !== "userSpaceOnUse") {
    return "custom";
  }

  const [primitive] = filter.children;

  if (primitive.children.length > 0) {
    return "custom";
  }

  const a = primitive.attributes;

  const number = (name: string): number | null => {
    const value = Number(a[name]);

    return a[name] !== undefined && a[name].trim() !== "" && Number.isFinite(value) ? value : null;
  };

  const blur = number("stdDeviation");

  if (blur === null || blur < 0) {
    return "custom";
  }

  if (primitive.tag === "feGaussianBlur") {
    return Object.keys(a).length === 1 ? { preset: "blur", params: { dx: 0, dy: 0, blur, color: "#000000", opacity: 1 } } : "custom";
  }

  if (primitive.tag !== "feDropShadow" || Object.keys(a).some((name) => !["dx", "dy", "stdDeviation", "flood-color", "flood-opacity"].includes(name))) {
    return "custom";
  }

  const dx = number("dx");

  const dy = number("dy");

  const opacity = number("flood-opacity");

  if (dx === null || dy === null || opacity === null || a["flood-color"] === undefined) {
    return "custom";
  }

  return { preset: dx === 0 && dy === 0 ? "glow" : "shadow", params: { dx, dy, blur, color: a["flood-color"], opacity } };
}

/**
 * A value of a slider kept inside of what the config allows.
 */
export function clampParam(name: "dx" | "dy" | "blur" | "opacity", value: number, max: FilterDefaults["max"]): number {
  if (!Number.isFinite(value)) {
    return 0;
  }

  if (name === "opacity") {
    return Math.min(1, Math.max(0, value));
  }

  if (name === "blur") {
    return Math.min(max.blur, Math.max(0, value));
  }

  return Math.min(max.offset, Math.max(-max.offset, value));
}

// ---- controller -----------------------------------------------------------------------------------------

const SVG = "http://www.w3.org/2000/svg";

export type FilterPanelOptions = {
  // the one shape the effect is on, or null
  target: () => SVGGraphicsElement | null;
  root: () => SVGSVGElement | null;
  commit: () => void;
  defaults: FilterDefaults;
  // text of a colour -> normalised form, "" when it is not a colour
  normalize: (text: string) => string;
  onRefuse?: (reason: string) => void;
  // prefix of data-testid of the pieces
  testId: string;
};

function make(tag: string, attributes: Record<string, string> = {}, children: (Node | string)[] = []): HTMLElement {
  const node = document.createElement(tag);

  for (const [name, value] of Object.entries(attributes)) {
    node.setAttribute(name, value);
  }

  node.append(...children);

  return node;
}

function describe(element: Element): FilterDesc {
  const attributes: Record<string, string> = {};

  for (const attribute of [...element.attributes]) {
    attributes[attribute.name] = attribute.value;
  }

  return { tag: element.localName, attributes, children: [...element.children].map(describe) };
}

export function mountFilterPanel(host: HTMLElement, options: FilterPanelOptions): { render: () => void } {
  const testId = options.testId;

  host.classList.add("filter-panel");

  /**
   * The filter the shape points to, or null.
   */
  function filterOf(root: SVGSVGElement, target: Element): Element | null {
    const value = resolveProp(target, "filter").declared || "";

    const match = /url\(\s*["']?#([^"')\s]+)["']?\s*\)/.exec(value);

    const found = match === null ? null : root.querySelector(`[id="${CSS.escape(match[1])}"]`);

    return found !== null && found.localName === "filter" ? found : null;
  }

  function ids(root: SVGSVGElement): string[] {
    return [root, ...root.querySelectorAll("[id]")].map((element) => element.getAttribute("id") || "").filter((id) => id !== "");
  }

  /**
   * Writes a preset into a filter element: its region and its one primitive.
   */
  function fill(element: Element, preset: Preset, params: Params, target: SVGGraphicsElement): void {
    const box = target.getBBox();

    const stroke = Number.parseFloat(getComputedStyle(target).strokeWidth) || 0;

    const visible = getComputedStyle(target).stroke !== "none";

    const description = buildFilter(preset, params, regionFor({ x: box.x, y: box.y, width: box.width, height: box.height }, params, visible ? stroke : 0));

    for (const [name, value] of Object.entries(description.attributes)) {
      element.setAttribute(name, value);
    }

    const primitive = document.createElementNS(SVG, description.children[0].tag);

    for (const [name, value] of Object.entries(description.children[0].attributes)) {
      primitive.setAttribute(name, value);
    }

    element.replaceChildren(primitive);
  }

  /**
   * Removes a preset filter nobody points to (L4). A custom one is never removed.
   */
  function drop(root: SVGSVGElement, filter: Element): void {
    const id = filter.getAttribute("id") || "";

    if (recognise(describe(filter)) !== "custom" && id !== "" && usersOf(root, id) === 0) {
      const defs = filter.parentElement;

      filter.remove();

      if (defs !== null && defs.localName === "defs" && defs.children.length === 0) {
        defs.remove();
      }
    }
  }

  /**
   * Gives the shape that preset with those parameters. A preset filter of its own is rewritten in place;
   * a shared one is copied first (L3); a new one gets a free id (L6).
   */
  function apply(preset: Preset, params: Params): void {
    const root = options.root();

    const target = options.target();

    if (root === null || target === null) {
      return;
    }

    const old = filterOf(root, target);

    const known = old === null ? "custom" : recognise(describe(old));

    // its own filter of the same kind is rewritten in place; another kind is another filter, named after it
    const reusable = old !== null && known !== "custom" && known.preset === preset && usersOf(root, old.getAttribute("id") || "") === 1;

    let filter = old;

    if (!reusable || filter === null) {
      filter = document.createElementNS(SVG, "filter");

      filter.setAttribute("id", freeId(preset, ids(root)));

      let defs = root.querySelector(":scope > defs");

      if (defs === null) {
        defs = document.createElementNS(SVG, "defs");

        root.prepend(defs);
      }

      defs.append(filter);
    }

    fill(filter, preset, params, target);

    if (filter !== old) {
      writeProp(target, "filter", `url(#${filter.getAttribute("id")})`);

      if (old !== null) {
        drop(root, old);
      }
    }
  }

  function remove(): void {
    const root = options.root();

    const target = options.target();

    if (root === null || target === null) {
      return;
    }

    const old = filterOf(root, target);

    resetProp(target, "filter");

    if (old !== null) {
      drop(root, old);
    }

    options.commit();
  }

  function render(): void {
    const root = options.root();

    const target = options.target();

    if (root === null || target === null) {
      host.setAttribute("data-effect", "");

      host.replaceChildren();

      return;
    }

    const filter = filterOf(root, target);

    const known = filter === null ? null : recognise(describe(filter));

    const declared = resolveProp(target, "filter").declared;

    // something says filter=... but it is not one of ours: left alone
    const custom = known === "custom" || (filter === null && declared !== null && declared.trim() !== "" && declared.trim() !== "none");

    const current = known !== null && known !== "custom" ? known : null;

    host.setAttribute("data-effect", custom ? "custom" : current === null ? "none" : current.preset);

    const choice = (name: Preset | "none", label: string): HTMLElement => {
      const active = name === "none" ? current === null && !custom : current !== null && current.preset === name;

      const button = make("button", { type: "button", class: "filter-choice", "data-testid": `${testId}-preset-${name}`, "aria-pressed": String(active) }, [label]);

      button.toggleAttribute("disabled", custom && name !== "none");

      button.addEventListener("click", () => {
        if (active) {
          return;
        }

        if (name === "none") {
          remove();

          return;
        }

        // going from one preset to another keeps what they share (the blur, the colour)
        const start = startParams(name, options.defaults);

        apply(name, current === null ? start : { ...start, blur: current.params.blur, color: name === "blur" ? start.color : current.preset === "blur" ? start.color : current.params.color });

        options.commit();
      });

      return button;
    };

    const pieces: HTMLElement[] = [make("div", { class: "filter-choices" }, [choice("none", "none"), choice("shadow", "drop shadow"), choice("glow", "glow"), choice("blur", "blur")])];

    if (custom) {
      const off = make("button", { type: "button", class: "filter-choice", "data-testid": `${testId}-remove` }, ["remove effect from this shape"]);

      off.addEventListener("click", remove);

      pieces.push(make("p", { class: "filter-note", "data-testid": `${testId}-custom` }, ["Custom filter: it is kept as it is and edited in the source. ", off]));
    }

    if (current !== null && filter !== null) {
      const users = usersOf(root, filter.getAttribute("id") || "");

      if (users > 1) {
        pieces.push(make("p", { class: "filter-note", "data-testid": `${testId}-shared` }, [`Used by ${users} shapes: a change makes a copy for this one.`]));
      }

      const slider = (name: "dx" | "dy" | "blur" | "opacity", label: string, min: number, max: number): HTMLElement => {
        const input = make("input", { type: "range", min: String(min), max: String(max), step: name === "opacity" ? "0.05" : "0.1", "data-testid": `${testId}-${name}`, "aria-label": label }) as HTMLInputElement;

        input.value = String(current.params[name]);

        const value = make("span", { class: "filter-value", "data-testid": `${testId}-${name}-value` }, [n(current.params[name])]);

        // released: written, as one step
        input.addEventListener("change", () => {
          apply(current.preset, { ...current.params, [name]: clampParam(name, Number(input.value), options.defaults.max) });

          options.commit();
        });

        input.addEventListener("input", () => {
          value.textContent = n(Number(input.value));
        });

        return make("label", { class: "filter-slider" }, [make("span", { class: "filter-name" }, [label]), input, value]);
      };

      const { max } = options.defaults;

      if (current.preset === "shadow") {
        pieces.push(slider("dx", "offset x", -max.offset, max.offset), slider("dy", "offset y", -max.offset, max.offset));
      }

      pieces.push(slider("blur", current.preset === "blur" ? "amount" : "blur", 0, max.blur));

      if (current.preset !== "blur") {
        pieces.push(slider("opacity", "opacity", 0, 1));

        const color = make("input", { type: "text", class: "filter-color", "data-testid": `${testId}-color`, "aria-label": "colour of the effect" }) as HTMLInputElement;

        color.value = current.params.color;

        color.addEventListener("change", () => {
          const text = color.value.trim();

          if (options.normalize(text) === "" || /^(none|url\()/i.test(text)) {
            if (options.onRefuse) {
              options.onRefuse(`"${text}" is not a colour`);
            }

            render();

            return;
          }

          apply(current.preset, { ...current.params, color: text });

          options.commit();
        });

        pieces.push(make("label", { class: "filter-slider" }, [make("span", { class: "filter-name" }, ["colour"]), color]));
      }
    }

    host.replaceChildren(...pieces);
  }

  render();

  return { render };
}
