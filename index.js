/**
 * The editor. Only glue: it wires modules which were built and tested on their own case study pages, there are no
 * rules of editing here. Anything complicated growing in this file should become a module with its own tests.
 */
import { byTestId, startPage } from "./common.js";
import { createEditor } from "./editor.core.js";
import { mountFiles } from "./fileio.view.js";
import { compress, decompress } from "./lzstring.js";
import { mountFrame } from "./frame.controller.js";
import { mountPreviews } from "./previews.view.js";
import { mountProperties } from "./properties.panel.js";
import { mountProblems } from "./problems.view.js";
import { svgElement } from "./overlay.lib.js";
import { sanitizeSvg } from "./sanitize.lib.js";
import { filterShortcuts, renderShortcuts } from "./shortcuts.view.js";
import { createSource } from "./source.js";
import { decorateHistory, mountTools } from "./toolbar.view.js";
import "./tooltip.js";
import { screenBox } from "./transform.lib.js";
import { mountTree } from "./tree.view.js";
import { show as showToast } from "./ui/toast.js";
import { vanillaTabs } from "./ui/vanilla-tabs.js";
import { createUrlState } from "./urlstate.lib.js";
import { mountViewportPanel } from "./viewport.panel.js";
import { viewSettings } from "./workspace.js";
const WELCOME = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
  <path d="M4 20l1-5L16 4a2.8 2.8 0 0 1 4 4L9 19z"/>
  <path d="M14 6l4 4"/>
