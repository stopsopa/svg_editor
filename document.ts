/** Case study of document.lib.ts, together with history.lib.ts and urlstate.lib.ts which have no pages of their own. */
import { byTestId, startPage } from "./common.ts";
import type { Config } from "./config.ts";
import { createDocument, morphInto } from "./document.lib.ts";
import { mountGallery, stillDemo, type Card } from "./gallery.ts";
import { createHistory } from "./history.lib.ts";
import { compress, decompress } from "./lzstring.ts";
import { createProblems } from "./problems.lib.ts";
import { mountProblems } from "./problems.view.ts";
import { sanitizeSvg } from "./sanitize.lib.ts";
import { createSource } from "./source.ts";
import { createUrlState } from "./urlstate.lib.ts";

const INITIAL = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 80">
  <rect x="10" y="10" width="40" height="30" fill="#fbbc04"/>
  <g>
    <circle cx="80" cy="30" r="16" fill="#1a73e8"/>
    <path d="M10 60 H110" stroke="#202124" stroke-width="3"/>
  </g>
</svg>`;

const COLORS = ["#fbbc04", "#d93025", "#188038", "#a142f4"];

function createCards(): Card[] {
  const small = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 60 30"><rect id="r" x="5" y="5" width="20" height="20" fill="#fbbc04"/><circle cx="45" cy="15" r="9" fill="#1a73e8"/></svg>`;

  /** textarea on the left, drawing on the right. apply: what happens after an edit of the text */
  const rig = (
    stage: HTMLElement,
    apply: (text: string, svg: SVGSVGElement, area: HTMLTextAreaElement) => void,
  ): SVGSVGElement => {
    stage.innerHTML = `<div style="display: grid; grid-template-columns: 1fr 1fr; height: 100%"><textarea spellcheck="false"
      data-testid="text" aria-label="source" style="font: 12px monospace; border: 0; padding: 8px; resize: none"></textarea><div></div></div>
      <div data-testid="status" style="position: absolute; right: 8px; bottom: 6px; font-size: 12px; background: #fff"></div>`;

    const area = stage.querySelector("textarea") as HTMLTextAreaElement;

    const box = stage.querySelector("div > div") as HTMLElement;

    area.value = small;

    box.append(document.importNode(sanitizeSvg(small).root as SVGSVGElement, true));

    const svg = (): SVGSVGElement => box.querySelector("svg") as SVGSVGElement;

    area.addEventListener("input", () => apply(area.value, svg(), area));

    return svg();
  };

  const picture = (selected: boolean, color: string): string =>
    `<rect x="60" y="60" width="90" height="80" fill="${color}"/><circle cx="280" cy="100" r="45" fill="#1a73e8"/>${
      selected
        ? `<rect x="52" y="52" width="106" height="96" fill="none" stroke="#1a73e8" stroke-dasharray="5 4"/>`
        : ""
    }`;

  return [
    {
      id: "D1",
      text: "The square is selected. Change anything in the text: does the selection still point to something on the canvas?",
      mount: (stage, mode) => {
        const status = (): HTMLElement => stage.querySelector('[data-testid="status"]') as HTMLElement;

        const root = rig(stage, (text, svg) => {
          const next = sanitizeSvg(text).root;

          if (next === null) {
            return;
          }

          if (mode === "naive") {
            svg.replaceWith(document.importNode(next, true));
          } else {
            morphInto(svg, next);
          }

          status().textContent = selected.isConnected ? "selection: kept" : "selection: lost";
        });

        const selected = root.querySelector("rect") as SVGRectElement;

        status().textContent = "selection: kept";
      },
      demo: stillDemo(
        (t) => picture(t < 0.5, t < 0.5 ? "#fbbc04" : "#d93025"),
        (t) => `&lt;rect fill="<mark>${t < 0.5 ? "#fbbc04" : "#d93025"}</mark>"/&gt;`,
        "New text → new elements. The old square, which was selected, does not exist any more.",
      ),
    },
    {
      id: "D2",
      text: "While typing, the text is broken most of the time. Delete one character: the drawing should wait, not vanish.",
      mount: (stage, mode) => {
        rig(stage, (text, svg) => {
          const next = sanitizeSvg(text).root;

          if (next) {
            morphInto(svg, next);
          } else if (mode === "naive") {
            svg.replaceChildren();
          }
        });
      },
      demo: stillDemo(
        (t) => (t < 0.4 || t > 0.8 ? picture(false, "#fbbc04") : ""),
        (t) => `&lt;circle cx="45" r="9"<mark>${t < 0.4 || t > 0.8 ? "/&gt;" : ""}</mark>`,
        "Two characters missing for a second and the whole drawing disappears.",
      ),
    },
    {
      id: "D3",
      text: "Type in the middle of the text. If the change comes back from the canvas to the source, the cursor jumps away.",
      mount: (stage, mode) => {
        rig(stage, (text, svg, area) => {
          const next = sanitizeSvg(text).root;

          if (next) {
            morphInto(svg, next);

            if (mode === "naive") {
              area.value = `${new XMLSerializer().serializeToString(svg)} `;
            }
          }
        });
      },
      demo: stillDemo(
        () => picture(false, "#fbbc04"),
        (t) =>
          t < 0.5
            ? `&lt;rect x="5<mark>|</mark>" y="5"/&gt; …&lt;/svg&gt;`
            : `&lt;rect x="55" y="5"/&gt; …&lt;/svg&gt;<mark>|</mark>`,
        "source → canvas → source. Every change says where it comes from, so it is not sent back there.",
      ),
    },
  ];
}

