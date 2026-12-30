/**
 * Two groups of controls which are easy to confuse, so they are named, colored and described differently:
 * "Document - saved in the SVG" and "View - editor only".
 */
import { selectField } from "./common.ts";
import { formatNumber, type Rect } from "./geometry.lib.ts";
import { parseLength, parseViewBox, type Viewport, type ViewSettings } from "./viewport.lib.ts";

export type PanelOptions = {
  root: () => SVGSVGElement;
  sizePresets: number[];
  fitPadding: number;
  /** attributes of the root were changed: one step of the history */
  onDocument: () => void;
  /** "resize on canvas" was switched */
  onResizeMode?: (on: boolean) => void;
  onView?: (settings: ViewSettings) => void;
};

const RATIOS = ["xMidYMid meet", "xMidYMid slice", "xMinYMin meet", "xMaxYMax meet", "none"];

export function mountViewportPanel(host: HTMLElement, viewport: Viewport, options: PanelOptions): () => void {
  const { root, sizePresets, fitPadding, onDocument, onView } = options;

  host.classList.add("viewport-panel");

  const field = (name: string, label = name): string =>
    `<label>${label} <input type="text" data-testid="doc-${name}" data-field="${name}" /></label>`;

  const box = (name: keyof ViewSettings, label: string): string =>
    `<label><input type="checkbox" data-view="${name}" data-testid="view-${name}" /> ${label}</label>`;

  host.innerHTML = `
    <fieldset class="part-of-file gcp-small" data-testid="group-document">
      <legend>Document: saved in the SVG</legend>
      <p>Changes the file, the source and the url.</p>
      <div class="row">viewBox ${field("x")}${field("y")}${field("w")}${field("h")}</div>
      <div class="row">${field("width")}${field("height")}<small>optional size on a page</small></div>
      <div class="row">${selectField({ testid: "doc-ratio", label: "preserveAspectRatio", options: RATIOS, value: RATIOS[0] })}</div>
      <div class="row gcp-css">
        <div class="button-group">${sizePresets
          .map(
            (s) => `<button type="button" class="secondary" data-size="${s}" data-testid="doc-size-${s}">${s}</button>`,
          )
          .join("")}</div>
      </div>
      <div class="row gcp-css">
        <button type="button" class="secondary" data-testid="doc-fit">fit frame to content</button>
        <button type="button" class="secondary" aria-pressed="false" data-testid="doc-resize">resize on canvas</button>
        <button type="button" class="secondary" data-testid="doc-write">write as viewBox</button>
      </div>
      <small data-testid="doc-source"></small>
    </fieldset>
    <fieldset class="only-view gcp-small" data-testid="group-view">
      <legend>View: editor only</legend>
      <p>Not a part of the SVG, never saved, not in undo.</p>
      <div class="row gcp-css">
        <span data-testid="view-zoom" style="min-width: 50px"></span>
        <div class="button-group">
          <button type="button" class="secondary" data-testid="view-zoom-out">−</button>
          <button type="button" class="secondary" data-testid="view-zoom-in">+</button>
          <button type="button" class="secondary" data-testid="view-fit">fit</button>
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

  function writeViewBox(rect: Rect): void {
    root().setAttribute("viewBox", [rect.x, rect.y, rect.width, rect.height].map(text).join(" "));

    commit();
  }

  function commit(): void {
    viewport.refresh();

    viewport.fit();

    onDocument();
  }

  function render(): void {
    const element = root();

    const declared = parseViewBox(element.getAttribute("viewBox"));

    const values: Record<string, string> = {
      x: declared ? text(declared.x) : "",
      y: declared ? text(declared.y) : "",
      w: declared ? text(declared.width) : "",
      h: declared ? text(declared.height) : "",
      width: element.getAttribute("width") || "",
      height: element.getAttribute("height") || "",
    };

    for (const input of inputs) {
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

  inputs.forEach((input) =>
    input.addEventListener("change", () => {
      const name = input.dataset.field as string;

      const element = root();

      if (name === "width" || name === "height") {
        if (input.value.trim() === "") {
          element.removeAttribute(name);
        } else if (parseLength(input.value) !== null || /^\s*[\d.]+%\s*$/.test(input.value)) {
          element.setAttribute(name, input.value.trim());
        } else {
          render();

          return;
        }

        commit();

        return;
      }

      const [x, y, w, h] = ["x", "y", "w", "h"].map((n) => Number(get<HTMLInputElement>(`doc-${n}`).value || 0));

      if ([x, y, w, h].every(Number.isFinite) && w > 0 && h > 0) {
        writeViewBox({ x, y, width: w, height: h });
      } else {
        input.toggleAttribute("aria-invalid", true);
      }
    }),
  );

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