</svg>`;
/** View settings are remembered by the browser. They are not a part of the document */
const VIEW_KEY = "svg-editor-view";
/** Size of the preview is remembered in the same way */
const PREVIEW_KEY = "svg-editor-preview-size";
function readView(config) {
    try {
        return { ...viewSettings(config), ...JSON.parse(localStorage.getItem(VIEW_KEY) || "{}") };
    }
    catch {
        return viewSettings(config);
    }
}
const tell = (message, intent = "none", more = {}) => void showToast({ message, intent, position: "bottom", ...more });
startPage(null, async (config) => {
    const url = createUrlState({ ...config.url, compress, decompress });
    const canvas = byTestId("canvas");
    const text = url.read();
    // checked before: the first document is the one to which undo leads at the end
    const readable = text !== null && sanitizeSvg(text).root !== null;
    const initial = readable ? text : WELCOME;
    const editor = createEditor(canvas, config, {
        text: initial,
        settings: readView(config),
        announce: (message) => tell(message, "none", { timeout: 8000, action: { text: "Undo", onClick: () => editor.undo() } }),
        offer: (message, label, run) => tell(message, "none", { timeout: 8000, action: { text: label, onClick: run } }),
    });
    const { doc, problems, history, selection, viewport, overlay } = editor;
    if (url.broken() || (text !== null && !readable)) {
        problems.set("url", [{ severity: "error", message: "the url is damaged, the document in it can't be read" }]);
        tell("The document in the url can't be read", "danger");
    }
    // ---- source
    const source = await createSource(byTestId("source-host"), {
        theme: config.editor.theme,
        fontSize: config.editor.fontSize,
        debounceMs: config.editor.parseDebounceMs,
        onInput: (value, pasted) => {
            if (doc.setText(value, "text")) {
                history.push(value, "typing", performance.now());
                update();
            }
            else if (pasted !== null && /<svg[\s>]/i.test(pasted) && sanitizeSvg(pasted).root !== null) {
                // a whole drawing pasted next to the old one or in the middle of it: two in one file can't be read,
                // and what was wanted is clear
                source.set(pasted);
                doc.setText(pasted, "text");
                history.push(pasted, "action", performance.now());
                update();
                viewport.fit();
                tell("The pasted drawing replaced the previous one", "none", {
                    timeout: 8000,
                    action: { text: "Undo", onClick: () => editor.undo() },
                });
            }
        },
        onBlur: history.close,
    });
    // what was removed by the sanitiser should be seen in the source as removed, formatting of a clean one stays
    source.set(problems.counts().warning > 0 ? doc.text() : initial);
    problems.subscribe(() => source.mark(problems.list()));
    source.mark(problems.list());
    function showLength(next) {
        const length = location.origin.length + location.pathname.length + compress(next).length + 1;
        byTestId("url-length").textContent = `url ${length}`;
        problems.set("url", length > config.url.warnLength
            ? [
                {
                    severity: "warning",
                    message: `the url has ${length} characters, some programs for chat and mail cut such long links`,
                },
            ]
            : []);
    }
    // form for adding an icon to https://github.com/stopsopa/svg. After "#", so the drawing is not sent to the server
    const addIcon = byTestId("add-icon");
    const [addPage] = addIcon.href.split("#");
    const linkDrawing = (text) => {
        addIcon.href = `${addPage}#svg=${encodeURIComponent(text)}`;
    };
    showLength(doc.text());
    linkDrawing(doc.text());
    // the address always has what is on the screen, also before the first change. A damaged one stays: it is not lost then
    if (text === null && !url.broken()) {
        url.write(initial);
        url.flush();
    }
    // another link opened in this tab: the page is not loaded again when only the hash is different
    url.onForeign((next) => {
        if (next !== null && editor.replace(next, "url")) {
            tell("Opened from the url. The previous document is under undo", "success");
        }
        else if (url.broken() || next !== null) {
            // the current document is fine, the broken one was never shown
            problems.set("source", []);
            tell("The document in the url can't be read", "danger");
        }
        else {
            url.write(doc.text());
        }
    });
    doc.subscribe(({ origin, text: next, preview }) => {
        if (origin !== "text") {
            source.set(next);
        }
        if (!preview) {
            url.write(next);
            showLength(next);
            linkDrawing(next);
            // the step of the history is added right after everybody was told about the change
            queueMicrotask(update);
        }
    });
    // ---- panels
    const tabs = byTestId("tabs");
    vanillaTabs.autoenable();
    let hovered = null;
    mountTree(byTestId("tree"), editor, {
        onHover: (element) => {
            hovered = element;
            overlay.redraw();
        },
        onProblem: (message) => tell(message, "danger"),
    });
    // element pointed to in Layers is marked on the canvas
    overlay.layer("hint", (g) => {
        const box = hovered instanceof SVGGraphicsElement ? screenBox(hovered) : null;
        if (box) {
            g.append(svgElement("rect", {
                ...overlay.toOverlay(box),
                width: box.width,
                height: box.height,
                fill: config.overlay.colors.guide,
                "fill-opacity": 0.15,
                stroke: config.overlay.colors.guide,
                "data-testid": "layer-hover",
            }));
        }
    });
    const properties = byTestId("properties");
    mountProperties(properties, editor, config);
    const frame = mountFrame({ overlay, viewport, root: doc.root, changed: editor.changed }, { ...config.overlay, color: config.overlay.colors.guide });
    mountViewportPanel(byTestId("viewport-panel"), viewport, {
        onResizeMode: frame.set,
        root: doc.root,
        sizePresets: config.document.sizePresets,
        fitPadding: config.document.fitPadding,
        onDocument: editor.changed,
        onView: (settings) => localStorage.setItem(VIEW_KEY, JSON.stringify(settings)),
    });
    mountPreviews(byTestId("previews"), {
        doc,
        viewport,
        sizes: config.preview.sizes,
        size: Number(localStorage.getItem(PREVIEW_KEY)) || config.preview.size,
        onSize: (size) => localStorage.setItem(PREVIEW_KEY, String(size)),
    });
    mountProblems(problems, byTestId("problems"), byTestId("tab-problems"), ({ line, column }) => {
        if (line) {
            source.goTo(line, column || 1);
        }
    });
    // ---- shortcuts
    const help = byTestId("shortcuts");
    const filter = byTestId("shortcut-filter");
    const showHelp = () => {
        renderShortcuts(help, editor.shortcuts.list(), editor.contexts());
        filterShortcuts(help, editor.shortcuts.list(), filter.value);
    };
    editor.shortcuts.register([
        {
            id: "help",
            keys: ["?"],
            context: "canvas",
            action: "this list",
            run: () => vanillaTabs.activeByButtonElement(tabs, byTestId("tab-shortcuts")),
        },
    ]);
    const unknown = editor.shortcuts.unknown();
    if (unknown.length > 0) {
        problems.set("config", [
            {
                severity: "warning",
                message: `config.json: there is no shortcut ${unknown.map((id) => `"${id}"`).join(", ")}`,
            },
        ]);
    }
    filter.addEventListener("input", () => filterShortcuts(help, editor.shortcuts.list(), filter.value));
    editor.onTool(showHelp);
    canvas.addEventListener("focus", showHelp);
    showHelp();
    // ---- toolbar
    mountTools(byTestId("tools"), editor, ["select", "node", "pen", "rect", "ellipse", "line", "text"]);
    mountFiles(byTestId("files"), editor, {
        tell,
        url: () => {
            url.flush();
            return location.href;
        },
    });
    const undo = byTestId("undo");
    const redo = byTestId("redo");
    decorateHistory({ undo, redo }, editor);
    undo.addEventListener("click", editor.undo);
    redo.addEventListener("click", editor.redo);
    function update() {
        undo.disabled = !history.canUndo();
        redo.disabled = !history.canRedo();
    }
    const showZoom = () => {
        byTestId("zoom").textContent = `${Math.round(viewport.view().zoom * 100)}%`;
    };
    viewport.subscribe(showZoom);
    showZoom();
    update();
    // ---- layout
    const [sourcePanel, layersPanel] = document.querySelectorAll(".left .panel");
    byTestId("splitter").addEventListener("pointerdown", (event) => {
        const splitter = event.currentTarget;
        splitter.setPointerCapture(event.pointerId);
        const box = splitter.parentElement.getBoundingClientRect();
        const move = (e) => {
            const part = Math.min(0.9, Math.max(0.1, (e.clientY - box.y) / box.height));
            sourcePanel.style.flexGrow = String(part);
            layersPanel.style.flexGrow = String(1 - part);
        };
        splitter.addEventListener("pointermove", move);
        splitter.addEventListener("pointerup", () => splitter.removeEventListener("pointermove", move), { once: true });
    });
    const checkWidth = () => {
        document.body.classList.toggle("narrow", window.innerWidth < config.viewport.minWindowWidthPx);
    };
    window.addEventListener("resize", checkWidth);
    checkWidth();
    viewport.fit();
    selection.clear();
    editor.focus();
});
