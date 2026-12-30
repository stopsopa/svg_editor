/** Case study of viewport.lib.ts and viewport.panel.ts. */
import { byTestId, startPage } from "./common.ts";
import type { Config } from "./config.ts";
import { mountFrame } from "./frame.controller.ts";
import { mountGallery, stillDemo, type Card } from "./gallery.ts";
import { mountOverlay, svgElement, type Overlay } from "./overlay.lib.ts";
import { createViewport, type Viewport, type ViewSettings } from "./viewport.lib.ts";
import { mountViewportPanel } from "./viewport.panel.ts";

const settingsOf = ({ viewport, document }: Config): ViewSettings => ({
  background: viewport.background as ViewSettings["background"],
  border: viewport.frameBorderVisible,
  grid: viewport.gridVisible,
  outside: viewport.showOutsideFrame,
  currentColor: document.currentColorPreview,
});

function show(
  stage: HTMLElement,
  text: string,
  config: Config,
): { overlay: Overlay; viewport: Viewport; root: SVGSVGElement; destroy: () => void } {
  const overlay = mountOverlay(stage);

  const root = document.importNode(
    new DOMParser().parseFromString(text, "image/svg+xml").documentElement,
    true,
  ) as unknown as SVGSVGElement;

  const viewport = createViewport(
    overlay,
    () => root,
    { ...config.viewport, borderColor: config.overlay.colors.canvasBorder },
    settingsOf(config),
  );

  viewport.area.append(root);

  viewport.refresh();

  viewport.fit();

  return {
    overlay,
    viewport,
    root,
    destroy: () => {
      viewport.destroy();

      overlay.destroy();
    },
  };
}

function createCards(config: Config): Card[] {
  const NS = `xmlns="http://www.w3.org/2000/svg"`;

  const fill = (x: number, y: number, w: number, h: number): string =>
    `<rect data-testid="marker" x="${x}" y="${y}" width="${w}" height="${h}" fill="#ceead6"/>`;

  const card = (id: string, text: string, file: string, wrong: string): Card => ({
    id,
    text,
    mount: (stage, mode) => {
      const { viewport, root, destroy } = show(stage, file, config);

      if (mode === "naive") {
        // drawn in the same host, so both can be compared
        const w = parseFloat(root.getAttribute("width") || "100");

        const h = parseFloat(root.getAttribute("height") || "100");

        viewport.set({ border: false });

        viewport.area.append(
          svgElement("rect", {
            x: 0,
            y: 0,
            width: w,
            height: h,
            fill: "none",
            stroke: "#d93025",
            "vector-effect": "non-scaling-stroke",
            "data-testid": "frame",
          }),
        );
      }

      return destroy;
    },
    demo: stillDemo(
      (
        t,
      ) => `<rect x="120" y="50" width="160" height="100" fill="#ceead6"/><rect x="${120 - 60 * (1 - t)}" y="${50 - 30 * (1 - t)}"
        width="${160 - 90 * (1 - t)}" height="${100 - 40 * (1 - t)}" fill="none" stroke="${t < 1 ? "#d93025" : "#188038"}" stroke-width="2"/>`,
      () =>
        file
          .replace(/<rect.*$/, "")
          .replace(/</g, "&lt;")
          .replace(/>/g, "&gt;")
          .replace(` ${NS}`, ""),
      wrong,
    ),
  });

  return [
    card(
      "V1",
      "Only viewBox, the most common icon.",
      `<svg ${NS} viewBox="0 0 24 24">${fill(0, 0, 24, 24)}</svg>`,
      "No width and height, so something was assumed.",
    ),
    card(
      "V2",
      "Percents say nothing about the size of the drawing.",
      `<svg ${NS} width="100%" height="100%" viewBox="0 0 60 30">${fill(0, 0, 60, 30)}</svg>`,
      "100% was read as 100.",
    ),
    card(
      "V3",
      "Physical units.",
      `<svg ${NS} width="20mm" height="10mm">${fill(0, 0, 75.59, 37.795)}</svg>`,
      "20mm is 75.6 pixels, not 20.",
    ),
    card(
      "V4",
      "Nothing declared: the only thing known is where the content lies.",
      `<svg ${NS}>${fill(40, 60, 200, 90)}</svg>`,
      "The frame has to be estimated, and the user has to be told.",
    ),
    card(
      "V5",
      "viewBox doesn't have to start at 0,0.",
      `<svg ${NS} viewBox="-12 -12 24 24"><g>${fill(-12, -12, 24, 24)}</g><circle r="6" fill="#188038"/></svg>`,
      "Content around 0,0 is cut in half.",
    ),
  ];
}

startPage("viewport", (config) => {
  const file = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor"><path d="M4 12c0-8 16-8 16 0s-12 14-16 6"/><circle cx="12" cy="12" r="3" fill="#fbbc04"/><path d="M20 20h9" stroke="#d93025"/></svg>`;

  const { overlay, viewport, root } = show(byTestId("playground"), file, config);

  const print = (): void => {
    byTestId("file").textContent = new XMLSerializer().serializeToString(root);
  };

  const frame = mountFrame(
    { overlay, viewport, root: () => root, changed: print },
    { ...config.overlay, color: config.overlay.colors.guide },
  );

  mountViewportPanel(byTestId("panel"), viewport, {
    onResizeMode: frame.set,
    root: () => root,
    sizePresets: config.document.sizePresets,
    fitPadding: config.document.fitPadding,
    onDocument: print,
  });

  print();

  mountGallery(byTestId("gallery"), "viewport", createCards(config));

  Object.assign(window, { viewport });
});
