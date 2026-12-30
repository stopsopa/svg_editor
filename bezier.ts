/**
 * Page script of bezier.html - case study of bezier.lib.ts (PLAN.md section 5).
 *
 * The page is a playground for one editable path: the artwork is hosted in a shadow root like in the editor,
 * marks are drawn by overlay.lib.ts, the path is edited by mountBezier() of bezier.lib.ts and written through
 * pathdata.lib.ts - so the rule log shows which segments of the text an edit touched.
 *
 * Keys are bound here directly (delete, 1 / 2 / 3, arrows) only because the shortcuts registry does not exist
 * yet; when it does (PLAN.md section 6) these bindings move there and this page registers actions instead.
 */
import { mountBezier } from "./bezier.lib.ts";
import type { NodeType } from "./bezier.lib.ts";
import { boot, el } from "./common.ts";
import type { Config } from "./config.ts";
import { createArtworkRoot, mountOverlay } from "./overlay.lib.ts";
import { parsePath } from "./pathdata.lib.ts";
import type { Change } from "./pathdata.lib.ts";

const SVG = "http://www.w3.org/2000/svg";

type Sample = { id: string; label: string; d: string; viewBox: string; group: string };

const samples: Sample[] = [
  { id: "wave", label: "wave (C and S)", d: "M10 40 C10 20 30 20 40 40 S70 60 70 40", viewBox: "0 0 160 90", group: "translate(20,10)" },
  { id: "tab", label: "tab (lines and an arc)", d: "M10 10 h80 v30 a10 10 0 0 1 -10 10 H10 z", viewBox: "0 0 160 90", group: "translate(20,10)" },
  { id: "drop", label: "closed shape", d: "M60 10 C80 30 90 45 90 55 C90 72 77 82 60 82 C43 82 30 72 30 55 C30 45 40 30 60 10 Z", viewBox: "0 0 160 90", group: "" },
  { id: "tilted", label: "inside a rotated, scaled group", d: "M10 10 C20 0 30 20 40 10 L40 30 L10 30 Z", viewBox: "0 0 160 90", group: "translate(70,10) rotate(25) scale(1.6,1.1)" },
  { id: "quad", label: "quadratic curves", d: "M10 60 Q40 10 70 60 T130 60", viewBox: "0 0 160 90", group: "" },
];

