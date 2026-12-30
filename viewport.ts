/**
 * Page script of viewport.html - case study of viewport.lib.ts (PLAN.md section 4.9).
 * A real document (document.lib.ts) is shown through the viewport: its root sits inside the editor owned host
 * svg, the frame is drawn in the "viewport" layer of the overlay with a label saying where it comes from.
 * Two groups of controls show the separation: "Document" writes attributes of the root (the source text
 * changes), "View" changes only how it is shown (the source text never changes).
 *
 * Fixtures carry an invisible rect (id "marker") covering exactly their frame in their own coordinates:
 * the oracle of viewport.e2e.ts - its box on screen is calculated by the browser, not by the viewport lib.
 */
import { boot, el } from "./common.ts";
import type { Config } from "./config.ts";
import { createDocument } from "./document.lib.ts";
import { drawOutline, mountOverlay } from "./overlay.lib.ts";
import { frameLabel, mountViewport } from "./viewport.lib.ts";

const NS = 'xmlns="http://www.w3.org/2000/svg"';

const fixtures: { id: string; label: string; svg: string }[] = [
  { id: "V1", label: "V1 viewBox only", svg: `<svg ${NS} viewBox="0 0 24 24"><rect id="marker" x="0" y="0" width="24" height="24" fill="none"/><rect x="2" y="2" width="20" height="20" rx="3" fill="#1a73e8"/><circle cx="12" cy="12" r="5" fill="#fff"/></svg>` },
  { id: "V2", label: "V2 width / height only", svg: `<svg ${NS} width="120" height="80"><rect id="marker" x="0" y="0" width="120" height="80" fill="none"/><rect x="10" y="10" width="100" height="60" fill="#1a73e8"/></svg>` },
  { id: "V3", label: "V3 both, different proportions", svg: `<svg ${NS} viewBox="0 0 100 100" width="300" height="100"><rect id="marker" x="-100" y="0" width="300" height="100" fill="none"/><circle cx="50" cy="50" r="45" fill="#1a73e8"/></svg>` },
  { id: "V4", label: "V4 percentages", svg: `<svg ${NS} viewBox="0 0 48 24" width="100%" height="100%"><rect id="marker" x="0" y="0" width="48" height="24" fill="none"/><rect x="4" y="4" width="40" height="16" fill="#1a73e8"/></svg>` },
  { id: "V5", label: "V5 physical units", svg: `<svg ${NS} viewBox="0 0 10 5" width="1in" height="0.5in"><rect id="marker" x="0" y="0" width="10" height="5" fill="none"/><rect x="1" y="1" width="8" height="3" fill="#1a73e8"/></svg>` },
  { id: "V6", label: "V6 nothing declared", svg: `<svg ${NS}><rect x="30" y="20" width="60" height="40" fill="#1a73e8"/><circle cx="120" cy="70" r="15" fill="#e8710a"/></svg>` },
  { id: "V7", label: "V7 viewBox not at 0 0", svg: `<svg ${NS} viewBox="-50 -20 100 40"><rect id="marker" x="-50" y="-20" width="100" height="40" fill="none"/><rect x="-45" y="-15" width="90" height="30" fill="#1a73e8"/><circle cx="0" cy="0" r="8" fill="#fff"/></svg>` },
  { id: "V8", label: "V8 content outside the frame", svg: `<svg ${NS} viewBox="0 0 40 40"><rect id="marker" x="0" y="0" width="40" height="40" fill="none"/><rect x="5" y="5" width="30" height="30" fill="#1a73e8"/><circle id="outside" cx="60" cy="20" r="10" fill="#e8710a"/></svg>` },
];

