/**
 * Stroke and fill: all plain paint properties of the selected shapes, in one panel
 * (PLAN.md section 4, "Editing").
 *
 *   fill, fill-rule, fill-opacity
 *   stroke, stroke-width (presets of the config, free value, steps), stroke-linecap, stroke-linejoin,
 *   stroke-dasharray (presets), stroke-opacity
 *   opacity
 *
 * Every value is read and written through styleprop.lib.ts, so the panel shows what is really painted,
 * says where each value comes from, and a change touches the selected shapes only. Colours are picked
 * with color.lib.ts.
 *
 * What goes wrong (gallery of style.html):
 *   Y1  several shapes are selected and the panel shows the value of the first one as if all had it
 *   Y2  "solid line" is written as stroke-dasharray="" (an invalid value) instead of being no declaration
 *   Y3  a value out of range reaches the file: opacity 5, a negative width
 *   Y4  stepping the width with the buttons gives 1.4999999999 or goes below zero
 *   Y5  paint is written onto an element the editor has no tool for (an <image>, a <use>)
 *   Y6  a value which comes from a group is shown as the shape's own, with nothing to tell them apart
 *
 * Two layers:
 *   pure core  - the list of properties, validation, stepping of the width, the common value of several
 *                shapes. Tested in node (style.lib.test.ts)
 *   controller - mountStylePanel(): the controls. Tested by style.e2e.ts
 *
 * Usage:
 *
 *   const panel = mountStylePanel(host, { selected, commit, paintable, label, options, testId: "style" });
 *   panel.render();     // after the selection or the document changed
 */
import { mountColorPicker } from "./color.lib.ts";
import { collectColors, normalizeColor, resetProp, resolveProp, sourceLabel, writeProp } from "./styleprop.lib.ts";
import type { ResolvedProp } from "./styleprop.lib.ts";

export type StyleOptions = {
  widths: number[];
  widthStep: number;
  dashPresets: string[];
  palette: string[];
};

export const choices: Record<string, string[]> = {
  "stroke-linecap": ["butt", "round", "square"],
  "stroke-linejoin": ["miter", "round", "bevel"],
  "fill-rule": ["nonzero", "evenodd"],
};

const opacities = ["opacity", "fill-opacity", "stroke-opacity"];

/**
 * Why a text cannot be the value of that property; "" when it can (Y3).
 */
export function styleBlocker(name: string, text: string): string {
  const value = text.trim();

  if (name === "stroke-width") {
    if (!/^(\d+\.?\d*|\.\d+)$/.test(value)) {
      return "width is a number, 0 or more";
    }

    return "";
  }

  if (opacities.includes(name)) {
    if (!/^(\d+\.?\d*|\.\d+)$/.test(value) || Number(value) > 1) {
      return "opacity is a number from 0 to 1";
    }

    return "";
  }

  if (name === "stroke-dasharray") {
    if (value === "" || value === "none") {
      return "";
    }

    const parts = value.split(/[\s,]+/);

    if (parts.some((part) => !/^(\d+\.?\d*|\.\d+)$/.test(part))) {
      return "dashes are numbers: lengths of dash and gap";
    }

    return parts.every((part) => Number(part) === 0) ? "dashes of no length draw nothing" : "";
  }

  if (name in choices) {
    return choices[name].includes(value) ? "" : `${name} is one of: ${choices[name].join(", ")}`;
  }

  return "";
}

/**
 * The next width when stepping up or down: a whole number of steps, never below zero, without the
 * noise of floating point (Y4).
 */
export function stepWidth(current: number, step: number, direction: 1 | -1): string {
  const base = Number.isFinite(current) ? current : 0;

  // onto the grid of steps first: 1.2 with a step of 0.5 goes to 1.5 or to 1
  const onGrid = direction === 1 ? Math.floor(base / step + 1e-9) * step + step : Math.ceil(base / step - 1e-9) * step - step;

  return String(Math.round(Math.max(0, onGrid) * 1e6) / 1e6);
}

/**
 * The value all the shapes share, or null when they differ (Y1). Compared as painted, not as written.
 */
export function common(values: string[]): string | null {
  if (values.length === 0) {
    return null;
  }

  return values.every((value) => value === values[0]) ? values[0] : null;
}

/**
 * Is a dash preset the one in effect. "" (the solid line) matches no dashes, however that is said.
 */
