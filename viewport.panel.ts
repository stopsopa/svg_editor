/**
 * Two groups of controls which are easy to confuse, so they are named, colored and described differently:
 * "Document - saved in the SVG" and "View - editor only".
 */
import { selectField } from "./common.ts";
import { formatNumber, type Rect } from "./geometry.lib.ts";
import { isDragged, numberField } from "./numbers.ts";
import { parseViewBox, type Viewport, type ViewSettings } from "./viewport.lib.ts";

export type PanelOptions = {
  root: () => SVGSVGElement;
  sizePresets: number[];
  fitPadding: number;
  /** attributes of the root were changed. finished: one step of the history, false: a number is being dragged */
  onDocument: (finished: boolean) => void;
  /** "resize on canvas" was switched */
  onResizeMode?: (on: boolean) => void;
  onView?: (settings: ViewSettings) => void;
};

/** number and unit */
const LENGTH = /^\s*([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)\s*([a-z%]*)\s*$/i;

const RATIOS = ["xMidYMid meet", "xMidYMid slice", "xMinYMin meet", "xMaxYMax meet", "none"];

export function mountViewportPanel(host: HTMLElement, viewport: Viewport, options: PanelOptions): () => void {
  const { root, sizePresets, fitPadding, onDocument, onView } = options;

  host.classList.add("viewport-panel");

  const field = (name: string): string =>
    numberField({
      testid: `doc-${name}`,
      label: name,
      positive: name !== "x" && name !== "y",
      data: { field: name },
    });

  const box = (name: keyof ViewSettings, label: string): string =>
    `<label><input type="checkbox" data-view="${name}" data-testid="view-${name}" /> ${label}</label>`;

  host.innerHTML = `
    <fieldset class="part-of-file gcp-small" data-testid="group-document">
      <legend>Document: saved in the SVG</legend>
      <p>Changes the file, the source and the url.</p>
      <small>viewBox</small>
      <div class="row">${field("x")}${field("y")}${field("w")}${field("h")}</div>
      <small>optional size on a page</small>
      <div class="row">${field("width")}${field("height")}</div>
      <div class="row">${selectField({ testid: "doc-ratio", label: "preserveAspectRatio", options: RATIOS, value: RATIOS[0] })}</div>
      <div class="row gcp-css">
        <div class="button-group">${sizePresets
          .map(
            (s) =>
              `<button type="button" class="secondary" data-size="${s}" data-testid="doc-size-${s}" data-tip="viewBox 0 0 ${s} ${s}. The drawing is not scaled">${s}</button>`,
          )
          .join("")}</div>
      </div>
      <div class="row gcp-css">
        <button type="button" class="secondary" data-testid="doc-fit" data-tip="Makes viewBox exactly as big as the drawing">fit frame to content</button>
        <button type="button" class="secondary" aria-pressed="false" data-testid="doc-resize" data-tip="Shows handles on the frame, drag them to change viewBox. The drawing stays in its place">resize on canvas</button>
        <button type="button" class="secondary" data-testid="doc-write" data-tip="The file has no viewBox, the frame was guessed. This writes it to the file">write as viewBox</button>
      </div>
      <small data-testid="doc-source"></small>
    </fieldset>
    <fieldset class="only-view gcp-small" data-testid="group-view">
      <legend>View: editor only</legend>
      <p>Not a part of the SVG, never saved, not in undo.</p>
      <div class="row gcp-css">
        <span data-testid="view-zoom" style="min-width: 50px"></span>
        <div class="button-group">
          <button type="button" class="secondary" data-testid="view-zoom-out" aria-label="zoom out" data-tip="Zoom out. Also ⌘ / ⌃ + wheel">−</button>
          <button type="button" class="secondary" data-testid="view-zoom-in" aria-label="zoom in" data-tip="Zoom in. Also ⌘ / ⌃ + wheel">+</button>
          <button type="button" class="secondary" data-testid="view-fit" data-tip="Shows the whole frame">fit</button>
        </div>
      </div>
      <div class="row">
        ${selectField({ testid: "view-background", label: "background", options: ["checker", "white", "dark"], value: "checker", data: { view: "background" } })}
        <label>currentColor <input type="color" data-view="currentColor" data-testid="view-currentColor" /></label>
      </div>
      <div class="row gcp-css">${box("border", "frame border")}${box("grid", "grid")}${box("outside", "show outside")}</div>
    </fieldset>`;

  const get = <T extends HTMLElement>(testid: string): T => host.querySelector(`[data-testid="${testid}"]`) as T;

  const inputs = [...host.querySelectorAll<HTMLInputElement>("[data-field]")];

  const ratio = get<HTMLSelectElement>("doc-ratio");

  const text = (n: number): string => formatNumber(n, 3);

  /** "px" of width="24px": fields have only numbers, the unit stays in the file */
  const units: Record<string, string> = {};

  const setViewBox = (rect: Rect): void =>
    root().setAttribute("viewBox", [rect.x, rect.y, rect.width, rect.height].map(text).join(" "));

  function writeViewBox(rect: Rect): void {
    setViewBox(rect);

    commit();
  }

  function commit(): void {
    viewport.refresh();

    viewport.fit();

    onDocument(true);
  }

  function render(): void {
    const element = root();

    const declared = parseViewBox(element.getAttribute("viewBox"));

    const values: Record<string, string> = {
      x: declared ? text(declared.x) : "",
      y: declared ? text(declared.y) : "",
      w: declared ? text(declared.width) : "",
      h: declared ? text(declared.height) : "",
    };

    for (const name of ["width", "height"]) {
      const [, number, unit] = element.getAttribute(name)?.match(LENGTH) || ["", "", ""];

      values[name] = number;

      units[name] = unit;

      (get<HTMLInputElement>(`doc-${name}`).labels as NodeListOf<HTMLElement>)[0].textContent = unit
        ? `${name}, ${unit}`
        : name;
    }

    const { rect } = viewport.frame();

    for (const input of inputs) {
      input.dataset.range = String(Math.max(rect.width, rect.height));

      if (document.activeElement !== input) {
        input.value = values[input.dataset.field as string];
      }
    }

    const current = element.getAttribute("preserveAspectRatio") || RATIOS[0];

    if (!RATIOS.includes(current) && ![...ratio.options].some((o) => o.value === current)) {
      ratio.add(new Option(current));
    }

    ratio.value = current;

    const { source, label } = viewport.frame();

    get("doc-source").textContent = `frame: ${label}`;

    get("doc-write").hidden = source === "viewBox";

    get("view-zoom").textContent = `${Math.round(viewport.view().zoom * 100)}%`;

    const settings = viewport.settings();

    host.querySelectorAll<HTMLInputElement | HTMLSelectElement>("[data-view]").forEach((control) => {
      const value = settings[control.dataset.view as keyof ViewSettings];

      if (control instanceof HTMLInputElement && control.type === "checkbox") {
        control.checked = value as boolean;
      } else {
        control.value = value as string;
      }
    });
  }

  /** Writes one field to the document. false: such a value makes no sense */
  function write(input: HTMLInputElement): boolean {
    const name = input.dataset.field as string;

    const element = root();

    if (name === "width" || name === "height") {
      if (input.value === "") {
        element.removeAttribute(name);

        return true;
      }

      if (input.valueAsNumber > 0) {
        element.setAttribute(name, `${input.value}${units[name]}`);

        return true;
      }

      return false;
    }

    const [x, y, width, height] = ["x", "y", "w", "h"].map((n) => Number(get<HTMLInputElement>(`doc-${n}`).value));

    if (width > 0 && height > 0) {
      setViewBox({ x, y, width, height });

      return true;
    }

    return false;
  }

  for (const input of inputs) {
    const name = input.dataset.field as string;

    const isSize = name !== "x" && name !== "y";

    let empty = false;

    input.addEventListener("pointerdown", () => {
      empty = input.value === "";
    });

    input.addEventListener("input", (event) => {
      if (!isDragged(event)) {
        return;
      }

      // size which was not written begins from the one which is seen, not from 0
      if (empty && isSize) {
        const { width, height } = viewport.frame().rect;

        input.value = text((name === "w" || name === "width" ? width : height) + input.valueAsNumber);
      }

      empty = false;

      viewport.still(() => void write(input));

      onDocument(false);
    });

    input.addEventListener("change", () => {
      const done = write(input);

      input.toggleAttribute("aria-invalid", !done);

      input.closest(".input-wrapper")?.toggleAttribute("data-error", !done);

      if (done) {
        commit();
      }
    });
  }

  ratio.addEventListener("change", () => {
    if (ratio.value === RATIOS[0]) {
      root().removeAttribute("preserveAspectRatio");
    } else {
      root().setAttribute("preserveAspectRatio", ratio.value);
    }

    commit();
  });

  host.querySelectorAll<HTMLElement>("[data-size]").forEach((button) =>
    button.addEventListener("click", () => {
      const size = Number(button.dataset.size);

      writeViewBox({ x: 0, y: 0, width: size, height: size });
    }),
  );

  get("doc-fit").addEventListener("click", () => {
    const area = root().getBBox();

    if (area.width > 0 && area.height > 0) {
      writeViewBox({
        x: area.x - fitPadding,
        y: area.y - fitPadding,
        width: area.width + fitPadding * 2,
        height: area.height + fitPadding * 2,
      });
    }
  });

  get("doc-resize").addEventListener("click", () => {
    const button = get("doc-resize");

    const on = button.getAttribute("aria-pressed") !== "true";

    button.setAttribute("aria-pressed", String(on));

    button.classList.toggle("secondary", !on);

    options.onResizeMode?.(on);
  });

  // makes the frame which is already used explicit
  get("doc-write").addEventListener("click", () => writeViewBox(viewport.frame().rect));

  get("view-zoom-in").addEventListener("click", () => viewport.zoomBy(1.2));

  get("view-zoom-out").addEventListener("click", () => viewport.zoomBy(1 / 1.2));

  get("view-fit").addEventListener("click", () => viewport.fit());

  host.querySelectorAll<HTMLInputElement | HTMLSelectElement>("[data-view]").forEach((control) =>
    control.addEventListener("input", () => {
      const value =
        control instanceof HTMLInputElement && control.type === "checkbox" ? control.checked : control.value;

      viewport.set({ [control.dataset.view as string]: value });

      onView?.(viewport.settings());
    }),
  );

  render();

  return viewport.subscribe(render);
}