async function mountPlayground(config: Config): Promise<void> {
  const stage = byTestId("playground");

  const problems = createProblems();

  const url = createUrlState({ ...config.url, compress, decompress });

  const host = stage.attachShadow({ mode: "open" });

  const style = document.createElement("style");

  style.textContent = "svg { width: 100%; height: 100% }";

  host.append(style);

  const doc = createDocument(host, problems, url.read() || INITIAL);

  const history = createHistory(doc.text(), { limit: config.history.limit, pauseMs: config.history.typingPauseMs });

  const source = await createSource(byTestId("source-host"), {
    theme: config.editor.theme,
    fontSize: config.editor.fontSize,
    debounceMs: config.editor.parseDebounceMs,
    onInput: (text) => {
      if (doc.setText(text, "text")) {
        history.push(text, "typing", performance.now());
      }

      source.mark(problems.list());

      show();
    },
    onBlur: () => history.close(),
  });

  source.set(doc.text());

  let known = new Set<Element>(doc.root().querySelectorAll("*"));

  function show(): void {
    const now = new Set<Element>(doc.root().querySelectorAll("*"));

    const kept = [...now].filter((e) => known.has(e)).length;

    byTestId("counters").textContent = `elements: ${kept} kept, ${now.size - kept} new, ${known.size - kept} gone`;

    byTestId("url-length").textContent = `url: ${location.href.length} characters`;

    known = now;

    byTestId<HTMLButtonElement>("undo").disabled = !history.canUndo();

    byTestId<HTMLButtonElement>("redo").disabled = !history.canRedo();
  }

  doc.subscribe(({ origin, text }) => {
    if (origin !== "text") {
      source.set(text);
    }

    url.write(text);
  });

  url.onForeign((text) => {
    if (text !== null && doc.setText(text, "url")) {
      history.push(text, "action", performance.now());

      show();
    }
  });

  const restore = (text: string | null): void => {
    if (text !== null) {
      doc.setText(text, "history");

      show();
    }
  };

  byTestId("undo").addEventListener("click", () => restore(history.undo()));

  byTestId("redo").addEventListener("click", () => restore(history.redo()));

  byTestId("recolor").addEventListener("click", () => {
    const element = doc.root().querySelector("rect, circle, path");

    if (element) {
      const i = COLORS.indexOf(element.getAttribute("fill") || "");

      element.setAttribute("fill", COLORS[(i + 1) % COLORS.length]);

      doc.changed("canvas");

      history.push(doc.text(), "action", performance.now());

      show();
    }
  });

  mountProblems(problems, byTestId("problems"), document.createElement("span"), (p) => {
    if (p.line) {
      source.goTo(p.line, p.column || 1);
    }
  });

  show();
}

startPage("document", async (config) => {
  mountGallery(byTestId("gallery"), "document", createCards());

  await mountPlayground(config);
});
