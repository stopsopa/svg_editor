/**
 * Paint servers: linear and radial gradients as the fill or stroke of a shape (PLAN.md section 4, "Editing").
 *
 * A gradient is not a value of the shape. It is an element of its own in <defs>, which the shape points to
 * with url(#id). That indirection is where things go wrong (gallery of paint.html):
 *   G1  the gradient is used by several shapes: changing it for one changes all of them, unseen
 *   G2  stops out of order or outside of 0..1: the browser repairs them silently, the file keeps nonsense
 *   G3  the last but one stop is removed: a gradient of one stop is a plain colour, of none it is nothing
 *   G4  a new gradient takes an id which exists: the shape points to the wrong one
 *   G5  going back to a plain colour leaves the gradient in <defs> for ever
 *   G6  the stops of a gradient live in another one it refers to (href): "its" stops cannot be edited
 *       without changing that other one
 *
 * Patterns are not edited here: a <pattern> holds a drawing of its own. It is kept, can be picked as a
 * paint in the colour picker, and edited in the source.
 *
 * Two layers:
 *   pure core  - stops (offsets, order, adding with a colour between its neighbours, removing, moving),
 *                the css preview of a gradient. Tested in node (paint.lib.test.ts)
 *   controller - mountGradientEditor(): makes a gradient for a shape, edits its stops and vector, detaches
 *                a shared one, removes one nobody uses. Tested by paint.e2e.ts
 *
 * Usage:
 *
 *   const editor = mountGradientEditor(host, { target, property: "fill", root, commit, normalize, testId: "gr" });
 *   editor.render();     // after the selection or the document changed
 */
import { freeId, referencesIn } from "./clipboard.lib.ts";
import { parseHex, toHex } from "./color.lib.ts";
import { resolveProp, writeProp } from "./styleprop.lib.ts";

export type Stop = { offset: number; color: string; opacity: number };

export type GradientKind = "linear" | "radial";

/**
 * "50%" or "0.5" -> 0.5, kept inside of 0..1 (G2). Text which is not a number is 0, as browsers read it.
 */
export function parseOffset(text: string | null): number {
  const value = (text || "").trim();

  const number = value.endsWith("%") ? Number(value.slice(0, -1)) / 100 : Number(value);

  return Number.isFinite(number) && value !== "" ? Math.min(1, Math.max(0, number)) : 0;
}

export function formatOffset(offset: number): string {
  return String(Math.round(Math.min(1, Math.max(0, offset)) * 1000) / 1000);
}

/**
 * Stops as the browser draws them: each offset at least as big as the one before it (G2).
 */
export function orderStops(stops: Stop[]): Stop[] {
  let floor = 0;

  return stops.map((stop) => {
    floor = Math.max(floor, Math.min(1, Math.max(0, stop.offset)));

    return { ...stop, offset: floor };
  });
}

/**
 * The colour half way (or any part of the way) between two colours. Both have to be hex; for anything
 * else the first one is returned as it is: a named colour cannot be mixed without the browser.
 */
export function mix(a: string, b: string, part: number): string {
  const from = parseHex(a);

  const to = parseHex(b);

  if (from === null || to === null) {
    return a;
  }

  return toHex({ r: from.r + (to.r - from.r) * part, g: from.g + (to.g - from.g) * part, b: from.b + (to.b - from.b) * part });
}

/**
 * The stops with one more at that offset, coloured as the gradient is at that place, so that adding
 * a stop does not change the picture.
 */
export function addStop(stops: Stop[], offset: number): { stops: Stop[]; index: number } {
  const ordered = orderStops(stops);

  const at = Math.min(1, Math.max(0, offset));

  let index = ordered.findIndex((stop) => stop.offset > at);

  if (index === -1) {
    index = ordered.length;
  }

  const before = ordered[index - 1];

  const after = ordered[index];

  let added: Stop;

  if (before === undefined && after === undefined) {
    added = { offset: at, color: "#000000", opacity: 1 };
  } else if (before === undefined) {
    added = { ...after, offset: at };
  } else if (after === undefined) {
    added = { ...before, offset: at };
  } else {
    const span = after.offset - before.offset;

    const part = span === 0 ? 0 : (at - before.offset) / span;

    added = { offset: at, color: mix(before.color, after.color, part), opacity: Math.round((before.opacity + (after.opacity - before.opacity) * part) * 1000) / 1000 };
  }

  return { stops: [...ordered.slice(0, index), added, ...ordered.slice(index)], index };
}

/**
 * Why a stop cannot be removed; "" when it can (G3).
 */
