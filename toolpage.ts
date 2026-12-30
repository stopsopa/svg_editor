/**
 * Page of one tool: the real core of the editor on a small document, only with what the page is about around it.
 * Whatever works here works in the editor, because it is the same code.
 *
 * mountMarkupCard: card of an error gallery showing one operation done on real elements, with the changed piece of
 * the file marked.
 */
import { byTestId, escapeHtml, startPage } from "./common.ts";
import type { Config } from "./config.ts";
import { createEditor, type Editor, type Tool } from "./editor.core.ts";
import { mountGallery, stillDemo, type Card, type Demo, type Mode } from "./gallery.ts";
import { mountProblems } from "./problems.view.ts";
import { mountProperties } from "./properties.panel.ts";
import { sanitizeSvg } from "./sanitize.lib.ts";
import { renderShortcuts } from "./shortcuts.view.ts";
import { decorateHistory, mountTools } from "./toolbar.view.ts";
import "./tooltip.ts";
import { mountTree } from "./tree.view.ts";
import { show as showToast } from "./ui/toast.ts";

export type ToolPage = {
  slug: string;
  text: string;
  tools: Tool[];
  tool?: Tool;
  /** what is shown on the right */
  side: "properties" | "tree" | "shortcuts" | "none";
  cards: (config: Config) => Card[];
  more?: (editor: Editor, config: Config) => void;
};

export function svgOf(markup: string, viewBox = "0 0 100 60"): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}">${markup}</svg>`;
}

/** Common beginning and end of two texts are left, what is between them is marked */
export function markDifference(before: string, after: string): string {
  let from = 0;

  while (from < before.length && from < after.length && before[from] === after[from]) {
    from += 1;
  }

  let end = 0;

  while (end < before.length - from && end < after.length - from && before.at(-1 - end) === after.at(-1 - end)) {
    end += 1;
  }

  const changed = after.slice(from, after.length - end);

  return `${escapeHtml(after.slice(0, from))}${changed ? `<mark>${escapeHtml(changed)}</mark>` : ""}${escapeHtml(after.slice(after.length - end))}`;
}

export type MarkupCard = {
  markup: string;
  viewBox?: string;
  button: string;
  /** returned text is shown under the markup */
  naive: (root: SVGSVGElement) => void | string;
  fixed: (root: SVGSVGElement) => void | string;
};

export function mountMarkupCard(stage: HTMLElement, mode: Mode, card: MarkupCard): void {
  stage.classList.add("markup-card");

  stage.innerHTML = `<div class="markup-stage" data-testid="artwork"></div><div class="markup-code" data-testid="code"></div>
    <div class="gcp-css gcp-small markup-button"><button type="button" class="secondary" data-testid="do">${card.button}</button></div>`;

  const host = byTestId("artwork", stage).attachShadow({ mode: "open" });

  host.innerHTML = `<style>:host > svg, .area { width: 100%; height: 100% }</style><div class="area"></div>`;

  const area = host.querySelector(".area") as HTMLElement;

  const root = document.importNode(sanitizeSvg(svgOf(card.markup, card.viewBox)).root as SVGSVGElement, true);

  root.setAttribute("style", "width: 100%; height: 100%");

  area.append(root);

  const code = byTestId("code", stage);

  const text = (): string =>
    [...root.childNodes]
      .map((e) => new XMLSerializer().serializeToString(e).replaceAll(' xmlns="http://www.w3.org/2000/svg"', ""))
      .join("");

  const before = text();

  code.textContent = before;

  byTestId("do", stage).addEventListener("click", () => {
    const said = (mode === "naive" ? card.naive : card.fixed)(root);

    code.innerHTML = markDifference(before, text()) + (said ? `<br><b data-testid="said">${escapeHtml(said)}</b>` : "");
  });
}

