/**
 * Text tool: click to place a text, double click to edit one, and properties of the font.
 *
 * Typing goes to a field attached to the text, the real SVG text changes with every character, so what is seen is the
 * true rendering. The whole editing is one step of the history. Rules of lines are in text.lib.ts.
 */
import { isDragged, numberField } from "./numbers.ts";
import { escapeHtml, selectField } from "./common.ts";
import type { Config } from "./config.ts";
import type { Editor } from "./editor.core.ts";
import { formatNumber, precisionFor } from "./geometry.lib.ts";
import { localUnitsPerPx, screenToLocal } from "./coords.lib.ts";
import { isSimpleText } from "./opaque.lib.ts";
import { svgElement } from "./overlay.lib.ts";
import { resolveProp, writeProp } from "./styleprop.lib.ts";
import { changeAlign, readLines, stripMarkers, writeLines, type Align } from "./text.lib.ts";
import { screenBox } from "./transform.lib.ts";

export type TextTool = { render: () => void; editing: () => boolean };

export function mountText(panel: HTMLElement, editor: Editor, config: Config): TextTool {
  const { overlay, selection, doc, changed, viewport } = editor;

  const { lineHeight, fonts, defaultFont, sizePart } = config.text;

  let field: HTMLTextAreaElement | null = null;

  let edited: SVGTextElement | null = null;

  /** finishes editing. keep: false brings back what was before */
  let finish: ((keep: boolean) => void) | null = null;

  function place(): void {
    const box = edited && screenBox(edited);

    if (field && box) {
      const { x, y } = overlay.toOverlay({ x: box.x, y: box.y + box.height });

      field.style.left = `${Math.max(4, x)}px`;

      field.style.top = `${y + 10}px`;
    }
  }

  function edit(element: SVGTextElement, created: boolean): void {
    finish?.(true);

    const before = element.cloneNode(true) as SVGTextElement;

    edited = element;

    field = document.createElement("textarea");

    field.className = "text-editor";

    field.dataset.testid = "text-editor";

    field.setAttribute("aria-label", "text");

    field.value = stripMarkers(readLines(element)).join("\n");

    const input = field;

    const fit = (): void => {
      input.rows = input.value.split("\n").length;

      input.cols = Math.max(12, ...input.value.split("\n").map((line) => line.length + 1));
    };

    const update = (): void => {
      writeLines(element, input.value.split("\n"), lineHeight);

      fit();

      changed(false);

      place();
    };

    finish = (keep) => {
      finish = null;

      edited = null;

      field = null;

      input.remove();

      const empty = input.value.trim() === "";

      if (!keep || (empty && created)) {
        if (created) {
          element.remove();
        } else {
          element.replaceWith(before);
        }

        // nothing has happened: the source gets the old text, the history gets no new step
        changed(true);
      } else {
        if (empty) {
          element.remove();
        }

        changed(true);
      }

      editor.setTool("select");

      if (element.isConnected) {
        selection.set([element]);
      }
    };

    input.addEventListener("input", (event) => {
      // letters composed from several keys are taken when they are ready
      if (!(event as InputEvent).isComposing) {
        update();
      }
    });

    input.addEventListener("compositionend", update);

    input.addEventListener("blur", () => finish?.(true));

    input.addEventListener("pointerdown", (event) => event.stopPropagation());

    overlay.canvas.append(input);

    fit();

    place();

    input.focus();

    input.select();
  }

  // "everywhere" works also in fields with text
  editor.shortcuts.register([
    {
      id: "tool-text",
      keys: ["T"],
      context: "canvas",
      action: "text",
      explanation: "click to place it, double click a text to edit",
      run: () => editor.setTool("text"),
    },
    {
      id: "textDone",
      keys: ["Mod+Enter"],
      context: "everywhere",
      action: "finish typing",
      explanation: "or click outside",
      run: () => finish?.(true),
    },
  ]);

  overlay.canvas.addEventListener(
    "pointerdown",
    (event) => {
      if (editor.tool() !== "text" || event.button !== 0 || event.target === field) {
        return;
      }

      event.preventDefault();

      event.stopImmediatePropagation();

      if (finish) {
        finish(true);

        return;
      }

      const scope = selection.scope() as SVGGraphicsElement;

      const at = screenToLocal(scope, { x: event.clientX, y: event.clientY });

      if (!at) {
        return;
      }

      const decimals = precisionFor(localUnitsPerPx(scope), config.precision);

      const size = Math.min(viewport.frame().rect.width, viewport.frame().rect.height) * sizePart;

      const element = svgElement("text", {
        x: formatNumber(at.x, decimals),
        y: formatNumber(at.y, decimals),
        "font-family": defaultFont,
        "font-size": formatNumber(size, 1),
      });

      // an icon drawn with lines has fill="none" on the root, a text would be invisible
      element.setAttribute("fill", "currentColor");

      if (resolveProp(scope, "stroke").effective !== "none") {
        element.setAttribute("stroke", "none");
      }

      scope.append(element);

      edit(element, true);
    },
    { capture: true },
  );

  editor.onOpen((element) => {
    if (element.localName !== "text") {
      return false;
    }

    if (isSimpleText(element)) {
      edit(element as unknown as SVGTextElement, false);
    }

    return true;
  });

  overlay.layer("hint2", place);

  // ---- properties

  const chosen = (): SVGTextElement | null => {
    const [only, ...rest] = selection.elements();

    return only?.localName === "text" && rest.length === 0 ? (only as unknown as SVGTextElement) : null;
  };

  function render(): void {
    const element = chosen();

    panel.hidden = element === null;

    if (!element) {
      return;
    }

    panel.classList.add("paint-panel");

    if (!isSimpleText(element)) {
      panel.innerHTML = `<fieldset><legend>text</legend><p data-testid="text-complex">Complex text (letters placed one by one, text on a path or
        different styles in a line). It is kept as it is, edit it in the source.</p></fieldset>`;

      return;
    }

    const value = (name: string): string => {
      const { declared, effective } = resolveProp(element, name);

      return declared ?? effective;
    };

    const family = value("font-family").replace(/["']/g, "");

    const list = fonts.includes(family) ? fonts : [family, ...fonts];

    const bold = Number(resolveProp(element, "font-weight").effective) >= 600;

    const italic = resolveProp(element, "font-style").effective === "italic";

    const align = resolveProp(element, "text-anchor").effective;

    const fontSize = parseFloat(value("font-size")) || 16;

    const toggle = (id: string, label: string, on: boolean, tip: string): string =>
      `<button type="button" class="${on ? "" : "secondary"}" data-toggle="${id}" data-testid="text-${id}" aria-pressed="${on}" data-tip="${tip}">${label}</button>`;

    panel.innerHTML = `<fieldset><legend>text</legend>
      <div class="paint-row">
        ${selectField({ testid: "text-font", label: "font", options: list, value: family, data: { prop: "font-family" } })}
        ${numberField({ testid: "text-size", label: "size", value: fontSize, range: fontSize, min: 0, positive: true, data: { prop: "font-size" } })}
      </div>
      <div class="paint-row gcp-css gcp-small">
        <div class="button-group">${toggle("bold", "bold", bold, "Thick letters")}${toggle("italic", "italic", italic, "Slanted letters")}</div>
        <div class="button-group">${(["start", "middle", "end"] as const).map((a) => toggle(a, { start: "left", middle: "centre", end: "right" }[a], a === align, { start: "The text begins at its point", middle: "The point is in the middle of the text", end: "The text ends at its point" }[a])).join("")}</div>
      </div>
      <div class="paint-row">${numberField({ testid: "text-spacing", label: "spacing", value: parseFloat(value("letter-spacing")) || 0, range: fontSize, data: { prop: "letter-spacing" } })}</div>
      <small>The font is not a part of the file. The text looks the same only where this font is installed.</small></fieldset>`;
  }

  const apply = (target: HTMLInputElement, finished: boolean): void => {
    const element = chosen();

    if (element && target.dataset.prop && target.value !== "") {
      writeProp(element, target.dataset.prop, target.dataset.prop === "font-size" ? `${target.value}px` : target.value);

      // units are not needed in attributes
      if (element.getAttribute("font-size")?.endsWith("px")) {
        element.setAttribute("font-size", String(parseFloat(target.value)));
      }

      changed(finished);
    }
  };

  panel.addEventListener("input", (event) => {
    if (isDragged(event)) {
      apply(event.target as HTMLInputElement, false);
    }
  });

  panel.addEventListener("change", (event) => apply(event.target as HTMLInputElement, true));

  panel.addEventListener("click", (event) => {
    const what = (event.target as Element).closest<HTMLElement>("[data-toggle]")?.dataset.toggle;

    const element = chosen();

    if (!element || !what) {
      return;
    }

    if (what === "bold") {
      writeProp(element, "font-weight", Number(getComputedStyle(element).fontWeight) >= 600 ? "400" : "700");
    } else if (what === "italic") {
      writeProp(element, "font-style", getComputedStyle(element).fontStyle === "italic" ? "normal" : "italic");
    } else {
      changeAlign(element, what as Align);
    }

    changed(true);
  });

  doc.subscribe(({ origin }) => {
    // undo or an edit of the source while typing: the element could be gone
    if (origin !== "canvas" && finish && edited && !edited.isConnected) {
      finish(false);
    }
  });

  render();

  return { render, editing: () => finish !== null };
}