export function removeBlocker(stops: Stop[]): string {
  return stops.length <= 2 ? "a gradient needs at least two stops" : "";
}

/**
 * The stops with one of them at another offset, never past its neighbours: stops do not change places.
 */
export function moveStop(stops: Stop[], index: number, offset: number): Stop[] {
  const ordered = orderStops(stops);

  const low = index === 0 ? 0 : ordered[index - 1].offset;

  const high = index === ordered.length - 1 ? 1 : ordered[index + 1].offset;

  return ordered.map((stop, position) => (position === index ? { ...stop, offset: Math.min(high, Math.max(low, offset)) } : stop));
}

/**
 * The gradient as a css background, for the strip the stops are shown on (always left to right).
 */
export function previewCss(stops: Stop[]): string {
  const ordered = orderStops(stops);

  if (ordered.length === 0) {
    return "none";
  }

  const parts = ordered.map((stop) => {
    const color = parseHex(stop.color);

    const paint = color === null || stop.opacity === 1 ? stop.color : `rgba(${color.r}, ${color.g}, ${color.b}, ${stop.opacity})`;

    return `${paint} ${Math.round(stop.offset * 1000) / 10}%`;
  });

  return `linear-gradient(to right, ${parts.join(", ")})`;
}

// ---- controller -----------------------------------------------------------------------------------------

const SVG = "http://www.w3.org/2000/svg";

const tags: Record<GradientKind, string> = { linear: "linearGradient", radial: "radialGradient" };

const vectors: Record<GradientKind, string[]> = { linear: ["x1", "y1", "x2", "y2"], radial: ["cx", "cy", "r"] };

// what a gradient without those attributes uses (in the units of the box of the shape)
const defaults: Record<string, string> = { x1: "0", y1: "0", x2: "1", y2: "0", cx: "0.5", cy: "0.5", r: "0.5" };