boot("bezier", (config: Config) => {
  const canvas = document.querySelector('[data-testid="bz-canvas"]') as HTMLElement;

  const input = document.querySelector('[data-testid="bz-input"]') as HTMLInputElement;

  const wrapper = input.closest(".input-wrapper") as HTMLElement;

  const errorBox = document.querySelector('[data-testid="bz-error"]') as HTMLElement;

  const textBox = document.querySelector('[data-testid="bz-d"]') as HTMLElement;

  const logBox = document.querySelector('[data-testid="bz-log"]') as HTMLElement;

  const selectedBox = document.querySelector('[data-testid="bz-selected"]') as HTMLElement;

  const typeBox = document.querySelector('[data-testid="bz-type"]') as HTMLElement;

  const countBox = document.querySelector('[data-testid="bz-count"]') as HTMLElement;

  const sampleBox = document.querySelector('[data-testid="bz-samples"]') as HTMLElement;

  const artworkHost = el("div", { class: "bz-artwork" });

  canvas.append(artworkHost);

  const artwork = document.createElementNS(SVG, "svg") as SVGSVGElement;

  artwork.setAttribute("width", "640");

  artwork.setAttribute("height", "360");

  artwork.setAttribute("data-testid", "bz-artwork");

  const group = document.createElementNS(SVG, "g");

  const path = document.createElementNS(SVG, "path") as SVGPathElement;

  path.setAttribute("fill", "#e8f0fe");

  path.setAttribute("stroke", "#202124");

  path.setAttribute("stroke-width", "0.6");

  path.setAttribute("data-testid", "bz-path");

  group.append(path);

  artwork.append(group);

  createArtworkRoot(artworkHost).append(artwork);

  const overlay = mountOverlay(canvas, config.overlay);

  let lastChanges: Change[] = [];

  function renderInfo(): void {
    const d = path.getAttribute("d") || "";

    textBox.textContent = d;

    if (document.activeElement !== input) {
      input.value = d;
    }

    const selection = controller.selected();

    const handle = controller.selectedHandle();

    selectedBox.textContent =
      handle !== null ? `handle ${handle.side} of ${handle.ref.subpath}:${handle.ref.anchor}` : selection.length === 0 ? "none" : selection.map((ref) => `${ref.subpath}:${ref.anchor}`).join(", ");

    const type = controller.selectedType();

    typeBox.textContent = type === null ? "-" : type;

    countBox.textContent = String(controller.model().subpaths.reduce((sum, subpath) => sum + subpath.anchors.length, 0));

    for (const name of ["symmetric", "smooth", "corner"]) {
      const button = document.querySelector(`[data-testid="bz-type-${name}"]`) as HTMLElement;

      button.classList.toggle("secondary", type !== name);
    }

    if (lastChanges.length === 0) {
      logBox.replaceChildren(el("li", { class: "bz-muted" }, ["nothing rewritten by the last edit"]));
    } else {
      logBox.replaceChildren(
        ...lastChanges.map((change) =>
          el("li", { "data-testid": `bz-log-${change.index}`, "data-rule": change.rule }, [
            el("code", {}, [change.before.trim() === "" ? "(new)" : change.before.trim()]),
            " → ",
            el("code", {}, [change.after.trim() === "" ? "(removed)" : change.after.trim()]),
            ` : ${change.detail}`,
          ]),
        ),
      );
    }
  }

  const controller = mountBezier(canvas, path, overlay, {
    tolerance: config.nodeType,
    precision: config.precision,
    hitTolerancePx: config.overlay.hitTolerancePx,
    clickTolerancePx: config.pointer.clickTolerancePx,
    doubleClickMs: config.pointer.doubleClickMs,
    snapAngleDeg: config.snap.angleDeg,
    nudge: config.nudge,
    testId: "bz",
    onChange: (_d, changes, phase) => {
      if (phase === "drag" || changes.length > 0) {
        lastChanges = changes;
      }

      renderInfo();
    },
    onSelect: () => renderInfo(),
  });

  function load(d: string): boolean {
    try {
      parsePath(d);
    } catch (error) {
      wrapper.setAttribute("data-error", "");

      input.setAttribute("aria-invalid", "true");

      errorBox.textContent = error instanceof Error ? error.message : String(error);

      return false;
    }

    wrapper.removeAttribute("data-error");

    input.removeAttribute("aria-invalid");

    errorBox.textContent = "";

    path.setAttribute("d", d);

    lastChanges = [];

    controller.refresh();

    renderInfo();

    return true;
  }

  function loadSample(sample: Sample): void {
    artwork.setAttribute("viewBox", sample.viewBox);

    if (sample.group === "") {
      group.removeAttribute("transform");
    } else {
      group.setAttribute("transform", sample.group);
    }

    input.value = sample.d;

    load(sample.d);

    canvas.setAttribute("data-sample", sample.id);
  }

  sampleBox.replaceChildren(
    ...samples.map((sample) => {
      const button = el("button", { type: "button", class: "secondary gcp-small", "data-testid": `bz-sample-${sample.id}` }, [sample.label]);

      button.addEventListener("click", () => loadSample(sample));

      return button;
    }),
  );

  input.addEventListener("input", () => load(input.value));

  for (const name of ["symmetric", "smooth", "corner"] as NodeType[]) {
    (document.querySelector(`[data-testid="bz-type-${name}"]`) as HTMLElement).addEventListener("click", () => controller.setType(name));
  }

  (document.querySelector('[data-testid="bz-delete"]') as HTMLElement).addEventListener("click", () => controller.deleteSelected());

  canvas.addEventListener("pointerdown", () => canvas.focus());

  const keys: Record<string, NodeType> = { "1": "symmetric", "2": "smooth", "3": "corner" };

  const arrows: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

  canvas.addEventListener("keydown", (event) => {
    if (event.key in keys) {
      controller.setType(keys[event.key]);

      event.preventDefault();
    } else if (event.key === "Delete" || event.key === "Backspace") {
      controller.deleteSelected();

      event.preventDefault();
    } else if (event.key in arrows) {
      const step = event.shiftKey ? config.nudge.big : config.nudge.small;

      controller.nudge(arrows[event.key][0] * step, arrows[event.key][1] * step);

      event.preventDefault();
    }
  });

  loadSample(samples[0]);
});
