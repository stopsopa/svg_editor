/**
 * Case study of overlay.lib.ts: what it is and nine ways of failing without it.
 * All cards are one rig: a document with one line, its two ends have handles.
 */
import { Idiomorph } from "idiomorph";
import { byTestId, startPage } from "./common.ts";
import type { Config } from "./config.ts";
import { localToScreen, screenToLocal } from "./coords.lib.ts";
import { cursor, dot, mountGallery, stillDemo, type Card, type Demo, type Mode } from "./gallery.ts";
import { formatNumber, type Point } from "./geometry.lib.ts";
import { drawHandle, followPointer, mountOverlay, svgElement } from "./overlay.lib.ts";

type Flaw = "in artwork" | "light dom" | "no capture" | "exact hit" | "no redraw";

type RigOptions = { transform?: string; style?: string; over?: string; buttons?: ("zoom" | "text")[] };

const parse = (d: string): Point[] => {
  const n = (d.match(/-?[\d.]+/g) || []).map(Number);

  return [
    { x: n[0], y: n[1] },
    { x: n[2], y: n[3] },
  ];
};

function mountRig(stage: HTMLElement, config: Config, options: RigOptions, flaw: Flaw | null): () => void {
  const { transform = "", style = "", over = "", buttons = [] } = options;

  const { anchorSizePx, hitTolerancePx, colors } = config.overlay;

  const documentText = (stroke: string): string =>
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 80">${style ? `<style>${style}</style>` : ""}<g transform="${transform}">` +
    `<path data-testid="line" d="M20 30 L90 50" stroke="${stroke}" stroke-width="3" vector-effect="non-scaling-stroke"/></g>${over}</svg>`;

  const box = document.createElement("div");

  box.style.height = "100%";

  stage.append(box);

  const overlay = mountOverlay(box);

  let host: ShadowRoot | HTMLElement = overlay.artwork;

  if (flaw === "light dom") {
    // the document lives directly in the page
    host = document.createElement("div");

    host.style.cssText = "position: absolute; inset: 0";

    box.prepend(host);
  }

  host.innerHTML = documentText("#202124");

  const svg = host.querySelector("svg") as SVGSVGElement;

  svg.style.cssText = "width: 100%; height: 100%; display: block";

  const path = (): SVGPathElement => host.querySelector("path") as SVGPathElement;

  const points = (): Point[] => parse(path().getAttribute("d") as string);

  function drawInArtwork(): void {
    svg.querySelectorAll(".editor-dot").forEach((element) => element.remove());

    points().forEach((p, i) => {
      const circle = svgElement("circle", {
        cx: p.x,
        cy: p.y,
        r: 2,
        fill: "#fff",
        stroke: colors.anchor,
        "stroke-width": 0.5,
        class: "editor-dot",
        "data-testid": `anchor-${i}`,
      });

      path().after(circle);
    });
  }

  function startDrag(index: number, event: PointerEvent): void {
    const move = (client: Point): void => {
      const local = screenToLocal(path(), client);

      if (local !== null) {
        const next = points();

        next[index] = local;

        path().setAttribute("d", `M${next.map((p) => `${formatNumber(p.x, 2)} ${formatNumber(p.y, 2)}`).join(" L")}`);

        overlay.flush();
      }
    };

    if (flaw === "no capture") {
      const onMove = (e: MouseEvent): void => move({ x: e.clientX, y: e.clientY });

      const stop = (): void => {
        box.removeEventListener("mousemove", onMove);

        box.removeEventListener("mouseleave", stop);

        box.removeEventListener("mouseup", stop);
      };

      box.addEventListener("mousemove", onMove);

      box.addEventListener("mouseleave", stop);

      box.addEventListener("mouseup", stop);
    } else {
      followPointer(box, event, { move, end: () => {} });
    }
  }

  function draw(g: SVGGElement): void {
    points().forEach((p, i) => {
      const client = localToScreen(path(), p);

      if (client === null) {
        return;
      }

      const handle = drawHandle(g, {
        at: overlay.toOverlay(client),
        shape: "circle",
        size: anchorSizePx,
        hitTolerance: flaw === "exact hit" ? 0 : hitTolerancePx,
        color: colors.anchor,
        testid: `anchor-${i}`,
      });

      handle.addEventListener("pointerdown", (event) => startDrag(i, event));
    });
  }

  if (flaw === "in artwork") {
    drawInArtwork();
  } else {
    overlay.layer("tool", draw);

    overlay.flush();
  }

  const status = document.createElement("div");

  status.dataset.testid = "status";

  status.style.cssText = "position: absolute; left: 8px; bottom: 6px; font-size: 12px; background: #ffffffdd";

  // what would be written to the file: always the svg with everything what is in it
  const serialise = (): string => new XMLSerializer().serializeToString(svg);

  const report = (): void => {
    status.textContent = `editor elements in the file: ${(serialise().match(/editor-dot/g) || []).length}`;
  };

  report();

  box.append(status);

  const bar = document.createElement("div");

  bar.className = "gcp-css gcp-small";

  bar.style.cssText = "position: absolute; right: 8px; top: 8px";

  const button = (text: string, testid: string, click: () => void): void => {
    const element = document.createElement("button");

    element.type = "button";

    element.className = "secondary";

    element.textContent = text;

    element.dataset.testid = testid;

    element.addEventListener("click", click);

    bar.append(element);
  };

  let zoom = 1;

  const setZoom = (value: number): void => {
    zoom = value;

    svg.setAttribute("viewBox", `0 0 ${120 / zoom} ${80 / zoom}`);

    if (flaw !== "no redraw") {
      overlay.redraw();
    }
  };

  if (buttons.includes("zoom")) {
    button("zoom out", "zoom-out", () => setZoom(zoom / 2));

    button("zoom in", "zoom-in", () => setZoom(zoom * 2));
  }

  if (buttons.includes("text")) {
    button("edit the source", "edit-text", () => {
      const next = new DOMParser().parseFromString(documentText("#188038"), "image/svg+xml").documentElement;

      next.setAttribute("style", svg.getAttribute("style") as string);

      Idiomorph.morph(svg, next);

      overlay.redraw();

      report();
    });
  }

  box.append(bar);

  return () => overlay.destroy();
}

