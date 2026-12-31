/**
 * Fill, stroke, gradients, patterns and opacity of selected elements. All values go through styleprop.lib.ts, the source of each
 * one is written next to it, so it is clear why a shape has its color before anything is changed.
 */
import { escapeHtml, selectField } from "./common.ts";
import type { Config } from "./config.ts";
import { formatNumber } from "./geometry.lib.ts";
import { isDragged, numberField } from "./numbers.ts";
import {
  createGradient,
  createPattern,
  idFromUrl,
  ownDefinition,
  PATTERNS,
  patternColors,
  readAngle,
  readPatternTransform,
  readStops,
  removeUnused,
  writeAngle,
  writePatternColor,
  writePatternTransform,
  writeStops,
  type GradientKind,
  type Stop,
} from "./paint.lib.ts";
import {
  collectColors,
  describeSource,
  normaliseValue,
  resetProp,
  resolveProp,
  toHex,
  writeProp,
} from "./styleprop.lib.ts";

import { tipOptions } from "./tips.lib.ts";
import { mountTipsHelp, tipsButton } from "./tips.view.ts";

export type PaintHost = {
  elements: () => SVGElement[];
  root: () => SVGSVGElement;
  /** the shorter side of the frame of the document: the thickest line which makes sense */
  size: () => number;
  /** finished: false while a color is being chosen */
  changed: (finished: boolean) => void;
  warn: (message: string | null) => void;
};

export type PaintPanel = { render: () => void };

type Paint = "fill" | "stroke";

/** Step of a slider: 1 or 5 with zeros, so halves can be always set. At least 200 of them on the whole length, but never bigger than the limit */
function stepFor(max: number, limit: number): number {
  const wanted = max / 200;

  const power = 10 ** Math.floor(Math.log10(wanted));

  const nice = 5 * power <= wanted ? 5 : 1;

  return Math.min(limit, Number((nice * power).toPrecision(1)));
}

/** a pattern can be a whole drawing, a list of all its colors would push everything else out of the panel */
const MAX_PATTERN_COLORS = 6;

const SELECTS: Record<string, string[]> = {
  "stroke-linecap": ["butt", "round", "square"],
  "stroke-linejoin": ["miter", "round", "bevel"],
  "fill-rule": ["nonzero", "evenodd"],
};