export function sameDashes(preset: string, effective: string): boolean {
  const numbers = (text: string): string =>
    text
      .replace(/px/g, "")
      .split(/[\s,]+/)
      .filter((part) => part !== "" && part !== "none")
      .map(Number)
      .join(" ");

  return numbers(preset) === numbers(effective);
}

// ---- controller -----------------------------------------------------------------------------------------

export type StylePanelOptions = {
  selected: () => Element[];
  // shapes were changed: one step of history
  commit: () => void;
  // may paint be written onto that element (an element without a tool is sealed, Y5)
  paintable: (element: Element) => boolean;
  // how an element is named in "inherited from ..."
  label: (element: Element) => string;
  root: () => SVGSVGElement | null;
  options: StyleOptions;
  // a write was refused or had no effect
  onWarning?: (text: string) => void;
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

export function mountStylePanel(host: HTMLElement, options: StylePanelOptions): { render: () => void } {
  const testId = options.testId;

  host.classList.add("style-panel");

  const targets = (): Element[] => options.selected().filter((element) => options.paintable(element));

  const resolved = (name: string): ResolvedProp[] => targets().map((element) => resolveProp(element, name));

  /**
   * Writes one property onto every selected shape, as one step.
   */
  function write(name: string, value: string): void {
    const reason = styleBlocker(name, value);

    if (reason !== "") {
      if (options.onWarning) {
        options.onWarning(reason);
      }

      render();

      return;
    }

    const warnings: string[] = [];

    for (const element of targets()) {
      // "solid" is the absence of dashes: nothing to declare (Y2)
      if (name === "stroke-dasharray" && (value.trim() === "" || value.trim() === "none")) {
        resetProp(element, name);

        // a parent may still give dashes: then "none" has to be said
        if (!sameDashes("", resolveProp(element, name).effective)) {
          writeProp(element, name, "none");
        }
      } else {
        const result = writeProp(element, name, value.trim());

        if (result.warning !== null) {
          warnings.push(result.warning);
        }
      }
    }

    if (warnings.length > 0 && options.onWarning) {
      options.onWarning(warnings[0]);
    }

    options.commit();
  }

  function reset(name: string): void {
    for (const element of targets()) {
      resetProp(element, name);
    }

    options.commit();
  }

  /**
   * "own" / "inherited from <g#icons>" / "from rule .warn (5 shapes)" / "default", or "mixed" when the
   * selected shapes get the value from different places.
   */
  function sourceText(values: ResolvedProp[]): string {
    const labels = values.map((value) => sourceLabel(value.source, value.source.kind === "inherited" ? options.label(value.source.owner) : ""));

    return common(labels) || "from different places";
  }

  const picker = (name: "fill" | "stroke"): { box: HTMLElement; render: () => void } => {
    const box = make("div", { class: "style-color" });

    const control = mountColorPicker(box, {
      label: name,
      current: () => {
        const values = resolved(name);

        const key = common(values.map((value) => normalizeColor(value.declared === null ? value.effective : value.declared) || value.effective));

        const text = common(values.map((value) => (value.declared === null ? "" : value.declared)));

        return { key: key || "", text: text || "" };
      },
      used: () => {
        const root = options.root();

        return root === null ? [] : collectColors(root);
      },
      presets: options.options.palette,
      normalize: normalizeColor,
      onPick: (text) => write(name, text),
      testId: `${testId}-${name}`,
    });

    return { box, render: control.render };
  };

  const fill = picker("fill");

  const stroke = picker("stroke");

  const body = make("div", { class: "style-rows", "data-testid": `${testId}-rows` });

  const empty = make("p", { class: "style-empty", "data-testid": `${testId}-empty` });

  host.replaceChildren(empty, body);

  /**
   * One row: name, the control, where the value comes from, and "reset" when the shapes declare it themselves.
   */
  function row(name: string, control: HTMLElement[], values: ResolvedProp[]): HTMLElement {
    const owned = values.some((value) => value.source.kind === "inline" || value.source.kind === "attribute");

    const back = make("button", { type: "button", class: "style-reset", "data-testid": `${testId}-reset-${name}`, "aria-label": `reset ${name}` }, ["reset"]);

    back.toggleAttribute("disabled", !owned);

    back.addEventListener("click", () => reset(name));

    return make("div", { class: "style-row", "data-testid": `${testId}-row-${name}`, "data-mixed": String(common(values.map((value) => value.effective)) === null) }, [
      make("div", { class: "style-name" }, [name, make("span", { class: "style-source", "data-testid": `${testId}-source-${name}` }, [sourceText(values)]), back]),
      make("div", { class: "style-control" }, control),
    ]);
  }

  function field(name: string, attributes: Record<string, string>, value: string): HTMLInputElement {
    const input = make("input", { type: "text", class: "style-field", "data-testid": `${testId}-${name}`, "aria-label": name, ...attributes }) as HTMLInputElement;

    input.value = value;

    input.addEventListener("change", () => write(name, input.value));

    return input;
  }

  function buttons(name: string, list: { value: string; text: string; active: boolean }[], key: string): HTMLElement {
    return make(
      "div",
      { class: "style-buttons" },
      list.map((item, index) => {
        const button = make("button", { type: "button", class: "style-choice", "data-testid": `${testId}-${key}-${item.value === "" ? index : item.value}`, "aria-pressed": String(item.active) }, [item.text]);

        button.addEventListener("click", () => write(name, item.value));

        return button;
      }),
    );
  }

  function render(): void {
    const shapes = targets();

    const all = options.selected();

    host.setAttribute("data-count", String(shapes.length));

    if (shapes.length === 0) {
      empty.textContent = all.length === 0 ? "Select a shape to see how it is painted." : "No paint properties for this selection: it is edited in the source.";

      empty.removeAttribute("hidden");

      body.replaceChildren();

      return;
    }

    // some of the selected are sealed: said, so that it is clear who gets the change
    empty.textContent = shapes.length === all.length ? "" : `Applies to ${shapes.length} of ${all.length} selected: the others have no paint tools.`;

    empty.toggleAttribute("hidden", shapes.length === all.length);

    const shown = (name: string): string => {
      const values = resolved(name);

      const value = common(values.map((item) => item.effective));

      return value === null ? "" : value.replace(/px$/, "");
    };

    const width = shown("stroke-width");

    const step = (direction: 1 | -1): HTMLElement => {
      const button = make("button", { type: "button", class: "style-choice", "data-testid": `${testId}-width-${direction === 1 ? "more" : "less"}`, "aria-label": direction === 1 ? "wider" : "narrower" }, [direction === 1 ? "+" : "−"]);

      button.addEventListener("click", () => write("stroke-width", stepWidth(Number(width === "" ? 0 : width), options.options.widthStep, direction)));

      return button;
    };

    const dashes = common(resolved("stroke-dasharray").map((item) => item.effective));

    const mixed = (value: string): Record<string, string> => (value === "" ? { placeholder: "mixed" } : {});

    fill.render();

    stroke.render();

    body.replaceChildren(
      row("fill", [fill.box], resolved("fill")),
      row(
        "fill-rule",
        [
          buttons(
            "fill-rule",
            choices["fill-rule"].map((value) => ({ value, text: value, active: shown("fill-rule") === value })),
            "fill-rule",
          ),
        ],
        resolved("fill-rule"),
      ),
      row("stroke", [stroke.box], resolved("stroke")),
      row(
        "stroke-width",
        [
          buttons(
            "stroke-width",
            options.options.widths.map((value) => ({ value: String(value), text: String(value), active: width !== "" && Number(width) === value })),
            "width",
          ),
          make("div", { class: "style-stepper" }, [step(-1), field("stroke-width", mixed(width), width), step(1)]),
        ],
        resolved("stroke-width"),
      ),
      row(
        "stroke-linecap",
        [
          buttons(
            "stroke-linecap",
            choices["stroke-linecap"].map((value) => ({ value, text: value, active: shown("stroke-linecap") === value })),
            "linecap",
          ),
        ],
        resolved("stroke-linecap"),
      ),
      row(
        "stroke-linejoin",
        [
          buttons(
            "stroke-linejoin",
            choices["stroke-linejoin"].map((value) => ({ value, text: value, active: shown("stroke-linejoin") === value })),
            "linejoin",
          ),
        ],
        resolved("stroke-linejoin"),
      ),
      row(
        "stroke-dasharray",
        [
          buttons(
            "stroke-dasharray",
            options.options.dashPresets.map((value) => ({ value, text: value === "" ? "solid" : value, active: dashes !== null && sameDashes(value, dashes) })),
            "dash",
          ),
        ],
        resolved("stroke-dasharray"),
      ),
      row("opacity", [field("opacity", mixed(shown("opacity")), shown("opacity"))], resolved("opacity")),
    );
  }

  render();

  return { render };
}
