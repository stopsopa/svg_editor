/**
 * The central, final script of the svg editor (index.html).
 * It is only glue: loads the *.lib.ts modules which were each built and tested on their own
 * case study page and wires them into the editor. It owns no geometry or editing logic of its own
 * (PLAN.md section 1.4) - anything complicated found growing here is moved out into a lib with tests.
 *
 * Wired in so far (PLAN.md section 9, P3):
 *   source pane (ace)  <->  document.lib  (text is sanitised and morphed into the live tree, tree is serialised back)
 *   viewport.lib       the document frame and the view (zoom, pan, fit, background)
 *   overlay.lib        frame border drawn over the artwork
 *   problems.lib       xml errors and what the sanitiser removed, in the Problems tab and in the gutter of ace
 *
 *   history.lib        one undo / redo for both panes; the undo of ace is replaced by it
 *   urlstate.lib       the document is always in the link, compressed
 *
 * Keys of undo / redo are bound here directly only until the shortcuts registry exists (PLAN.md section 6).
 * Still to come, in the order of the plan: shortcuts, files (P4), path editing, selection, layers (P5), ...
 */
import { boot } from "./common.ts";
import type { Config } from "./config.ts";
import { createDocument } from "./document.lib.ts";
import { createHistory } from "./history.lib.ts";
import { drawOutline, mountOverlay } from "./overlay.lib.ts";
import { createProblems, mountProblemsLabel, mountProblemsList, parseXmlError } from "./problems.lib.ts";
import { describeRemoved } from "./sanitize.lib.ts";
import { createUrlState, linkTooLong } from "./urlstate.lib.ts";
import type { Codec } from "./urlstate.lib.ts";
import vanillaTabs from "./vanilla-tabs.ts";
import { frameLabel, mountViewport } from "./viewport.lib.ts";
import type { Viewport } from "./viewport.lib.ts";

// the icon from the brief of the project: what the editor shows until a document comes from the link (P4)
const INITIAL =
  '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="640" height="640" viewBox="0 0 640 640"><path fill="currentColor" d="M535.6 85.7c-21.9-21.9-57.3-21.9-79.2 0L432 110.1l97.9 97.9l24.4-24.4c21.9-21.9 21.9-57.3 0-79.2zm-299.2 220c-6.1 6.1-10.8 13.6-13.5 21.9l-29.6 88.8c-2.9 8.6-.6 18.1 5.8 24.6s15.9 8.7 24.6 5.8l88.8-29.6c8.2-2.7 15.7-7.4 21.9-13.5L496 241.9L398.1 144zM160 128c-53 0-96 43-96 96v256c0 53 43 96 96 96h256c53 0 96-43 96-96v-96c0-17.7-14.3-32-32-32s-32 14.3-32 32v96c0 17.7-14.3 32-32 32H160c-17.7 0-32-14.3-32-32V224c0-17.7 14.3-32 32-32h96c17.7 0 32-14.3 32-32s-14.3-32-32-32z"/></svg>';

// the parts of the native ace editor this script uses
type Ace = {
  gotoLine: (line: number, column: number, animate: boolean) => void;
  focus: () => void;
  commands: { addCommand: (command: { name: string; bindKey: { win: string; mac: string }; exec: () => void }) => void };
  getSession: () => { setAnnotations: (annotations: { row: number; column: number; text: string; type: string }[]) => void };
};

// <ace-editor> web component (ace-web-component.js)
type SourceEditor = HTMLElement & { value: string; ready: Promise<{ editor: Ace }> };