export type GradientEditorOptions = {
  // the one shape whose paint is edited, or null
  target: () => Element | null;
  property: "fill" | "stroke";
  root: () => SVGSVGElement | null;
  commit: () => void;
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

/**
 * The gradient a paint value points to, or null (a colour, a pattern, a missing id).
 */
export function gradientOf(root: SVGSVGElement, value: string | null): Element | null {
  const ids = referencesIn("fill", value || "");

  const found = ids.length === 0 ? null : root.querySelector(`[id="${CSS.escape(ids[0])}"]`);

  return found !== null && (found.localName === "linearGradient" || found.localName === "radialGradient") ? found : null;
}

/**
 * How many elements point to that id (G1). The gradient itself and what is inside of it do not count.
 */
export function usersOf(root: SVGSVGElement, id: string): number {
  let count = 0;

  for (const element of root.querySelectorAll("*")) {
    if ([...element.attributes].some((attribute) => referencesIn(attribute.name, attribute.value).includes(id))) {
      count += 1;
    }
  }

  return count;
}

function readStops(gradient: Element): Stop[] {
  return [...gradient.children]
    .filter((child) => child.localName === "stop")
    .map((stop) => {
      const opacity = Number(stop.getAttribute("stop-opacity") ?? "1");

      return { offset: parseOffset(stop.getAttribute("offset")), color: stop.getAttribute("stop-color") || "#000000", opacity: Number.isFinite(opacity) ? opacity : 1 };
    });
}

function writeStops(gradient: Element, stops: Stop[]): void {
  for (const child of [...gradient.children]) {
    if (child.localName === "stop") {
      child.remove();
    }
  }

  for (const stop of stops) {
    const element = document.createElementNS(SVG, "stop");

    element.setAttribute("offset", formatOffset(stop.offset));

    element.setAttribute("stop-color", stop.color);

    if (stop.opacity !== 1) {
      element.setAttribute("stop-opacity", String(stop.opacity));
    }

    gradient.append(element);
  }
}

export function mountGradientEditor(host: HTMLElement, options: GradientEditorOptions): { render: () => void } {
  const testId = options.testId;

  host.classList.add("gradient");

  const refuse = (reason: string): void => {
    if (options.onRefuse) {
      options.onRefuse(reason);
    }
  };

  function current(): { root: SVGSVGElement; target: Element; gradient: Element | null } | null {
    const root = options.root();

    const target = options.target();

    if (root === null || target === null) {
      return null;
    }

    return { root, target, gradient: gradientOf(root, resolveProp(target, options.property).declared) };
  }

  function ids(root: SVGSVGElement): string[] {
    return [root, ...root.querySelectorAll("[id]")].map((element) => element.getAttribute("id") || "").filter((id) => id !== "");
  }

  function defsOf(root: SVGSVGElement): Element {
    let defs = root.querySelector(":scope > defs");

    if (defs === null) {
      defs = document.createElementNS(SVG, "defs");

      root.prepend(defs);
    }

    return defs;
  }

  /**
   * Removes a gradient nobody points to any more (G5).
   */
  function drop(root: SVGSVGElement, gradient: Element): void {
    const id = gradient.getAttribute("id") || "";

    if (id !== "" && usersOf(root, id) === 0) {
      const defs = gradient.parentElement;

      gradient.remove();

      // a <defs> which this left empty goes too
      if (defs !== null && defs.localName === "defs" && defs.children.length === 0) {
        defs.remove();
      }
    }
  }

  /**
   * Gives the shape a new gradient of that kind: from the colour it has now to white.
   */
  function create(kind: GradientKind): void {
    const state = current();

    if (state === null) {
      return;
    }

    const resolved = resolveProp(state.target, options.property);

    const from = options.normalize(resolved.declared || "");

    const old = state.gradient;

    const stops = old === null ? [{ offset: 0, color: /^#[0-9a-f]{6}$/i.test(from) ? (resolved.declared as string) : "#000000", opacity: 1 }, { offset: 1, color: "#ffffff", opacity: 1 }] : readStops(old);

    const gradient = document.createElementNS(SVG, tags[kind]);

    // an id of its own, whatever is already there (G4)
    gradient.setAttribute("id", freeId(kind === "linear" ? "linear" : "radial", ids(state.root)));

    writeStops(gradient, stops);

    defsOf(state.root).append(gradient);

    writeProp(state.target, options.property, `url(#${gradient.getAttribute("id")})`);

    if (old !== null) {
      drop(state.root, old);
    }

    options.commit();
  }

  /**
   * Back to a plain colour: the first stop of the gradient.
   */
  function solid(): void {
    const state = current();

    if (state === null || state.gradient === null) {
      return;
    }

    const stops = readStops(state.gradient);

    writeProp(state.target, options.property, stops.length === 0 ? "#000000" : stops[0].color);

    drop(state.root, state.gradient);

    options.commit();
  }

  /**
   * A copy of the gradient for this shape alone (G1).
   */
  function detach(): void {
    const state = current();

    if (state === null || state.gradient === null) {
      return;
    }

    const copy = state.gradient.cloneNode(true) as Element;

    copy.setAttribute("id", freeId(state.gradient.getAttribute("id") || "gradient", ids(state.root)));

    state.gradient.after(copy);

    writeProp(state.target, options.property, `url(#${copy.getAttribute("id")})`);

    options.commit();
  }

  function change(edit: (stops: Stop[]) => Stop[] | string): void {
    const state = current();

    if (state === null || state.gradient === null) {
      return;
    }

    const result = edit(readStops(state.gradient));

    if (typeof result === "string") {
      refuse(result);

      render();

      return;
    }

    writeStops(state.gradient, orderStops(result));

    options.commit();
  }

  function render(): void {
    const state = current();

    host.setAttribute("data-kind", state === null || state.gradient === null ? "none" : state.gradient.localName === "linearGradient" ? "linear" : "radial");

    if (state === null) {
      host.replaceChildren();

      return;
    }

    const kindButton = (kind: GradientKind | "solid", text: string): HTMLElement => {
      const active = kind === "solid" ? state.gradient === null : state.gradient !== null && state.gradient.localName === tags[kind];

      const button = make("button", { type: "button", class: "gradient-kind", "data-testid": `${testId}-kind-${kind}`, "aria-pressed": String(active) }, [text]);

      button.addEventListener("click", () => {
        if (active) {
          return;
        }

        if (kind === "solid") {
          solid();
        } else {
          create(kind);
        }
      });

      return button;
    };

    const pieces: HTMLElement[] = [make("div", { class: "gradient-kinds" }, [kindButton("solid", "plain colour"), kindButton("linear", "linear gradient"), kindButton("radial", "radial gradient")])];

    const gradient = state.gradient;

    if (gradient !== null) {
      const id = gradient.getAttribute("id") || "";

      const users = usersOf(state.root, id);

      const kind: GradientKind = gradient.localName === "linearGradient" ? "linear" : "radial";

      const stops = readStops(gradient);

      const info = make("p", { class: "gradient-info", "data-testid": `${testId}-info`, "data-users": String(users) }, [`#${id}`]);

      // shared: said, with the way out (G1)
      if (users > 1) {
        const own = make("button", { type: "button", class: "gradient-kind", "data-testid": `${testId}-detach` }, ["make a copy for this shape"]);

        own.addEventListener("click", detach);

        info.append(` is used by ${users} shapes: a change here changes all of them. `, own);
      }

      pieces.push(info);

      // stops which live in another gradient cannot be edited as this one's (G6)
      const borrowed = stops.length === 0 && (gradient.hasAttribute("href") || gradient.hasAttribute("xlink:href"));

      if (borrowed) {
        const from = gradient.getAttribute("href") || gradient.getAttribute("xlink:href") || "";

        const take = make("button", { type: "button", class: "gradient-kind", "data-testid": `${testId}-own-stops` }, ["give it stops of its own"]);

        take.addEventListener("click", () => {
          const source = gradientOf(state.root, `url(${from})`);

          writeStops(gradient, source === null ? [] : readStops(source));

          gradient.removeAttribute("href");

          gradient.removeAttribute("xlink:href");

          options.commit();
        });

        pieces.push(make("p", { class: "gradient-info", "data-testid": `${testId}-borrowed` }, [`Its stops are those of ${from}. `, take]));
      } else {
        const strip = make("div", { class: "gradient-strip", "data-testid": `${testId}-strip` });

        strip.style.background = previewCss(stops);

        // a click on the strip adds a stop there
        strip.addEventListener("click", (event) => {
          const box = strip.getBoundingClientRect();

          change((list) => addStop(list, (event.clientX - box.left) / box.width).stops);
        });

        pieces.push(strip);

        pieces.push(
          make(
            "div",
            { class: "gradient-stops", "data-testid": `${testId}-stops` },
            stops.map((stop, index) => {
              const offset = make("input", { type: "text", class: "gradient-field", "data-testid": `${testId}-offset-${index}`, "aria-label": `offset of stop ${index + 1}` }) as HTMLInputElement;

              offset.value = formatOffset(stop.offset);

              offset.addEventListener("change", () => {
                const value = offset.value.trim();

                if (!/^(\d+\.?\d*|\.\d+)%?$/.test(value)) {
                  refuse("an offset is a number from 0 to 1, or a percentage");

                  render();

                  return;
                }

                change((list) => moveStop(list, index, parseOffset(value)));
              });

              const color = make("input", { type: "text", class: "gradient-field gradient-color", "data-testid": `${testId}-color-${index}`, "aria-label": `colour of stop ${index + 1}` }) as HTMLInputElement;

              color.value = stop.color;

              color.addEventListener("change", () => {
                const value = color.value.trim();

                if (options.normalize(value) === "" || /^(none|url\()/i.test(value)) {
                  refuse(`"${value}" is not a colour`);

                  render();

                  return;
                }

                change((list) => list.map((item, position) => (position === index ? { ...item, color: value } : item)));
              });

              const swatch = make("span", { class: "gradient-swatch" });

              swatch.style.background = stop.color;

              const remove = make("button", { type: "button", class: "gradient-kind", "data-testid": `${testId}-remove-${index}`, "aria-label": `remove stop ${index + 1}` }, ["remove"]);

              remove.addEventListener("click", () => change((list) => removeBlocker(list) || list.filter((_item, position) => position !== index)));

              return make("div", { class: "gradient-stop", "data-testid": `${testId}-stop-${index}` }, [swatch, offset, color, remove]);
            }),
          ),
        );
      }

      // where the gradient runs, in the units it declares
      const units = gradient.getAttribute("gradientUnits") === "userSpaceOnUse" ? "units of the drawing" : "parts of the box of the shape (0 to 1)";

      pieces.push(
        make("div", { class: "gradient-vector", "data-testid": `${testId}-vector` }, [
          make("span", { class: "gradient-units" }, [units]),
          ...vectors[kind].map((name) => {
            const field = make("input", { type: "text", class: "gradient-field", "data-testid": `${testId}-${name}`, "aria-label": name }) as HTMLInputElement;

            field.value = gradient.getAttribute(name) ?? defaults[name];

            field.addEventListener("change", () => {
              const value = field.value.trim();

              if (!/^-?(\d+\.?\d*|\.\d+)%?$/.test(value)) {
                refuse(`${name} is a number`);

                render();

                return;
              }

              gradient.setAttribute(name, value);

              options.commit();
            });

            return make("label", { class: "gradient-label" }, [name, field]);
          }),
        ]),
      );
    }

    host.replaceChildren(...pieces);
  }

  render();

  return { render };
}
