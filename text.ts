/**
 * Page script of text.html - case study of text.lib.ts (PLAN.md section 4.15).
 *
 * A drawing with a simple text, a complex one and one inside of a rotated and scaled group is hosted like
 * in the editor. The text tool is always on. Finishing and cancelling go through the shortcuts registry,
 * like in the editor. The panel edits the font of the text which was opened last.
 */
import { boot } from "./common.ts";
import type { Config } from "./config.ts";
import { createDocument } from "./document.lib.ts";
import { createShortcuts, detectPlatform, mountShortcuts } from "./shortcuts.lib.ts";
import { classifyText, describeText, mountTextPanel, mountTextTool } from "./text.lib.ts";

const INITIAL = `<svg xmlns="http://www.w3.org/2000/svg" width="420" height="180" viewBox="0 0 210 90">
  <text id="plain" x="10" y="20" font-family="sans-serif" font-size="10">plain</text>
  <text id="spread" x="10 20 30 40 50 60" y="45" font-family="sans-serif" font-size="10">spread</text>
  <g id="frame" transform="translate(120,20) rotate(15) scale(1.4)">
    <text id="tilted" x="0" y="10" font-family="sans-serif" font-size="10">tilted</text>
  </g>
</svg>`;

const SVG = "http://www.w3.org/2000/svg";

boot("text", (config: Config) => {
  const byId = (id: string): HTMLElement => document.querySelector(`[data-testid="${id}"]`) as HTMLElement;

  const canvas = byId("tx-canvas");

  const artwork = document.createElement("div");

  artwork.setAttribute("data-testid", "tx-artwork");

  canvas.append(artwork);

  const doc = createDocument(artwork);

  doc.setText(INITIAL, "url");

  let commits = 0;

  // the text the panel works on: the one opened last
  let last: Element | null = null;

  const name = (element: Element): string => element.getAttribute("id") || "<text>";

  const tool = mountTextTool(canvas, {
    parent: doc.root,
    // font and paint of a new text come from the config
    create: () => {
      const element = document.createElementNS(SVG, "text") as SVGTextElement;

      element.setAttribute("font-family", config.text.defaultFont);

      element.setAttribute("font-size", String(config.text.defaultSize));

      return element;
    },
    pick: (client) => {
      const root = doc.root();

      const hit = doc
        .shadow()
        .elementsFromPoint(client.x, client.y)
        .find((element) => root !== null && root.contains(element) && element.closest("text") !== null);

      return hit === undefined ? null : hit.closest("text");
    },
    commit: () => {
      commits += 1;

      doc.commit("canvas");
    },
    enabled: () => true,
    lineHeight: config.text.lineHeight,
    precision: config.precision,
    onRefuse: (reason) => {
      byId("tx-warning").textContent = reason;
    },
    onChange: () => show(),
    testId: "tx",
  });

  const panel = mountTextPanel(byId("tx-panel"), {
    target: () => (last !== null && last.isConnected && classifyText(describeText(last)) === "simple" ? (last as SVGTextElement) : null),
    commit: () => {
      commits += 1;

      doc.commit("canvas");
    },
    fonts: config.text.fonts,
    sizes: config.text.sizes,
    testId: "tx",
  });

  function show(): void {
    const editing = tool.editing();

    if (editing !== null) {
      last = editing;
    }

    byId("tx-editing").textContent = editing === null ? "nothing" : name(editing);

    byId("tx-commits").textContent = String(commits);

    byId("tx-source").textContent = doc.text();

    panel.render();
  }

  doc.subscribe(() => show());

  // ---- keys through the registry: the two which end the typing -----------------------------------------
  const shortcuts = createShortcuts({ bindings: config.shortcuts, platform: detectPlatform(navigator.platform) });

  shortcuts.register("textFinish", () => tool.finish());

  shortcuts.register("textCancel", () => tool.cancel());

  mountShortcuts(window, shortcuts, { canvas, tool: () => "draw" });

  byId("tx-reset").addEventListener("click", () => {
    tool.cancel();

    commits = 0;

    last = null;

    byId("tx-warning").textContent = "";

    doc.setText(INITIAL, "url");
  });

  byId("tx-panel").addEventListener("submit", (event) => event.preventDefault());

  show();
});