/** Card with an animation made of two pictures: before and after the careless operation */
export function markupCard(id: string, text: string, note: string, card: MarkupCard): Card {
  const [, , w, h] = (card.viewBox || "0 0 100 60").split(" ").map(Number);

  const scale = Math.min(400 / w, 200 / h);

  const picture = (markup: string): string => `<g transform="scale(${scale})">${markup}</g>`;

  let after: string | null = null;

  /** the operation needs elements on the page, so it is done when the animation is opened for the first time */
  const result = (): string => {
    if (after === null) {
      const box = document.createElement("div");

      box.style.cssText = "position: absolute; width: 400px; height: 200px; visibility: hidden";

      document.body.append(box);

      const host = box.attachShadow({ mode: "open" });

      const root = document.importNode(sanitizeSvg(svgOf(card.markup, card.viewBox)).root as SVGSVGElement, true);

      host.append(root);

      card.naive(root);

      after = root.innerHTML;

      box.remove();
    }

    return after;
  };

  // <style> of a card would work on the whole page
  const safe = (markup: string): string => markup.replace(/<style>[\s\S]*?<\/style>/g, "");

  const demo: Demo = stillDemo(
    (t) => picture(safe(t < 0.5 ? card.markup : result())),
    (t) => (t < 0.5 ? escapeHtml(card.markup) : markDifference(card.markup, result())),
    note,
  );

  return { id, text, demo, mount: (stage, mode) => mountMarkupCard(stage, mode, card) };
}

export function startToolPage({ slug, text, tools, tool, side, cards, more }: ToolPage): void {
  startPage(slug, (config) => {
    const host = byTestId("tool");

    host.className = "tool-page";

    host.innerHTML = `
      <div class="tool-bar gcp-css gcp-small">
        <div data-testid="tools"></div>
        <div class="button-group">
          <button type="button" class="secondary" data-testid="undo">undo</button>
          <button type="button" class="secondary" data-testid="redo">redo</button>
        </div>
        <span data-testid="extra"></span>
      </div>
      <div class="stage" data-testid="canvas"></div>
      <div class="tool-side" data-testid="side"></div>
      <pre data-testid="file"></pre>`;

    const editor = createEditor(byTestId("canvas"), config, {
      text,
      tool,
      announce: (message) =>
        void showToast({ message, position: "bottom", action: { text: "Undo", onClick: () => editor.undo() } }),
      offer: (message, label, run) =>
        void showToast({ message, position: "bottom", action: { text: label, onClick: run } }),
    });

    decorateHistory({ undo: byTestId("undo"), redo: byTestId("redo") }, editor);

    const file = byTestId("file");

    const show = (): void => {
      file.textContent = editor.doc.text();
    };

    editor.doc.subscribe(show);

    show();

    const panel = byTestId("side");

    // registers its tool and shortcuts, so always, also when it is not visible
    const properties = document.createElement("div");

    mountProperties(properties, editor, config);

    if (side === "properties") {
      panel.append(properties);
    } else if (side === "tree") {
      mountTree(panel, editor, {
        onProblem: (message) => void showToast({ message, intent: "danger", position: "bottom" }),
      });
    } else if (side === "shortcuts") {
      const render = (): void => renderShortcuts(panel, editor.shortcuts.list(), editor.contexts());

      editor.onTool(render);

      byTestId("canvas").addEventListener("focus", render);

      render();
    }

    mountTools(byTestId("tools"), editor, tools);

    byTestId("undo").addEventListener("click", editor.undo);

    byTestId("redo").addEventListener("click", editor.redo);

    const problems = document.createElement("div");

    problems.dataset.testid = "problems";

    host.append(problems);

    editor.problems.subscribe(() => {
      problems.hidden = editor.problems.list().length === 0;
    });

    mountProblems(editor.problems, problems, document.createElement("span"), () => {});

    problems.hidden = editor.problems.list().length === 0;

    more?.(editor, config);

    mountGallery(byTestId("gallery"), slug, cards(config));

    editor.focus();

    Object.assign(window, { editor });
  });
}