export function mountPaint(
  host: HTMLElement,
  { elements, root, size, changed, warn }: PaintHost,
  config: Config,
): PaintPanel {
  host.classList.add("paint-panel");

  /** value of the first element, and whether all of them have the same */
  function common(name: string) {
    const all = elements().map((e) => resolveProp(e, name));

    const [first] = all;

    const text = (p = first): string => p.declared ?? p.effective;

    return { ...first, text: text(), mixed: all.some((p) => p.effective !== first.effective || text(p) !== text()) };
  }

  function write(name: string, value: string, finished = true): void {
    const before = elements().map((e) =>
      name === "fill" || name === "stroke" ? idFromUrl(e.getAttribute(name)) : null,
    );

    const warnings = elements()
      .map((e) => writeProp(e, name, value).warning)
      .filter((w) => w !== null);

    warn(warnings[0] || null);

    if (finished) {
      before.forEach((id) => removeUnused(root(), id));
    }

    changed(finished);
  }

  const sourceOf = (name: string): string => {
    const { source, mixed } = common(name);

    const own = source.kind === "inline" || source.kind === "attribute";

    return `<small data-testid="source-${name}">${mixed ? "different values" : escapeHtml(describeSource(source))}</small>${
      own && !mixed
        ? `<button type="button" class="paint-reset" data-reset="${name}" data-testid="reset-${name}" data-tip="Remove it from this element, the value comes back from its group, a rule or the default">reset</button>`
        : ""
    }`;
  };

  function swatch(text: string, name: Paint | "stop", current: string): string {
    const special = text === "none" ? "swatch-none" : "";

    const tip =
      text === "none"
        ? "none: not painted at all"
        : text === "currentColor"
          ? "currentColor: an icon on a page takes the color of the text around it"
          : text;

    const chosen =
      text === current ||
      (normaliseValue("fill", text) !== null &&
        normaliseValue("fill", text) === normaliseValue("fill", current) &&
        !/currentcolor/i.test(text + current));

    return `<button type="button" class="swatch ${special} ${chosen ? "chosen" : ""}" data-color="${escapeHtml(text)}" data-for="${name}"
      data-testid="swatch-${name}" aria-label="${escapeHtml(text)}" data-tip="${escapeHtml(tip)}" style="--swatch: ${escapeHtml(text === "none" ? "transparent" : text === "currentColor" ? "var(--current-color)" : text)}">${
        text === "currentColor" ? "c" : ""
      }</button>`;
  }

  function palette(name: Paint | "stop", current: string): string {
    const used = collectColors(root()).map((c) => c.text);

    const fixed = config.color.palette.filter((c) => name !== "stop" || c !== "none");

    const extra = fixed.filter(
      (c) =>
        !used.some((u) => normaliseValue("fill", u) === normaliseValue("fill", c)) || /^(none|currentcolor)$/i.test(c),
    );

    return `<div class="swatches" data-testid="palette-${name}">${used.map((c) => swatch(c, name, current)).join("")}<i></i>${extra
      .map((c) => swatch(c, name, current))
      .join("")}</div>`;
  }

  /** a new pattern is chosen by its look, the current one is named by its id */
  function kindField(name: Paint, kind: string | undefined, id: string | null): string {
    const known = kind === undefined || /Gradient$/.test(kind);

    return selectField({
      testid: `kind-${name}`,
      label: `kind of ${name}`,
      options: [
        ["plain", "one color"],
        ["linearGradient", "linear gradient"],
        ["radialGradient", "radial gradient"],
        ...PATTERNS.map((p): [string, string] => [p, `pattern: ${p}`]),
        ...(known
          ? []
          : [["other", kind === "pattern" ? `pattern #${id}` : `${kind}, edit in the source`] as [string, string]]),
      ],
      value: known ? kind || "plain" : "other",
      data: { kind: name },
    });
  }

  function colorRow(name: Paint): string {
    const { text, mixed } = common(name);

    const id = idFromUrl(text);

    const gradient = id ? root().querySelector(`#${CSS.escape(id)}`) : null;

    const kind = gradient?.localName;

    return `
      <fieldset data-testid="paint-${name}">
        <legend>${name}</legend>
        <div class="paint-row">
          <input type="color" value="${toHex(text) || toHex(common(name).effective) || "#000000"}" data-pick="${name}" data-testid="pick-${name}" aria-label="${name} color" />
          <input type="text" value="${escapeHtml(mixed ? "" : text)}" placeholder="${mixed ? "different" : ""}" data-text="${name}" data-testid="text-${name}" aria-label="${name}" spellcheck="false" />
          ${sourceOf(name)}
        </div>
        ${palette(name, text)}
        <div class="paint-row">
          ${kindField(name, kind, id)}
        </div>
        ${gradient && /Gradient$/.test(gradient.localName) ? gradientRows(name, gradient) : ""}
        ${gradient && kind === "pattern" ? patternRows(name, gradient) : ""}
      </fieldset>`;
  }

  function patternRows(name: Paint, pattern: Element): string {
    const { angle, scale } = readPatternTransform(pattern);

    const colors = patternColors(pattern);

    return `
      <div class="gradient" data-testid="pattern-${name}">
        <label class="paint-row">angle <input type="range" min="-180" max="180" step="5" value="${angle}" data-pattern="${name}.angle" data-testid="pattern-angle-${name}" /> <output data-unit="°">${angle}°</output></label>
        <div class="paint-row">${numberField({ testid: `pattern-scale-${name}`, label: "scale", value: formatNumber(scale, 4), range: scale * 2, min: 0, positive: true, data: { pattern: `${name}.scale` } })}</div>
        ${colors
          .slice(0, MAX_PATTERN_COLORS)
          .map(
            ({ text }, i) => `
          <div class="paint-row">
            <input type="color" value="${toHex(text) || "#000000"}" data-pattern="${name}.${i}" data-testid="pattern-pick-${name}" aria-label="color ${i + 1} of the pattern" />
            <input type="text" value="${escapeHtml(text)}" data-pattern="${name}.${i}" data-testid="pattern-text-${name}" aria-label="color ${i + 1} of the pattern" spellcheck="false" />
          </div>`,
          )
          .join("")}
        ${colors.length > MAX_PATTERN_COLORS ? `<small>${colors.length - MAX_PATTERN_COLORS} more in the source</small>` : ""}
      </div>`;
  }

  function gradientRows(name: Paint, gradient: Element): string {
    const stops = readStops(gradient);

    return `
      <div class="gradient" data-testid="gradient-${name}">
        ${
          gradient.localName === "linearGradient"
            ? `<label class="paint-row">angle <input type="range" min="-180" max="180" step="5" value="${readAngle(gradient)}" data-angle="${name}" data-testid="angle-${name}" /> <output data-unit="°">${readAngle(gradient)}°</output></label>`
            : ""
        }
        ${stops
          .map(
            (s, i) => `
          <div class="paint-row" data-testid="stop-${name}">
            <input type="color" value="${toHex(s.color) || "#000000"}" data-stop="${name}.${i}.color" data-testid="stop-color" aria-label="color of the stop" />
            <input type="range" min="0" max="1" step="0.01" value="${s.offset}" data-stop="${name}.${i}.offset" data-testid="stop-offset" aria-label="position of the stop" />
            ${numberField({ testid: `stop-opacity-${name}-${i}`, label: "opacity", value: s.opacity, range: 1, min: 0, max: 1, data: { stop: `${name}.${i}.opacity` } })}
            <button type="button" class="paint-reset" data-remove-stop="${name}.${i}" data-tip="${stops.length < 3 ? "A gradient needs at least two colors" : "Removes this color from the gradient"}" ${stops.length < 3 ? "disabled" : ""}>remove</button>
          </div>`,
          )
          .join("")}
        <button type="button" class="paint-reset" data-add-stop="${name}" data-tip="Adds a color before the last one" data-testid="add-stop-${name}">add a color</button>
      </div>`;
  }

  function strokeRows(): string {
    const width = common("stroke-width");

    const number = parseFloat(width.text) || 0;

    // a line can be already thicker than the document
    const max = Math.max(size(), number);

    const select = (name: string): string => {
      const { effective } = common(name);

      return selectField({
        testid: `prop-${name}`,
        label: name.replace("stroke-line", ""),
        options: SELECTS[name],
        value: effective,
        data: { prop: name },
      });
    };

    const dash = common("stroke-dasharray").text;

    const limit = Number(common("stroke-miterlimit").effective) || 4;

    return `
      <fieldset data-testid="stroke-details">
        <legend>line</legend>
        <div class="paint-row">
          <label class="wide">width <input type="range" min="0" max="${max}" step="${stepFor(max, config.stroke.widthStep)}" value="${number}" data-prop="stroke-width" data-testid="prop-stroke-width" /> <output data-testid="stroke-width-value">${number}</output></label>
          ${sourceOf("stroke-width")}
        </div>
        <div class="paint-row">${select("stroke-linecap")}${select("stroke-linejoin")}</div>
        ${
          common("stroke-linejoin").effective === "miter"
            ? `<div class="paint-row">${selectField({ testid: "prop-stroke-miterlimit", label: "cut tips of corners", options: tipOptions(limit), value: String(limit), data: { prop: "stroke-miterlimit" } })}${tipsButton()}</div>`
            : ""
        }
        <div class="paint-row">
          <label>dashes <input type="text" list="dash-presets" value="${dash === "none" ? "" : escapeHtml(dash)}" placeholder="none" data-prop="stroke-dasharray" data-testid="prop-stroke-dasharray" /></label>
          <datalist id="dash-presets">${config.stroke.dashPresets
            .filter(Boolean)
            .map((d) => `<option>${d}</option>`)
            .join("")}</datalist>
          ${numberField({ testid: "prop-stroke-dashoffset", label: "offset", value: parseFloat(common("stroke-dashoffset").effective) || 0, range: size() / 4, data: { prop: "stroke-dashoffset" } })}
        </div>
      </fieldset>`;
  }

  function opacityRows(): string {
    const range = (name: string): string =>
      `<label class="paint-row">${name} <input type="range" min="0" max="1" step="0.01" value="${common(name).effective}" data-prop="${name}" data-testid="prop-${name}" /></label>`;

    const { effective } = common("fill-rule");

    return `
      <fieldset>
        <legend>transparency</legend>
        ${range("opacity")}${range("fill-opacity")}${range("stroke-opacity")}
        <div class="paint-row">${selectField({ testid: "prop-fill-rule", label: "holes", options: SELECTS["fill-rule"], value: effective, data: { prop: "fill-rule" } })}</div>
      </fieldset>`;
  }

  function render(): void {
    // the control used now must not be replaced under the hand
    if (host.contains(document.activeElement) && busy) {
      return;
    }

    host.hidden = elements().length === 0;

    if (host.hidden) {
      host.replaceChildren();

      return;
    }

    host.innerHTML = colorRow("fill") + colorRow("stroke") + strokeRows() + opacityRows();
  }

  let busy = false;

  mountTipsHelp(host);

  /** kind of paint: one color, or a new gradient or pattern beginning with the current color */
  function setKind(name: Paint, kind: string): void {
    const current = common(name);

    const old = idFromUrl(current.text);

    const previous = old ? root().querySelector(`#${CSS.escape(old)}`) : null;

    const oldStops = previous ? readStops(previous) : [];

    const oldColor = oldStops[0]?.color || (previous && patternColors(previous)[0]?.text);

    if (kind === "plain") {
      write(name, oldColor || "#000000");

      return;
    }

    const color = oldColor || toHex(current.text) || toHex(current.effective) || "#000000";

    if (PATTERNS.includes(kind)) {
      const { width, height } = root().viewBox.baseVal || {};

      // about a dozen of tiles in the whole drawing
      const size = Number(formatNumber((Math.min(width, height) || 100) / 12, 1)) || 1;

      write(name, `url(#${createPattern(root(), kind, color, size).id})`);

      return;
    }

    const stops =
      oldStops.length > 0
        ? oldStops
        : [
            { offset: 0, color, opacity: 1 },
            { offset: 1, color: "#ffffff", opacity: 1 },
          ];

    const gradient = createGradient(root(), kind as GradientKind, stops);

    write(name, `url(#${gradient.id})`);
  }

  function editGradient(
    name: Paint,
    change: (gradient: Element, stops: Stop[]) => Stop[] | void,
    finished: boolean,
  ): void {
    const [element] = elements();

    const id = idFromUrl(common(name).text);

    // all selected elements keep one gradient, others which use it are not affected
    const selected = elements();

    const definition =
      id &&
      (selected.length > 1
        ? root().querySelector(`#${CSS.escape(id)}`)
        : ownDefinition(root(), element, id, (copy) => writeProp(element, name, `url(#${copy})`)));

    if (definition) {
      const stops = change(definition, readStops(definition));

      if (stops) {
        writeStops(definition, stops);
      }

      changed(finished);
    }
  }

  /** key: angle, scale or the number of a color */
  function editPattern(pattern: Element, key: string, value: string): void {
    const place = readPatternTransform(pattern);

    if (key === "angle") {
      writePatternTransform(pattern, { ...place, angle: Number(value) });
    } else if (key === "scale") {
      writePatternTransform(pattern, { ...place, scale: Number(value) || place.scale });
    } else {
      const text = value.trim() || "none";

      const color = patternColors(pattern)[Number(key)];

      if (color && normaliseValue("fill", text) !== null) {
        writePatternColor(color, text);
      } else {
        warn(`"${text}" is not a color`);
      }
    }
  }

  function apply(target: HTMLElement, finished: boolean): void {
    const { pick, text, prop, stop, angle, kind, pattern } = target.dataset;

    const { value } = target as HTMLInputElement;

    if (pick) {
      write(pick, value, finished);
    } else if (text && finished) {
      write(text, value.trim() || "none");
    } else if (kind && finished) {
      setKind(kind as Paint, value);
    } else if (angle) {
      editGradient(angle as Paint, (gradient) => writeAngle(gradient, Number(value)), finished);
    } else if (pattern) {
      const [name, key] = pattern.split(".");

      editGradient(name as Paint, (definition) => editPattern(definition, key, value), finished);
    } else if (stop) {
      const [name, i, key] = stop.split(".");

      editGradient(
        name as Paint,
        (_, stops) =>
          stops.map((s, k) => (k === Number(i) ? { ...s, [key]: key === "color" ? value : Number(value) } : s)),
        finished,
      );
    } else if (prop) {
      if (value === "" && prop === "stroke-dasharray") {
        write(prop, "none", finished);
      } else if (value !== "") {
        write(prop, value, finished);
      }
    }
  }

  host.addEventListener("input", (event) => {
    const target = event.target as HTMLInputElement;

    if (target.type === "color" || target.type === "range" || isDragged(event)) {
      busy = true;

      const output = target.parentElement?.querySelector("output");

      // the panel is not drawn again while the slider is moved
      if (output) {
        output.textContent = `${target.value}${output.dataset.unit || ""}`;
      }

      apply(target, false);
    }
  });

  host.addEventListener("change", (event) => {
    busy = false;

    apply(event.target as HTMLElement, true);

    render();
  });

  host.addEventListener("click", (event) => {
    const button = (event.target as Element).closest<HTMLElement>("button");

    if (!button) {
      return;
    }

    const { color, for: name, reset, addStop, removeStop } = button.dataset;

    if (color && name) {
      write(name, color);
    } else if (reset) {
      const ids = elements().map((e) => idFromUrl(e.getAttribute(reset)));

      elements().forEach((e) => resetProp(e, reset));

      ids.forEach((id) => removeUnused(root(), id));

      changed(true);
    } else if (addStop) {
      editGradient(
        addStop as Paint,
        (_, stops) => {
          const last = stops[stops.length - 1];

          return [...stops.slice(0, -1), { ...last, offset: (last.offset + (stops.at(-2)?.offset || 0)) / 2 }, last];
        },
        true,
      );
    } else if (removeStop) {
      const [paint, i] = removeStop.split(".");

      editGradient(paint as Paint, (_, stops) => stops.filter((__, k) => k !== Number(i)), true);
    } else {
      return;
    }

    render();
  });

  render();

  return { render };
}