function createCards(config: Config): Card[] {
  const card = (id: string, flaw: Flaw, text: string, options: RigOptions, demo: Demo): Card => ({
    id,
    text,
    demo,
    mount: (stage, mode: Mode) => mountRig(stage, config, options, mode === "naive" ? flaw : null),
  });

  const line = `<path d="M80 80L300 130" stroke="#202124" stroke-width="3"/>`;

  const ends = [
    { x: 80, y: 80 },
    { x: 300, y: 130 },
  ];

  const dots = ends.map((p) => dot(p)).join("");

  return [
    card(
      "O1",
      "in artwork",
      "Dots are elements of the document, so they are saved with it: in the source, in the url, in the copied SVG.",
      {},
      stillDemo(
        (t) => line + (t > 0.3 ? dots : ""),
        (t) =>
          `&lt;path d="…"/&gt;${t > 0.3 ? " <mark>&lt;circle class='editor-dot'/&gt;&lt;circle class='editor-dot'/&gt;</mark>" : ""}`,
        "The shape gets selected and the file silently grows by two circles.",
      ),
    ),
    card(
      "O2",
      "in artwork",
      "Edit of the source makes the drawing equal to the text. There are no dots in the text, so they disappear.",
      { buttons: ["text"] },
      stillDemo(
        (t) => line.replace("#202124", t > 0.5 ? "#188038" : "#202124") + (t > 0.5 ? "" : dots),
        (t) => `stroke="<mark>${t > 0.5 ? "#188038" : "#202124"}</mark>"`,
        "One color changed in the source and the selected shape has lost its handles.",
      ),
    ),
    card(
      "O3",
      "in artwork",
      "Units of the drawing follow the zoom, and so do the dots: blobs when zoomed in, invisible when zoomed out.",
      { buttons: ["zoom"] },
      stillDemo(
        (
          t,
        ) => `<g transform="translate(-80 -80) translate(80 80) scale(${1 + 5 * t})"><path d="M20 20L60 28" stroke="#202124"
          stroke-width="1"/><circle cx="20" cy="20" r="4" fill="#fff" stroke="#1a73e8"/></g>`,
        (t) => `zoom ${Math.round((1 + 5 * t) * 100)}%, dot <mark>${Math.round(8 * (1 + 5 * t))}px</mark>`,
        "The dot should always have 8 pixels.",
      ),
    ),
    card(
      "O4",
      "in artwork",
      "In a group stretched by scale(1 3) round dots become ellipses.",
      { transform: "translate(0 -60) scale(1 2.4)" },
      stillDemo(
        (t) =>
          `${line}${ends.map((p) => `<ellipse cx="${p.x}" cy="${p.y}" rx="6" ry="${6 + 14 * t}" fill="#fff" stroke="#1a73e8"/>`).join("")}`,
        (t) => `scale(1 <mark>${(1 + 2.3 * t).toFixed(1)}</mark>)`,
        "The transform of the group applies to everything inside, also to dots.",
      ),
    ),
    card(
      "O5",
      "in artwork",
      "Another shape lies higher in the drawing and covers the dot. It can't be grabbed.",
      { over: `<rect data-testid="cover" x="70" y="35" width="45" height="35" fill="#fbbc04"/>` },
      stillDemo(
        (t) => `${line}${dots}<rect x="${400 - 140 * t}" y="90" width="110" height="80" fill="#fbbc04"/>`,
        () => `&lt;path/&gt; &lt;circle/&gt; <mark>&lt;rect/&gt;</mark> ← drawn last, on top`,
        "Order in the file is the order of drawing. A dot has no way of being on top.",
      ),
    ),
    card(
      "O6",
      "light dom",
      "The document has its own <style>. In a page such styles work everywhere, also on the graphics of the editor.",
      { style: "circle, path { fill: #d93025; stroke: #d93025 }" },
      stillDemo(
        (t) =>
          t > 0.4
            ? line.replace("#202124", "#d93025") +
              ends.map((p) => `<circle cx="${p.x}" cy="${p.y}" r="6" fill="#d93025"/>`).join("")
            : line + dots,
        () => `&lt;style&gt;<mark>circle { fill: #d93025 }</mark>&lt;/style&gt;`,
        "A rule meant for the icon repaints the handles.",
      ),
    ),
    card(
      "O7",
      "no capture",
      "Drag a dot quickly outside of the box and back: listening on the canvas only, the drag is lost at the edge.",
      {},
      stillDemo(
        (t) => {
          const x = 300 + 160 * Math.sin(t * Math.PI);

          const end = { x: Math.min(x, 390), y: 130 };

          const lost = t > 0.25 ? { x: 390, y: 130 } : end;

          return `<path d="M80 80L${lost.x} ${lost.y}" stroke="#202124" stroke-width="3"/>${dot(lost)}${cursor({ x, y: 130 })}`;
        },
        (t) => (t > 0.25 ? "<mark>mouseleave</mark> → drag ended" : "mousemove"),
        "The mouse comes back, the button is still pressed, the point does not follow any more.",
      ),
    ),
    card(
      "O8",
      "exact hit",
      "The dot has 8 pixels and only these pixels react. Try to grab it slightly from the side.",
      {},
      stillDemo(
        (t) =>
          line +
          dots +
          `<circle cx="300" cy="130" r="14" fill="#1a73e822"/>` +
          cursor({ x: 311 + 40 * (1 - t), y: 130 }),
        (t) => (t < 1 ? "…" : "6px from the centre: naive <mark>missed</mark>, with a zone: selected"),
        "Light blue: invisible zone catching the pointer around the visible dot.",
      ),
    ),
    card(
      "O9",
      "no redraw",
      "Risk of the overlay itself: it does not move on its own. Zoom, and dots stay where the line was.",
      { buttons: ["zoom"] },
      stillDemo(
        (t) =>
          `<path d="M${80 - 40 * t} ${80 - 40 * t}L${300 + 60 * t} ${130 + 20 * t}" stroke="#202124" stroke-width="3"/>${dots}`,
        (t) => `zoom ${Math.round(100 + 30 * t)}%, overlay <mark>not redrawn</mark>`,
        "Every cause of movement has to call redraw().",
      ),
    ),
  ];
}

startPage("overlay", (config) => {
  mountGallery(byTestId("gallery"), "overlay", createCards(config));

  // coords fixtures of the test are run inside of the shadow root too
  Object.assign(window, { mountOverlay });
});