boot("viewport", (config: Config) => {
  const byId = (id: string): HTMLElement => document.querySelector(`[data-testid="${id}"]`) as HTMLElement;

  const canvas = byId("vp-canvas");

  const artworkHost = el("div", { class: "vp-artwork", "data-testid": "vp-artwork" });

  artworkHost.style.width = "100%";

  artworkHost.style.height = "100%";

  canvas.append(artworkHost);

  let viewport: ReturnType<typeof mountViewport> | null = null;

  const doc = createDocument(artworkHost, (shadow) => {
    viewport = mountViewport(canvas, shadow, { ...config.viewport, showOutsideFrame: config.viewport.showOutsideFrame });

    return viewport.mount;
  });

  const view = viewport as unknown as ReturnType<typeof mountViewport>;

  const overlay = mountOverlay(canvas, config.overlay);

  overlay.root.setAttribute("data-testid", "vp-overlay");

  overlay.layer("viewport", (group, context) => {
    const corners = view.frameCorners();

    const frame = view.frame();

    if (corners !== null && frame !== null) {
      const outline = drawOutline(group, context, corners, { color: config.overlay.colors.canvasBorder, dashed: frame.source === "content", testId: "vp-frame" });

      outline.setAttribute("data-source", frame.source);
    }
  });

  view.subscribe(() => {
    overlay.redraw();

    byId("vp-zoom").textContent = `${Math.round(view.view().zoom * 100)}%`;

    canvas.setAttribute("data-zoom", String(view.view().zoom));
  });

  let changes = 0;

  const fields: Record<string, HTMLInputElement> = {
    viewBox: byId("vp-viewbox") as HTMLInputElement,
    width: byId("vp-width") as HTMLInputElement,
    height: byId("vp-height") as HTMLInputElement,
  };

  doc.subscribe((change) => {
    changes += 1;

    byId("vp-changes").textContent = String(changes);

    byId("vp-source").textContent = change.text;

    view.refresh();

    const root = doc.root();

    const frame = view.frame();

    byId("vp-label").textContent = root === null || frame === null ? "-" : frameLabel(frame, { viewBox: root.getAttribute("viewBox") });

    for (const [name, input] of Object.entries(fields)) {
      if (document.activeElement !== input) {
        input.value = root === null ? "" : root.getAttribute(name) || "";
      }
    }
  });

  function load(svg: string): void {
    doc.setText(svg, "import");

    view.fit();
  }

  byId("vp-fixtures").replaceChildren(
    ...fixtures.map((fixture) => {
      // the id is the target of the error chips of the dashboard (viewport.html#V3)
      const button = el("button", { type: "button", class: "secondary gcp-small", id: fixture.id, "data-testid": `vp-load-${fixture.id}` }, [fixture.label]);

      button.addEventListener("click", () => {
        load(fixture.svg);

        canvas.setAttribute("data-fixture", fixture.id);
      });

      return button;
    }),
  );

  // ---- Document group: writes attributes of the root, the file changes -------------------------------
  for (const [name, input] of Object.entries(fields)) {
    input.addEventListener("change", () => {
      const root = doc.root();

      if (root === null) {
        return;
      }

      if (input.value.trim() === "") {
        root.removeAttribute(name);
      } else {
        root.setAttribute(name, input.value.trim());
      }

      doc.commit("canvas");
    });
  }

  byId("vp-fit-frame").addEventListener("click", () => {
    const root = doc.root();

    if (root === null) {
      return;
    }

    const box = root.getBBox();

    const round = (value: number): number => Number(value.toFixed(config.precision.max));

    root.setAttribute("viewBox", `${round(box.x)} ${round(box.y)} ${round(box.width)} ${round(box.height)}`);

    root.removeAttribute("width");

    root.removeAttribute("height");

    doc.commit("canvas");

    view.fit();
  });

  // ---- View group: how it is shown, the file never changes -------------------------------------------
  byId("vp-zoom-in").addEventListener("click", () => view.zoomBy(config.viewport.zoomStep));

  byId("vp-zoom-out").addEventListener("click", () => view.zoomBy(1 / config.viewport.zoomStep));

  byId("vp-fit").addEventListener("click", () => view.fit());

  (byId("vp-outside") as HTMLInputElement).addEventListener("change", (event) => view.setShowOutside((event.target as HTMLInputElement).checked));

  (byId("vp-background") as HTMLSelectElement).addEventListener("change", (event) => canvas.setAttribute("data-background", (event.target as HTMLSelectElement).value));

  for (const form of [byId("vp-document"), byId("vp-view")]) {
    form.addEventListener("submit", (event) => event.preventDefault());
  }

  load(fixtures[0].svg);

  canvas.setAttribute("data-fixture", "V1");
});