boot("index", async (config: Config) => {
  const byId = (id: string): HTMLElement => document.querySelector(`[data-testid="${id}"]`) as HTMLElement;

  // ---- desktop only: a note instead of a broken layout in a narrow window -------------------------------
  const narrow = window.matchMedia(`(max-width: ${config.viewport.minWindowWidthPx - 1}px)`);

  function applyNarrow(): void {
    byId("editor-narrow").toggleAttribute("hidden", !narrow.matches);

    byId("editor").toggleAttribute("hidden", narrow.matches);
  }

  narrow.addEventListener("change", applyNarrow);

  applyNarrow();

  vanillaTabs.autoenable();

  // ---- canvas: artwork (document inside the viewport) and overlay --------------------------------------
  const canvas = byId("canvas");

  canvas.setAttribute("data-background", config.viewport.background);

  const artwork = document.createElement("div");

  artwork.className = "editor-artwork";

  artwork.setAttribute("data-testid", "artwork");

  canvas.append(artwork);

  let mounted: Viewport | null = null;

  const doc = createDocument(artwork, (shadow) => {
    mounted = mountViewport(canvas, shadow, config.viewport);

    return mounted.mount;
  });

  const viewport = mounted as unknown as Viewport;

  const overlay = mountOverlay(canvas, config.overlay);

  overlay.layer("viewport", (group, context) => {
    const corners = viewport.frameCorners();

    const frame = viewport.frame();

    if (corners !== null && frame !== null) {
      const outline = drawOutline(group, context, corners, { color: config.overlay.colors.canvasBorder, dashed: frame.source === "content", testId: "frame" });

      outline.setAttribute("data-source", frame.source);
    }
  });

  viewport.subscribe(() => {
    overlay.redraw();

    const zoom = viewport.view().zoom;

    byId("zoom-value").textContent = `${Math.round(zoom * 100)}%`;

    canvas.setAttribute("data-zoom", String(zoom));
  });

  // ---- problems ----------------------------------------------------------------------------------------
  const problems = createProblems();

  const source = document.getElementById("source") as SourceEditor;

  source.setAttribute("theme", config.editor.theme);

  await customElements.whenDefined("ace-editor");

  mountProblemsLabel(byId("tab-problems"), problems, "tab-problems");

  mountProblemsList(byId("panel-problems"), problems, {
    testId: "problems",
    onJump: async (problem) => {
      const ready = await source.ready;

      ready.editor.gotoLine(problem.line || 1, Math.max(0, (problem.column || 1) - 1), false);

      ready.editor.focus();
    },
  });

  // errors with a position are also marked in the gutter of the source editor, on their line
  problems.subscribe(async () => {
    const ready = await source.ready;

    ready.editor.getSession().setAnnotations(
      problems
        .list()
        .filter((problem) => problem.line !== undefined)
        .map((problem) => ({ row: (problem.line as number) - 1, column: (problem.column || 1) - 1, text: problem.message, type: problem.severity })),
    );
  });

  // ---- document <-> source text ------------------------------------------------------------------------
  const fields: Record<string, HTMLInputElement> = {
    viewBox: byId("doc-viewbox") as HTMLInputElement,
    width: byId("doc-width") as HTMLInputElement,
    height: byId("doc-height") as HTMLInputElement,
  };

  // ---- history and link -------------------------------------------------------------------------------
  const history = createHistory(config.history);

  const lz = (globalThis as unknown as { LZString: { compressToEncodedURIComponent: Codec["compress"]; decompressFromEncodedURIComponent: Codec["decompress"] } }).LZString;

  const url = createUrlState({ param: config.url.param, codec: { compress: lz.compressToEncodedURIComponent, decompress: lz.decompressFromEncodedURIComponent } });

  let urlTimer = 0;

  function showUrl(): void {
    const total = window.location.href.length;

    byId("url-length").textContent = String(total);

    problems.set(
      "url",
      linkTooLong(total, config.url.warnLength)
        ? [{ severity: "warning", message: `the link is ${total} characters long, more than ${config.url.warnLength}: it may stop opening` }]
        : [],
    );
  }

  function showHistory(): void {
    (byId("undo") as HTMLButtonElement).disabled = !history.canUndo();

    (byId("redo") as HTMLButtonElement).disabled = !history.canRedo();

    canvas.setAttribute("data-history", `${history.position()}/${history.size()}`);
  }

  /**
   * One undo / redo for the whole editor: the snapshot goes through the document like any other text,
   * so it is morphed into the live tree and shown in the source pane. It is never recorded again.
   */
  function travel(text: string | null): void {
    if (text !== null) {
      doc.setText(text, "history");

      problems.set("xml", []);
    }

    showHistory();
  }

  const undo = (): void => travel(history.undo());

  const redo = (): void => travel(history.redo());

  doc.subscribe((change) => {
    // echo guard: what was typed is not written back over the typing
    if (change.origin !== "text") {
      source.value = change.text;
    }

    // what makes a step: a canvas / panel edit is one, a burst of typing is one. Loading and time travel are not
    if (change.origin === "text") {
      history.record(change.text, { group: "typing", time: performance.now() });
    } else if (change.origin === "canvas") {
      history.record(change.text);
    } else if (change.origin !== "history") {
      history.reset(change.text);
    }

    showHistory();

    window.clearTimeout(urlTimer);

    urlTimer = window.setTimeout(() => {
      url.write(change.text);

      showUrl();

      canvas.setAttribute("data-url-written", String(Number(canvas.getAttribute("data-url-written") || "0") + 1));
    }, config.url.debounceMs);

    problems.set(
      "sanitiser",
      describeRemoved(change.removed).map((message) => ({ severity: "warning", message })),
    );

    viewport.refresh();

    const root = doc.root();

    const frame = viewport.frame();

    byId("frame-label").textContent = root === null || frame === null ? "-" : frameLabel(frame, { viewBox: root.getAttribute("viewBox") });

    for (const [name, input] of Object.entries(fields)) {
      if (document.activeElement !== input) {
        input.value = root === null ? "" : root.getAttribute(name) || "";
      }
    }

    canvas.setAttribute("data-changes", String(Number(canvas.getAttribute("data-changes") || "0") + 1));
  });

  /**
   * Text from the source pane (or from outside) into the document. Invalid text changes nothing
   * on the canvas and is reported; the last good drawing stays.
   */
  function applyText(text: string, origin: "text" | "import"): void {
    const result = doc.setText(text, origin);

    problems.set("xml", result.ok ? [] : [{ severity: "error", ...parseXmlError(result.error || "") }]);

    canvas.setAttribute("data-applied", String(Number(canvas.getAttribute("data-applied") || "0") + 1));
  }

  let timer = 0;

  source.addEventListener("input", () => {
    window.clearTimeout(timer);

    timer = window.setTimeout(() => applyText(source.value, "text"), config.editor.parseDebounceMs);
  });

  // ---- toolbar and side panel: view (editor only) -------------------------------------------------------
  byId("zoom-in").addEventListener("click", () => viewport.zoomBy(config.viewport.zoomStep));

  byId("zoom-out").addEventListener("click", () => viewport.zoomBy(1 / config.viewport.zoomStep));

  byId("zoom-fit").addEventListener("click", () => viewport.fit());

  const outside = byId("view-outside") as HTMLInputElement;

  outside.checked = config.viewport.showOutsideFrame;

  outside.addEventListener("change", () => viewport.setShowOutside(outside.checked));

  const background = byId("view-background") as HTMLSelectElement;

  background.value = config.viewport.background;

  background.addEventListener("change", () => canvas.setAttribute("data-background", background.value));

  // ---- side panel: document (saved in the svg) ----------------------------------------------------------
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

  for (const form of [byId("group-document"), byId("group-view")]) {
    form.addEventListener("submit", (event) => event.preventDefault());
  }

  // ---- undo / redo: buttons, keys of the page, and the keys of ace (its own undo is replaced) -----------
  byId("undo").addEventListener("click", undo);

  byId("redo").addEventListener("click", redo);

  window.addEventListener("keydown", (event) => {
    const target = event.target as Element;

    // ace handles its keys itself (commands below); form fields keep their own undo of what is being typed
    if (target.closest("ace-editor, input, textarea, select") !== null) {
      return;
    }

    const mod = event.metaKey || event.ctrlKey;

    const key = event.key.toLowerCase();

    if (mod && key === "z" && !event.shiftKey) {
      event.preventDefault();

      undo();
    } else if (mod && ((key === "z" && event.shiftKey) || key === "y")) {
      event.preventDefault();

      redo();
    }
  });

  source.ready.then(({ editor }) => {
    editor.commands.addCommand({ name: "undo", bindKey: { win: "Ctrl-Z", mac: "Command-Z" }, exec: undo });

    editor.commands.addCommand({ name: "redo", bindKey: { win: "Ctrl-Shift-Z|Ctrl-Y", mac: "Command-Shift-Z|Command-Y" }, exec: redo });
  });

  // ---- start: the document comes from the link, or it is the initial icon -------------------------------
  const linked = url.read();

  applyText(linked === "" ? INITIAL : linked, "import");

  if (doc.root() === null) {
    // the link carried something which is not a document: start from the icon, the problem stays reported
    doc.setText(INITIAL, "import");
  }

  showUrl();

  viewport.fit();
});
