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
 *   actions.lib        toolbar buttons made from registered actions (label, tooltip with keys, disabled state,
 *                      one-way mark and its undo message)
 *   selection.lib      select tool: click, shift + click, marquee, going inside of groups, group / ungroup,
 *                      drawing order, delete
 *   style.lib          Paint group of Properties: fill, stroke and their settings for the selected shapes,
 *                      read and written through styleprop.lib, colours picked with color.lib
 *   boolean.lib        union, intersection, difference and exclusion of the selected shapes (one-way)
 *   offset.lib         a new path parallel to the selected shape, grown or shrunk, or the outline of its stroke
 *   clipmask.lib       the topmost selected object becomes the clip or mask of the others; release brings
 *                      it back (one-way)
 *   pathops.lib        whole paths: reverse, open / close, join ends, break apart, combine, and the one-way
 *                      flatten and simplify
 *   filter.lib         effect of the one selected object: drop shadow, glow or blur with sliders; any other
 *                      filter is custom and only taken off
 *   text.lib           text tool: a box to type in attached to the text, lines, font panel; text which is
 *                      not simple stays a sealed box and can be simplified (one-way)
 *   paint.lib          the fill of the one selected shape as a linear or radial gradient: stops, direction,
 *                      a copy of a shared gradient, removal of an unused one
 *   clipboard.lib      copy / cut / paste of the selection as svg text through the clipboard events, duplicate
 *   opaque.lib         elements without a tool are sealed boxes (dashed outline, a note, a chip in Layers);
 *                      animations are paused on the canvas
 *   transform.lib      move by drag and arrows, scale and rotate by the handles of the box, flip,
 *                      transform applied into the coordinates
 *   tree.lib           Layers panel: the document as a tree, selection both ways with the canvas, reorder by
 *                      drag, rename of ids with their references, hide and lock (editor only)
 *   bezier.lib         node tool: anchors and handles of one path: the selected one, or the one clicked
 *   shapes.lib         rect / ellipse / line drawn by a drag, geometry of a shape as fields, shape -> path
 *   pen.lib            pen tool: a new path drawn point by point into the root or the entered group
 *   fileio.lib         new document, open / drop / paste of a file, download, copy SVG, copy link
 *   shortcuts.lib      the only keyboard listener and the Shortcuts tab, both from one registry;
 *                      this script only registers what its actions do
 *
 * Still to come, in the order of the plan: whole-editor flows and the README (P10)
 */
import { bindAction, createActions } from "./actions.lib.js";
import { mountBezier } from "./bezier.lib.js";
import { combineShapes, shapeOf } from "./boolean.lib.js";
import { freeId, mountClipboard } from "./clipboard.lib.js";
import { assign as assignClip, referenceOf, release as releaseClip } from "./clipmask.lib.js";
import { boot } from "./common.js";
import { precisionOf, screenMatrix } from "./coords.lib.js";
import { createDocument } from "./document.lib.js";
import { mountFileio } from "./fileio.lib.js";
import { mountFilterPanel } from "./filter.lib.js";
import { createHistory } from "./history.lib.js";
import "./modal.js";
import { allows, classify, freeze, kindOf, opaqueNote } from "./opaque.lib.js";
import { drawOutline, mountOverlay } from "./overlay.lib.js";
import { mountGradientEditor } from "./paint.lib.js";
import { breakElement, combineElements, countAnchors, flattenPath, joinEnds, reversePath, setClosed, simplifyPath } from "./pathops.lib.js";
import { mountPen } from "./pen.lib.js";
import { createProblems, mountProblemsLabel, mountProblemsList, parseXmlError } from "./problems.lib.js";
import { addOutline, offsetPath, strokeToPath } from "./offset.lib.js";
import { parseTransform } from "./geometry.lib.js";
import { describeRemoved, sanitizeSvg } from "./sanitize.lib.js";
import { mountStylePanel } from "./style.lib.js";
import { normalizeColor } from "./styleprop.lib.js";
import { classifyText, describeText, mountTextPanel, mountTextTool, simplifyText } from "./text.lib.js";
import { mountSelection } from "./selection.lib.js";
import { convertToPath, geometryBlocker, geometryNames, isShape, mountShapes, shapeToPath } from "./shapes.lib.js";
import { mountTree } from "./tree.lib.js";
import { applyToCoordinates, mountTransform } from "./transform.lib.js";
import { createShortcuts, detectPlatform, formatCombo, mountShortcuts, mountShortcutsTab } from "./shortcuts.lib.js";
import { show } from "./toast.js";
import { createUrlState, linkTooLong } from "./urlstate.lib.js";
import vanillaTabs from "./vanilla-tabs.js";
import { frameLabel, mountViewport } from "./viewport.lib.js";
// the icon from the brief of the project: what the editor shows until a document comes from the link (P4)
const INITIAL = '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="640" height="640" viewBox="0 0 640 640"><path fill="currentColor" d="M535.6 85.7c-21.9-21.9-57.3-21.9-79.2 0L432 110.1l97.9 97.9l24.4-24.4c21.9-21.9 21.9-57.3 0-79.2zm-299.2 220c-6.1 6.1-10.8 13.6-13.5 21.9l-29.6 88.8c-2.9 8.6-.6 18.1 5.8 24.6s15.9 8.7 24.6 5.8l88.8-29.6c8.2-2.7 15.7-7.4 21.9-13.5L496 241.9L398.1 144zM160 128c-53 0-96 43-96 96v256c0 53 43 96 96 96h256c53 0 96-43 96-96v-96c0-17.7-14.3-32-32-32s-32 14.3-32 32v96c0 17.7-14.3 32-32 32H160c-17.7 0-32-14.3-32-32V224c0-17.7 14.3-32 32-32h96c17.7 0 32-14.3 32-32s-14.3-32-32-32z"/></svg>';
boot("index", async (config) => {
    const byId = (id) => document.querySelector(`[data-testid="${id}"]`);
    // ---- desktop only: a note instead of a broken layout in a narrow window -------------------------------
    const narrow = window.matchMedia(`(max-width: ${config.viewport.minWindowWidthPx - 1}px)`);
    function applyNarrow() {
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
    // what currentColor looks like while editing: a setting of the view, the file keeps the keyword
    artwork.style.color = config.document.currentColorPreview;
    let mounted = null;
    const doc = createDocument(artwork, (shadow) => {
        mounted = mountViewport(canvas, shadow, config.viewport);
        return mounted.mount;
    });
    const viewport = mounted;
    const overlay = mountOverlay(canvas, config.overlay);
    overlay.layer("viewport", (group, context) => {
        const corners = viewport.frameCorners();
        const frame = viewport.frame();
        if (corners !== null && frame !== null) {
            const outline = drawOutline(group, context, corners, { color: config.overlay.colors.canvasBorder, dashed: frame.source === "content", testId: "frame" });
            outline.setAttribute("data-source", frame.source);
        }
    });
    // while the view is the fitted one it stays fitted when the canvas changes its size
    // (the window is resized, the toolbar wraps, fonts arrive): nobody chose that zoom by hand
    let fittedView = "";
    const fit = () => {
        viewport.fit();
        fittedView = JSON.stringify(viewport.view());
    };
    new ResizeObserver(() => {
        if (fittedView !== "" && fittedView === JSON.stringify(viewport.view())) {
            fit();
        }
    }).observe(canvas);
    viewport.subscribe(() => {
        overlay.redraw();
        const zoom = viewport.view().zoom;
        byId("zoom-value").textContent = `${Math.round(zoom * 100)}%`;
        canvas.setAttribute("data-zoom", String(zoom));
    });
    // ---- problems ----------------------------------------------------------------------------------------
    const problems = createProblems();
    const source = document.getElementById("source");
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
        ready.editor.getSession().setAnnotations(problems
            .list()
            .filter((problem) => problem.line !== undefined)
            .map((problem) => ({ row: problem.line - 1, column: (problem.column || 1) - 1, text: problem.message, type: problem.severity })));
    });
    // ---- document <-> source text ------------------------------------------------------------------------
    const fields = {
        viewBox: byId("doc-viewbox"),
        width: byId("doc-width"),
        height: byId("doc-height"),
    };
    const shortcuts = createShortcuts({ bindings: config.shortcuts, platform: detectPlatform(navigator.platform) });
    // ---- history and link -------------------------------------------------------------------------------
    const history = createHistory(config.history);
    // keys shown in tooltips come from the registry of shortcuts, created further down with the keyboard
    const actions = createActions({
        keysOf: (id) => shortcuts
            .list()
            .filter((entry) => entry.id === id)
            .flatMap((entry) => entry.combos.map((combo) => formatCombo(combo, shortcuts.platform))),
        notify: (notice) => {
            show({ message: notice.message, intent: "success", key: "one-way", action: { text: "Undo", onClick: () => actions.run("undo") } });
        },
        confirm: (action) => !config.actions.confirmOneWay || window.confirm(`${action.label}: ${action.oneWay ? action.oneWay.loses : ""}. Continue?`),
    });
    const lz = globalThis.LZString;
    const url = createUrlState({ param: config.url.param, codec: { compress: lz.compressToEncodedURIComponent, decompress: lz.decompressFromEncodedURIComponent } });
    let urlTimer = 0;
    function showUrl() {
        const total = window.location.href.length;
        byId("url-length").textContent = String(total);
        problems.set("url", linkTooLong(total, config.url.warnLength)
            ? [{ severity: "warning", message: `the link is ${total} characters long, more than ${config.url.warnLength}: it may stop opening` }]
            : []);
    }
    function showHistory() {
        actions.refresh();
        canvas.setAttribute("data-history", `${history.position()}/${history.size()}`);
    }
    /**
     * One undo / redo for the whole editor: the snapshot goes through the document like any other text,
     * so it is morphed into the live tree and shown in the source pane. It is never recorded again.
     */
    function travel(text) {
        if (text !== null) {
            doc.setText(text, "history");
            problems.set("xml", []);
        }
        showHistory();
    }
    // while a path is being drawn, undo takes its last anchor back: the path is not in history yet
    const undo = () => {
        if (!pen.removeLast()) {
            travel(history.undo());
        }
    };
    const redo = () => travel(history.redo());
    let tool = "select";
    // what the draw tool draws
    let drawKind = "pen";
    /**
     * The class of an element: known (a tool edits it), opaque (a sealed box) or a definition.
     * A text is known only while it is simple: plain characters in lines.
     */
    const classOf = (element) => {
        if (element.localName === "text") {
            return classifyText(describeText(element)) === "simple" ? "known" : "opaque";
        }
        return classify(element.localName);
    };
    // ---- select tool: whole objects ------------------------------------------------------------------------
    const selection = mountSelection(canvas, overlay, {
        root: doc.root,
        shadow: doc.shadow,
        commit: () => doc.commit("canvas"),
        enabled: () => tool === "select",
        clickTolerancePx: config.pointer.clickTolerancePx,
        doubleClickMs: config.pointer.doubleClickMs,
        colors: config.overlay.colors,
        testId: "selection",
        onChange: () => showSelection(),
        // double click on a path: its anchors
        onOpen: (element) => {
            if (element instanceof SVGPathElement) {
                setTool("node");
            }
            else if (element.localName === "text" && classOf(element) === "known") {
                // a simple text: its characters
                setDraw("text");
                typing.edit(element);
            }
        },
        locked: (element) => layers !== null && layers.isLocked(element),
        sealed: (element) => classOf(element) === "opaque",
        // a press on a handle of the box belongs to the transform
        yields: (event) => box !== null && box.grabs({ x: event.clientX, y: event.clientY }),
    });
    // ---- transform: the box around the selection, moving, scaling, rotating ------------------------------
    let box = null;
    box = mountTransform(canvas, overlay, {
        selected: () => selection.selected(),
        select: (elements) => selection.select(elements),
        pick: (client) => selection.pickAt(client),
        corners: (element) => selection.corners(element),
        commit: () => doc.commit("canvas"),
        enabled: () => tool === "select",
        clickTolerancePx: config.pointer.clickTolerancePx,
        hitTolerancePx: config.overlay.hitTolerancePx,
        snapAngleDeg: config.snap.angleDeg,
        precision: config.precision,
        testId: "box",
    });
    const transform = box;
    // ---- Layers panel ------------------------------------------------------------------------------------
    let hovered = null;
    let layers = null;
    layers = mountTree(byId("layers"), {
        root: doc.root,
        shadow: doc.shadow,
        commit: () => doc.commit("canvas"),
        selected: () => selection.selected(),
        // picking a row is working with whole objects
        select: (elements) => {
            if (tool !== "select") {
                setTool("select");
            }
            selection.reveal(elements);
        },
        order: config.tree.order === "fileOrder" ? "fileOrder" : "topFirst",
        onHover: (element) => {
            hovered = element;
            overlay.redraw();
        },
        onRefuse: (reason) => {
            show({ message: `Not done: ${reason}`, intent: "warning", key: "refused" });
        },
        testId: "layers",
        kinds: { names: ["shapes", "text", "opaque"], of: (tag) => kindOf(tag), sealed: (element) => classOf(element) === "opaque" },
    });
    // the row under the mouse is marked on the canvas
    overlay.layer("guides", (group, context) => {
        if (hovered !== null && hovered.isConnected) {
            const corners = selection.corners(hovered);
            if (corners.length > 0) {
                drawOutline(group, context, corners, { color: config.overlay.colors.guide, dashed: true, testId: "layers-hover" });
            }
        }
    });
    // ---- paint of the selected shapes ---------------------------------------------------------------------
    const paint = mountStylePanel(byId("paint"), {
        selected: () => (tool === "select" ? selection.selected() : []),
        commit: () => doc.commit("canvas"),
        // an element without a tool is sealed: no paint is written onto it
        paintable: (element) => allows(classOf(element), "paint"),
        label: (element) => `<${element.localName}${element.id === "" ? "" : `#${element.id}`}>`,
        root: doc.root,
        options: { widths: config.stroke.widths, widthStep: config.stroke.widthStep, dashPresets: config.stroke.dashPresets, palette: config.color.palette },
        onWarning: (text) => {
            show({ message: `Not done: ${text}`, intent: "warning", key: "refused" });
        },
        testId: "paint",
    });
    // the one selected shape which can be painted, or null
    const paintTarget = () => {
        const selected = tool === "select" ? selection.selected() : [];
        return selected.length === 1 && allows(classOf(selected[0]), "paint") ? selected[0] : null;
    };
    const gradient = mountGradientEditor(byId("gradient"), {
        target: paintTarget,
        property: "fill",
        root: doc.root,
        commit: () => doc.commit("canvas"),
        normalize: normalizeColor,
        onRefuse: (reason) => {
            show({ message: `Not done: ${reason}`, intent: "warning", key: "refused" });
        },
        testId: "gradient",
    });
    // an effect goes onto anything which is drawn, also onto a sealed element: it is set from the outside
    const effectTarget = () => {
        const selected = tool === "select" ? selection.selected() : [];
        return selected.length === 1 && classOf(selected[0]) !== "definition" ? selected[0] : null;
    };
    const effect = mountFilterPanel(byId("effect"), {
        target: effectTarget,
        root: doc.root,
        commit: () => doc.commit("canvas"),
        defaults: config.filter,
        normalize: normalizeColor,
        onRefuse: (reason) => {
            show({ message: `Not done: ${reason}`, intent: "warning", key: "refused" });
        },
        testId: "effect",
    });
    // ---- geometry of the one selected shape, as fields -----------------------------------------------------
    let shown = null;
    /**
     * Fields for x / y / width... of a basic shape. They are built once per shape and only refreshed after
     * that, so that typing into one is not interrupted by the document changing under it.
     */
    function showShape(element) {
        const box = byId("shape-fields");
        box.toggleAttribute("hidden", element === null);
        if (element === null) {
            shown = null;
            box.replaceChildren();
            return;
        }
        const names = geometryNames[element.localName];
        if (shown !== element) {
            shown = element;
            box.replaceChildren(...names.map((name) => {
                const input = document.createElement("input");
                input.type = "text";
                input.id = `shape-${name}`;
                input.placeholder = " ";
                input.setAttribute("data-testid", `shape-${name}`);
                const label = document.createElement("label");
                label.htmlFor = input.id;
                label.textContent = name;
                const error = document.createElement("div");
                error.className = "error";
                const wrapper = document.createElement("div");
                wrapper.className = "input-wrapper";
                wrapper.append(input, label, error);
                input.addEventListener("change", () => {
                    const reason = geometryBlocker(element.localName, name, input.value);
                    wrapper.toggleAttribute("data-error", reason !== "");
                    error.textContent = reason;
                    if (reason === "") {
                        if (input.value.trim() === "") {
                            element.removeAttribute(name);
                        }
                        else {
                            element.setAttribute(name, input.value.trim());
                        }
                        doc.commit("canvas");
                    }
                });
                return wrapper;
            }));
        }
        for (const name of names) {
            const input = box.querySelector(`[data-testid="shape-${name}"]`);
            if (document.activeElement !== input) {
                input.value = element.getAttribute(name) || "";
            }
        }
    }
    function showSelection() {
        const selected = selection.selected();
        const scope = selection.scope();
        const label = (element) => element.getAttribute("id") || `<${element.localName}>`;
        const level = scope === null || scope === doc.root() ? "" : ` · inside of ${label(scope)}`;
        canvas.setAttribute("data-selection", selected.map(label).join(" "));
        if (layers !== null) {
            layers.render();
        }
        showShape(selected.length === 1 && isShape(selected[0].localName) ? selected[0] : null);
        paint.render();
        showText();
        byId("group-gradient").toggleAttribute("hidden", paintTarget() === null);
        gradient.render();
        byId("group-effect").toggleAttribute("hidden", effectTarget() === null);
        effect.render();
        // an element without a tool: said, so that missing controls are not a riddle
        const sealed = selected.length === 1 && classOf(selected[0]) === "opaque";
        byId("selection-note").toggleAttribute("hidden", !sealed);
        byId("selection-note").textContent = sealed ? opaqueNote(selected[0].localName) : "";
        byId("selection-status").textContent = selected.length === 0 ? `Nothing selected${level}. Click an object, or drag a rectangle.` : `${selected.map(label).join(", ")}${level}`;
        actions.refresh();
    }
    // ---- pen tool: a new path, drawn into the level the selection works on ----------------------------------
    const pen = mountPen(canvas, overlay, {
        parent: () => selection.scope(),
        // paint of a new object comes from the config
        create: () => {
            const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
            path.setAttribute("fill", config.color.defaultFill);
            path.setAttribute("stroke", config.color.defaultStroke);
            path.setAttribute("stroke-width", String(config.stroke.defaultWidth));
            path.setAttribute("stroke-linecap", config.stroke.defaultLinecap);
            path.setAttribute("stroke-linejoin", config.stroke.defaultLinejoin);
            return path;
        },
        commit: () => doc.commit("canvas"),
        enabled: () => tool === "draw" && drawKind === "pen",
        clickTolerancePx: config.pointer.clickTolerancePx,
        hitTolerancePx: config.overlay.hitTolerancePx,
        snapAngleDeg: config.snap.angleDeg,
        precision: config.precision,
        testId: "pen",
        onChange: () => showNode(),
        // the new path is what the user works with next
        onFinish: (path) => selection.reveal([path]),
    });
    // ---- shape tools: rect, ellipse, line by a drag ----------------------------------------------------------
    const newElement = (tag) => {
        const element = document.createElementNS("http://www.w3.org/2000/svg", tag);
        element.setAttribute("fill", config.color.defaultFill);
        element.setAttribute("stroke", config.color.defaultStroke);
        element.setAttribute("stroke-width", String(config.stroke.defaultWidth));
        return element;
    };
    const shapes = mountShapes(canvas, {
        kind: () => (drawKind === "pen" || drawKind === "text" ? "rect" : drawKind),
        parent: () => selection.scope(),
        create: newElement,
        commit: () => doc.commit("canvas"),
        enabled: () => tool === "draw" && drawKind !== "pen" && drawKind !== "text",
        clickTolerancePx: config.pointer.clickTolerancePx,
        snapAngleDeg: config.snap.angleDeg,
        precision: config.precision,
        onFinish: (element) => selection.reveal([element]),
    });
    // ---- text tool: a box to type in, attached to the text ---------------------------------------------------
    const typing = mountTextTool(canvas, {
        parent: () => selection.scope(),
        // font and paint of a new text come from the config
        create: () => {
            const element = document.createElementNS("http://www.w3.org/2000/svg", "text");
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
        commit: () => doc.commit("canvas"),
        enabled: () => tool === "draw" && drawKind === "text",
        lineHeight: config.text.lineHeight,
        precision: config.precision,
        onRefuse: (reason) => {
            show({ message: `Not done: ${reason}`, intent: "warning", key: "refused" });
        },
        onChange: () => showText(),
        testId: "text",
    });
    // the simple text the font panel works on: the one being typed, or the one selected
    const textTarget = () => {
        const selected = selection.selected();
        const element = typing.editing() || (selected.length === 1 ? selected[0] : null);
        return element !== null && element.localName === "text" && classOf(element) === "known" ? element : null;
    };
    const textPanel = mountTextPanel(byId("text-panel"), {
        target: textTarget,
        commit: () => doc.commit("canvas"),
        fonts: config.text.fonts,
        sizes: config.text.sizes,
        testId: "text",
    });
    function showText() {
        const editing = typing.editing();
        canvas.setAttribute("data-typing", editing === null ? "" : editing.getAttribute("id") || "text");
        // while typing a new text it becomes what is selected: the panels follow it
        byId("group-text").toggleAttribute("hidden", !(tool === "draw" && drawKind === "text") && textTarget() === null);
        textPanel.render();
    }
    function setDraw(kind) {
        // another thing to draw: the path being drawn with the pen is kept
        if (drawKind === "pen" && kind !== "pen") {
            pen.finish();
        }
        if (drawKind === "text" && kind !== "text") {
            typing.finish();
        }
        drawKind = kind;
        setTool("draw");
    }
    // ---- node tool: one path of the document is edited with its anchors and handles ------------------------
    let editing = null;
    const nodeTypes = ["symmetric", "smooth", "corner"];
    function showNode() {
        canvas.setAttribute("data-tool", tool);
        byId("group-node").toggleAttribute("hidden", tool !== "node");
        byId("group-selection").toggleAttribute("hidden", tool !== "select");
        byId("group-paint").toggleAttribute("hidden", tool !== "select");
        for (const name of ["select", "node"]) {
            byId(`tool-${name}`).classList.toggle("secondary", tool !== name);
        }
        showText();
        for (const kind of ["pen", "rect", "ellipse", "line", "text"]) {
            byId(`tool-${kind}`).classList.toggle("secondary", tool !== "draw" || drawKind !== kind);
        }
        canvas.setAttribute("data-draw", tool === "draw" ? drawKind : "");
        byId("group-pen").toggleAttribute("hidden", tool !== "draw" || drawKind !== "pen");
        const drawn = pen.state().anchors.length;
        canvas.setAttribute("data-pen", String(drawn));
        byId("pen-status").textContent = drawn === 0 ? "Nothing is being drawn. Click on the canvas to start." : `Drawing: ${drawn} ${drawn === 1 ? "anchor" : "anchors"}.`;
        if (editing === null) {
            canvas.removeAttribute("data-editing");
            canvas.setAttribute("data-anchors", "0");
            byId("node-status").textContent = "Click a path on the canvas to edit its anchors.";
        }
        else {
            const controller = editing.controller;
            const count = controller.model().subpaths.reduce((sum, subpath) => sum + subpath.anchors.length, 0);
            const type = controller.selectedType();
            canvas.setAttribute("data-editing", editing.path.getAttribute("id") || "path");
            canvas.setAttribute("data-selected", String(controller.selected().length));
            canvas.setAttribute("data-anchors", String(count));
            byId("node-status").textContent = `${count} anchors · selected: ${controller.selected().length}${type === null ? "" : ` · type: ${type}`}`;
            for (const name of nodeTypes) {
                byId(`node-${name}`).classList.toggle("secondary", type !== name);
            }
        }
        actions.refresh();
    }
    function stopEditing() {
        if (editing !== null) {
            editing.controller.destroy();
            editing = null;
            overlay.redraw();
        }
    }
    function edit(path) {
        stopEditing();
        try {
            const controller = mountBezier(canvas, path, overlay, {
                tolerance: config.nodeType,
                precision: config.precision,
                hitTolerancePx: config.overlay.hitTolerancePx,
                clickTolerancePx: config.pointer.clickTolerancePx,
                doubleClickMs: config.pointer.doubleClickMs,
                snapAngleDeg: config.snap.angleDeg,
                nudge: config.nudge,
                testId: "node",
                // the text and the history follow when a gesture ends: a whole drag is one step
                onChange: (_d, _changes, phase) => {
                    if (phase === "end") {
                        doc.commit("canvas");
                    }
                },
                onSelect: showNode,
            });
            editing = { path, controller };
            problems.set("path", []);
        }
        catch (error) {
            problems.set("path", [{ severity: "warning", message: `this path cannot be edited with the node tool: ${error.message}` }]);
        }
        showNode();
    }
    function paths() {
        const root = doc.root();
        return root === null ? [] : [...root.querySelectorAll("path")];
    }
    function setTool(next) {
        // leaving the pen in the middle keeps what was drawn: nothing is silently lost
        if (tool === "draw" && next !== "draw") {
            pen.finish();
            typing.finish();
        }
        tool = next;
        if (tool === "node") {
            const all = paths();
            const selected = selection.selected();
            if (selected.length === 1 && selected[0] instanceof SVGPathElement) {
                edit(selected[0]);
            }
            else if (editing === null && all.length === 1) {
                // nothing to choose from: the only path is the one meant
                edit(all[0]);
            }
        }
        else {
            stopEditing();
        }
        showNode();
        keys.refresh();
    }
    /**
     * The document changed: the edited path may be gone, or its data may have been changed by somebody else
     * (typing in the source, undo). Changes made by the node tool itself need nothing.
     */
    function followDocument(origin) {
        // the document was changed by somebody else while a path was being drawn: the unfinished path
        // is not part of it, drawing starts again
        if (origin !== "canvas") {
            pen.cancel();
            typing.cancel();
        }
        selection.sync();
        // rows of Layers, fields of the selected shape, the box
        showSelection();
        if (editing === null) {
            return;
        }
        const root = doc.root();
        if (root === null || !root.contains(editing.path)) {
            stopEditing();
        }
        else if (origin !== "canvas") {
            try {
                editing.controller.refresh();
                problems.set("path", []);
            }
            catch (error) {
                problems.set("path", [{ severity: "warning", message: `this path cannot be edited with the node tool: ${error.message}` }]);
                stopEditing();
            }
        }
        showNode();
    }
    // node tool: a press on another path starts editing that one (unless it grabs a mark of the edited one)
    canvas.addEventListener("pointerdown", (event) => {
        if (tool !== "node" || event.button !== 0) {
            return;
        }
        if (editing !== null && editing.controller.hits({ x: event.clientX, y: event.clientY })) {
            return;
        }
        const root = doc.root();
        const hit = doc
            .shadow()
            .elementsFromPoint(event.clientX, event.clientY)
            .find((element) => element instanceof SVGPathElement && root !== null && root.contains(element));
        if (hit !== undefined && (editing === null || editing.path !== hit)) {
            edit(hit);
        }
    });
    doc.subscribe((change) => {
        // echo guard: what was typed is not written back over the typing
        if (change.origin !== "text") {
            source.value = change.text;
        }
        // what makes a step: a canvas / panel edit is one, a burst of typing is one, an opened file is one.
        // The document the page starts with and time travel are not
        if (change.origin === "text") {
            history.record(change.text, { group: "typing", time: performance.now() });
        }
        else if (change.origin === "canvas" || change.origin === "import") {
            history.record(change.text);
        }
        else if (change.origin !== "history") {
            history.reset(change.text);
        }
        showHistory();
        window.clearTimeout(urlTimer);
        urlTimer = window.setTimeout(() => {
            url.write(change.text);
            showUrl();
            canvas.setAttribute("data-url-written", String(Number(canvas.getAttribute("data-url-written") || "0") + 1));
        }, config.url.debounceMs);
        problems.set("sanitiser", describeRemoved(change.removed).map((message) => ({ severity: "warning", message })));
        viewport.refresh();
        // animations are held still while editing (view only, the file keeps them)
        freeze(doc.shadow());
        followDocument(change.origin);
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
    function applyText(text, origin) {
        const result = doc.setText(text, origin);
        problems.set("xml", result.ok ? [] : [{ severity: "error", ...parseXmlError(result.error || "") }]);
        canvas.setAttribute("data-applied", String(Number(canvas.getAttribute("data-applied") || "0") + 1));
    }
    let timer = 0;
    source.addEventListener("input", () => {
        window.clearTimeout(timer);
        timer = window.setTimeout(() => applyText(source.value, "text"), config.editor.parseDebounceMs);
    });
    // ---- side panel: view (editor only) -----------------------------------------------------------------
    const outside = byId("view-outside");
    outside.checked = config.viewport.showOutsideFrame;
    outside.addEventListener("change", () => viewport.setShowOutside(outside.checked));
    const background = byId("view-background");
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
            }
            else {
                root.setAttribute(name, input.value.trim());
            }
            doc.commit("canvas");
        });
    }
    for (const form of [byId("group-document"), byId("group-view")]) {
        form.addEventListener("submit", (event) => event.preventDefault());
    }
    // ---- keys: the one registry of shortcuts (keyboard and the Shortcuts tab come from the same list) -----
    shortcuts.register("undo", undo);
    shortcuts.register("redo", redo);
    shortcuts.register("showShortcuts", () => {
        vanillaTabs.activeByIndex(byId("side-tabs"), 1);
    });
    shortcuts.register("fitView", () => fit());
    shortcuts.register("zoomWheel");
    shortcuts.register("panWheel");
    // clicking the canvas gives it the focus: its shortcuts work only then
    canvas.addEventListener("pointerdown", () => {
        // the text tool has just opened its box for this press: the keyboard belongs to the box
        if (typing.editing() === null) {
            canvas.focus();
        }
    });
    // ---- toolbar: buttons of registered actions -----------------------------------------------------------
    actions.register({ id: "undo", label: "undo", describe: "Undo the last change", shortcut: "undo", run: undo, enabled: () => history.canUndo() });
    actions.register({ id: "redo", label: "redo", describe: "Redo the undone change", shortcut: "redo", run: redo, enabled: () => history.canRedo() });
    actions.register({ id: "zoom-out", label: "−", describe: "Zoom out. View only, not part of the SVG", run: () => viewport.zoomBy(1 / config.viewport.zoomStep) });
    actions.register({ id: "zoom-in", label: "+", describe: "Zoom in. View only, not part of the SVG", run: () => viewport.zoomBy(config.viewport.zoomStep) });
    actions.register({ id: "zoom-fit", label: "fit", describe: "Fit the drawing to the view. View only, not part of the SVG", shortcut: "fitView", run: () => fit() });
    // ---- files: every way in goes through the document (sanitised, one step of history) -------------------
    const files = mountFileio({
        load: (text) => {
            const result = doc.setText(text, "import");
            if (result.ok) {
                // the text in the source pane was replaced: an error reported for the old text is gone with it
                problems.set("xml", []);
                fit();
            }
            return { ok: result.ok, error: result.error };
        },
        text: () => doc.text(),
        isEmpty: () => {
            const root = doc.root();
            return root === null || root.childElementCount === 0;
        },
        name: () => {
            const root = doc.root();
            const title = root === null ? null : root.querySelector(":scope > title");
            return { id: root === null ? null : root.getAttribute("id"), title: title === null ? null : title.textContent };
        },
        link: () => {
            // the link in the address bar is written a moment after a change: make it current first
            window.clearTimeout(urlTimer);
            url.write(doc.text());
            showUrl();
            return window.location.href;
        },
        notify: (message, intent, canUndo) => {
            show({ message, intent, action: canUndo ? { text: "Undo", onClick: () => actions.run("undo") } : undefined });
        },
        dropTarget: document.body,
        options: { ...config.fileio, sizePresets: config.document.sizePresets, newSize: config.document.newSize, warnLength: config.url.warnLength },
        testId: "file",
    });
    actions.register({ id: "file-new", label: "new", describe: "New empty document. The current one is replaced, undo brings it back", run: () => files.newDocument() });
    actions.register({ id: "file-open", label: "open", describe: "Open an SVG file. A file can also be dropped anywhere on the page", run: () => files.openPicker() });
    actions.register({
        id: "file-download",
        label: "download",
        describe: "Save the SVG as a file: exactly the text of the source pane",
        run: () => {
            byId("file-download").setAttribute("data-name", files.download());
        },
    });
    actions.register({
        id: "file-copy-svg",
        label: "copy SVG",
        describe: "Copy the SVG text to the clipboard",
        run: () => {
            files.copySvg();
        },
    });
    actions.register({
        id: "file-copy-link",
        label: "copy link",
        describe: "Copy the link which opens this document. History is not in the link",
        run: () => {
            files.copyLink();
        },
    });
    // ---- tools and the anchors of the edited path -----------------------------------------------------------
    actions.register({ id: "tool-select", label: "select", describe: "Select tool: whole objects", shortcut: "toolSelect", run: () => setTool("select") });
    actions.register({ id: "tool-node", label: "node", describe: "Node tool: anchors and handles of a path", shortcut: "toolNode", run: () => setTool("node") });
    actions.register({ id: "tool-pen", label: "pen", describe: "Pen tool: draw a new path point by point", shortcut: "toolPen", run: () => setDraw("pen") });
    shortcuts.register("toolPen", () => setDraw("pen"));
    for (const [kind, shortcut] of Object.entries({ rect: "toolRect", ellipse: "toolEllipse", line: "toolLine" })) {
        actions.register({ id: `tool-${kind}`, label: kind, describe: `Draw ${kind === "ellipse" ? "an ellipse" : `a ${kind}`} by dragging`, shortcut, run: () => setDraw(kind) });
        shortcuts.register(shortcut, () => setDraw(kind));
    }
    shortcuts.register("drawCentre");
    actions.register({ id: "tool-text", label: "text", describe: "Text tool: click to place a text and type", shortcut: "toolText", run: () => setDraw("text") });
    shortcuts.register("toolText", () => setDraw("text"));
    shortcuts.register("textFinish", () => typing.finish());
    shortcuts.register("textCancel", () => typing.cancel());
    shortcuts.register("textNewLine");
    shortcuts.register("penFinish", () => pen.finish());
    shortcuts.register("penBackspace", () => pen.removeLast());
    for (const gesture of ["penCorner", "penCurve", "penClose", "drawConstrain"]) {
        shortcuts.register(gesture);
    }
    const anchorsSelected = () => editing !== null && editing.controller.selected().length > 0;
    for (const name of nodeTypes) {
        const id = `node${name[0].toUpperCase()}${name.slice(1)}`;
        const run = () => {
            if (anchorsSelected()) {
                editing.controller.setType(name);
            }
            return anchorsSelected();
        };
        actions.register({ id: `node-${name}`, label: name, describe: `Make the selected anchors ${name}`, shortcut: id, enabled: anchorsSelected, run });
        shortcuts.register(id, run);
    }
    const deleteNode = () => {
        if (editing === null || (editing.controller.selected().length === 0 && editing.controller.selectedHandle() === null)) {
            return false;
        }
        editing.controller.deleteSelected();
        return true;
    };
    actions.register({
        id: "node-delete",
        label: "delete anchor",
        describe: "Delete the selected anchors, or the selected handle",
        shortcut: "deleteNode",
        enabled: () => editing !== null && (editing.controller.selected().length > 0 || editing.controller.selectedHandle() !== null),
        run: deleteNode,
    });
    shortcuts.register("deleteNode", deleteNode);
    shortcuts.register("selectAllNodes", () => {
        if (editing === null) {
            return false;
        }
        editing.controller.select(editing.controller.model().subpaths.flatMap((subpath, s) => subpath.anchors.map((_anchor, a) => ({ subpath: s, anchor: a }))));
        return true;
    });
    const directions = { Left: [-1, 0], Right: [1, 0], Up: [0, -1], Down: [0, 1] };
    for (const [name, [dx, dy]] of Object.entries(directions)) {
        for (const [prefix, step] of [
            ["nudge", config.nudge.small],
            ["nudgeBig", config.nudge.big],
        ]) {
            shortcuts.register(`${prefix}${name}`, () => {
                // whole objects with the select tool, anchors with the node tool
                if (tool === "select") {
                    return transform.nudge(dx * step, dy * step);
                }
                if (!anchorsSelected()) {
                    return false;
                }
                editing.controller.nudge(dx * step, dy * step);
                return true;
            });
        }
    }
    shortcuts.register("toolSelect", () => setTool("select"));
    shortcuts.register("toolNode", () => setTool("node"));
    // ---- whole objects: actions of the selection -----------------------------------------------------------
    const refused = (reason) => {
        if (reason !== "") {
            show({ message: `Not done: ${reason}`, intent: "warning", key: "refused" });
        }
        return reason === "";
    };
    const someSelected = () => tool === "select" && selection.selected().length > 0;
    actions.register({ id: "sel-group", label: "group", describe: "Wrap the selected objects in a group", shortcut: "group", enabled: someSelected, run: () => refused(selection.group()) });
    actions.register({
        id: "sel-ungroup",
        label: "ungroup",
        describe: "Dissolve the selected groups",
        shortcut: "ungroup",
        enabled: () => someSelected() && selection.selected().every((element) => element.localName === "g"),
        oneWay: { loses: "the group itself with its id and class. Its transform and paint are written onto each child", done: "Group dissolved" },
        run: () => refused(selection.ungroup()),
    });
    actions.register({ id: "sel-forward", label: "forward", describe: "Bring forward: one step up in drawing order", shortcut: "bringForward", enabled: someSelected, run: () => refused(selection.bringForward()) });
    actions.register({ id: "sel-backward", label: "backward", describe: "Send backward: one step down in drawing order", shortcut: "sendBackward", enabled: someSelected, run: () => refused(selection.sendBackward()) });
    const shapesSelected = () => someSelected() && selection.selected().every((element) => isShape(element.localName));
    /**
     * Shape -> path for everything selected, or for nothing: each one is tried on a copy first.
     */
    const toPath = () => {
        const decimalsOf = (element) => {
            const matrix = screenMatrix(element);
            return matrix === null ? config.precision.max : precisionOf(matrix, config.precision);
        };
        const selected = selection.selected();
        for (const element of selected) {
            const probe = convertToPath(element.cloneNode(true), decimalsOf(element));
            if (typeof probe === "string") {
                return `${element.getAttribute("id") || element.localName}: ${probe}`;
            }
        }
        const paths = selected.map((element) => convertToPath(element, decimalsOf(element)));
        selection.select(paths);
        doc.commit("canvas");
        return "";
    };
    actions.register({
        id: "sel-to-path",
        label: "to path",
        describe: "Convert the selected shapes to paths with the same outline",
        enabled: shapesSelected,
        oneWay: { loses: "it is no longer a shape: no width, height, radius or points to edit, only anchors", done: "Shape converted to path" },
        run: () => refused(toPath()),
    });
    actions.register({ id: "sel-flip-h", label: "flip ↔", describe: "Flip horizontally, around the middle of the selection", enabled: someSelected, run: () => transform.flip("horizontal") });
    actions.register({ id: "sel-flip-v", label: "flip ↕", describe: "Flip vertically, around the middle of the selection", enabled: someSelected, run: () => transform.flip("vertical") });
    /**
     * Transform -> coordinates for everything selected, or for nothing: each one is tried on a copy first.
     */
    const applyTransform = () => {
        const decimalsOf = (element) => {
            const matrix = element.parentElement === null ? null : screenMatrix(element.parentElement);
            return matrix === null ? config.precision.max : precisionOf(matrix, config.precision);
        };
        const selected = selection.selected();
        for (const element of selected) {
            const reason = applyToCoordinates(element.cloneNode(true), decimalsOf(element));
            if (reason !== "") {
                return `${element.getAttribute("id") || element.localName}: ${reason}`;
            }
        }
        for (const element of selected) {
            applyToCoordinates(element, decimalsOf(element));
        }
        doc.commit("canvas");
        return "";
    };
    actions.register({
        id: "sel-apply",
        label: "apply transform",
        describe: "Write the transform of the selected objects into their coordinates",
        enabled: () => someSelected() && selection.selected().every((element) => (element.getAttribute("transform") || "").trim() !== ""),
        oneWay: { loses: "the transform attribute and the original numbers of the object", done: "Transform applied into coordinates" },
        run: () => refused(applyTransform()),
    });
    actions.register({
        id: "sel-simplify",
        label: "simplify text",
        describe: "Make this text plain characters in one line, so that the text tool can edit it",
        enabled: () => someSelected() && selection.selected().every((element) => element.localName === "text" && classOf(element) === "opaque"),
        oneWay: { loses: "letters placed one by one, text on a curve and pieces with their own style: only the characters stay", done: "Text simplified" },
        run: () => {
            for (const element of selection.selected()) {
                const reason = simplifyText(element);
                if (reason !== "") {
                    return refused(reason);
                }
            }
            doc.commit("canvas");
            return true;
        },
    });
    // ---- whole paths ---------------------------------------------------------------------------------------
    const pathsSelected = () => someSelected() && selection.selected().every((element) => element.localName === "path");
    const decimalsFor = (element) => {
        const matrix = screenMatrix(element);
        return matrix === null ? config.precision.max : precisionOf(matrix, config.precision);
    };
    /**
     * Runs an operation on the path data of every selected path. All of them are tried first: either all
     * change or none. Returns "" or the reason.
     */
    const onPaths = (operation) => {
        const selected = selection.selected();
        const results = [];
        for (const path of selected) {
            try {
                results.push(operation(path.getAttribute("d") || "", decimalsFor(path)));
            }
            catch (error) {
                return `${path.getAttribute("id") || "path"}: ${error.message}`;
            }
        }
        if (results.every((d, index) => d === selected[index].getAttribute("d"))) {
            return "nothing to change";
        }
        for (const [index, path] of selected.entries()) {
            path.setAttribute("d", results[index]);
        }
        doc.commit("canvas");
        return "";
    };
    actions.register({ id: "path-reverse", label: "reverse", describe: "Reverse the direction of the selected paths", enabled: pathsSelected, run: () => refused(onPaths((d, decimals) => reversePath(d, decimals))) });
    actions.register({ id: "path-close", label: "close", describe: "Close the open subpaths of the selected paths", enabled: pathsSelected, run: () => refused(onPaths((d, decimals) => setClosed(d, true, decimals))) });
    actions.register({ id: "path-open", label: "open", describe: "Open the closed subpaths: the closing line stays as a line", enabled: pathsSelected, run: () => refused(onPaths((d, decimals) => setClosed(d, false, decimals))) });
    actions.register({
        id: "path-join",
        label: "join ends",
        describe: "Join open ends of a path which lie on each other",
        enabled: pathsSelected,
        run: () => refused(onPaths((d, decimals) => joinEnds(d, config.snap.distancePx / (viewport.view().zoom || 1), decimals).d)),
    });
    actions.register({
        id: "path-break",
        label: "break apart",
        describe: "Every subpath becomes a path of its own. A subpath which was a hole becomes a shape on top",
        enabled: pathsSelected,
        run: () => {
            const root = doc.root();
            const taken = root === null ? [] : [root, ...root.querySelectorAll("[id]")].map((element) => element.getAttribute("id") || "");
            const made = [];
            for (const path of selection.selected()) {
                const result = breakElement(path, decimalsFor(path), (id) => {
                    const free = freeId(id, taken);
                    taken.push(free);
                    return free;
                });
                if (typeof result === "string") {
                    // what was broken before this one stays broken: said, and committed below
                    refused(`${path.getAttribute("id") || "path"}: ${result}`);
                    made.push(path);
                }
                else {
                    made.push(...result);
                }
            }
            if (made.length === selection.selected().length) {
                return false;
            }
            selection.select(made);
            doc.commit("canvas");
            return true;
        },
    });
    actions.register({
        id: "path-combine",
        label: "combine",
        describe: "Make one path of the selected paths: each becomes a subpath, the paint of the topmost stays",
        enabled: () => pathsSelected() && selection.selected().length > 1,
        run: () => {
            const result = combineElements(selection.selected());
            if (typeof result === "string") {
                return refused(result);
            }
            selection.select([result]);
            doc.commit("canvas");
            return true;
        },
    });
    const anchorsOf = () => selection.selected().reduce((sum, path) => sum + countAnchors(path.getAttribute("d") || ""), 0);
    actions.register({
        id: "path-flatten",
        label: "flatten",
        describe: "Replace curves by straight pieces which stay within pathops.flattenTolerance of them",
        enabled: pathsSelected,
        oneWay: { loses: "the curves: they become many straight pieces", done: "Curves flattened" },
        run: () => refused(onPaths((d, decimals) => flattenPath(d, config.pathops.flattenTolerance, decimals))),
    });
    actions.register({
        id: "path-thin",
        label: "simplify",
        describe: "Remove points which are not needed within pathops.simplifyTolerance. The result is straight pieces",
        enabled: pathsSelected,
        oneWay: { loses: "anchors, and with them small details and the curves of the path", done: "Path simplified" },
        run: () => {
            const before = anchorsOf();
            const reason = onPaths((d, decimals) => simplifyPath(d, config.pathops.simplifyTolerance, decimals));
            canvas.setAttribute("data-thinned", `${before}>${anchorsOf()}`);
            return refused(reason);
        },
    });
    // ---- clip and mask ---------------------------------------------------------------------------------------
    const idsNow = () => {
        const root = doc.root();
        return root === null ? [] : [root, ...root.querySelectorAll("[id]")].map((element) => element.getAttribute("id") || "");
    };
    for (const kind of ["clip", "mask"]) {
        actions.register({
            id: `sel-${kind}`,
            label: kind,
            describe: kind === "clip" ? "The topmost selected object becomes the clip of the others: they show only inside of its outline" : "The topmost selected object becomes the mask of the others: they show where it is light",
            enabled: () => someSelected() && selection.selected().length > 1,
            run: () => {
                const root = doc.root();
                const selected = selection.selected();
                if (root === null) {
                    return false;
                }
                // what will carry the clip: the one other object, or the group made around several
                const others = selected.filter((element) => element !== [...element.parentElement.children].filter((child) => selected.includes(child)).pop());
                const reason = assignClip(selected, kind, { root, freeId: (id) => freeId(id, idsNow()), decimals: decimalsFor(selected[0]) });
                if (reason !== "") {
                    return refused(reason);
                }
                const holder = others.length === 1 ? others[0] : others[0].parentElement;
                selection.select([holder]);
                doc.commit("canvas");
                return true;
            },
        });
    }
    const clipped = (element) => (referenceOf(element.getAttribute("clip-path")) !== null ? "clip" : referenceOf(element.getAttribute("mask")) !== null ? "mask" : null);
    actions.register({
        id: "sel-release",
        label: "release clip",
        describe: "Take the clip or mask off the selected object: its shape comes back as an object",
        enabled: () => someSelected() && selection.selected().every((element) => clipped(element) !== null),
        oneWay: { loses: "the link between the object and its clip or mask: they are two separate objects again", done: "Clip released" },
        run: () => {
            const root = doc.root();
            if (root === null) {
                return false;
            }
            const back = [];
            for (const element of selection.selected()) {
                const result = releaseClip(element, clipped(element), { root, decimals: decimalsFor(element), freeId: (id) => freeId(id, idsNow()) });
                if (typeof result === "string") {
                    return refused(result);
                }
                back.push(...result);
            }
            selection.select(back);
            doc.commit("canvas");
            return true;
        },
    });
    // ---- boolean operations and offset ---------------------------------------------------------------------
    // the outline of an element as a Shape: a path as it is, a basic shape through its path form
    const asShape = (element) => shapeOf(element, (shape) => {
        const attributes = {};
        for (const attribute of [...shape.attributes]) {
            attributes[attribute.name] = attribute.value;
        }
        const outline = shapeToPath(shape.localName, attributes, config.precision.max);
        return outline.ok ? outline.d : null;
    }, parseTransform);
    const outlined = () => someSelected() && selection.selected().every((element) => element.localName === "path" || isShape(element.localName));
    // curves are followed as closely as they are seen: the tolerance of the config is in pixels of the screen
    const flatness = () => config.pathops.flattenTolerance / (viewport.view().zoom || 1);
    const operations = {
        union: "Union: one shape covering everything the selected shapes cover",
        intersection: "Intersection: only what all of the selected shapes cover",
        difference: "Difference: the bottom shape without what the others cover",
        exclusion: "Exclusion: what an odd number of the selected shapes cover",
    };
    for (const [operation, describe] of Object.entries(operations)) {
        actions.register({
            id: `bool-${operation}`,
            label: operation,
            describe,
            enabled: () => outlined() && selection.selected().length > 1,
            oneWay: { loses: "the selected shapes: they are replaced by the result, and curves by straight pieces", done: `Shapes combined: ${operation}` },
            run: () => {
                const selected = selection.selected();
                const parent = selected[0].parentElement;
                // bottom first, as they stand in the file
                const ordered = parent === null ? selected : [...parent.children].filter((child) => selected.includes(child));
                const shapes = ordered.map(asShape);
                const failed = shapes.find((shape) => typeof shape === "string");
                if (failed !== undefined) {
                    return refused(failed);
                }
                const result = combineShapes(ordered, operation, shapes, flatness(), decimalsFor(ordered[0]));
                if (typeof result === "string") {
                    return refused(result);
                }
                selection.select([result]);
                doc.commit("canvas");
                return true;
            },
        });
    }
    /**
     * A new path next to the one selected shape: its outline moved by the distance of the field, or the
     * outline of a stroke that wide. The original stays, so this is an ordinary step, not a one-way one.
     */
    const outlineOf = (make, nothing) => {
        const [element] = selection.selected();
        const distance = Number(byId("offset-distance").value);
        if (!Number.isFinite(distance) || distance <= 0) {
            return refused("the distance has to be a number greater than 0");
        }
        const shape = asShape(element);
        if (typeof shape === "string") {
            return refused(shape);
        }
        let d;
        try {
            d = make(shape, distance);
        }
        catch (error) {
            return refused(error.message);
        }
        if (d === "") {
            return refused(nothing);
        }
        const id = element.getAttribute("id");
        const added = addOutline(element, d, id === null ? null : freeId(id, idsNow()));
        selection.select([added]);
        doc.commit("canvas");
        return true;
    };
    const oneOutlined = () => outlined() && selection.selected().length === 1;
    actions.register({
        id: "offset-grow",
        label: "grow",
        describe: "A new path around the selected shape, at the distance of the field",
        enabled: oneOutlined,
        run: () => outlineOf((shape, distance) => offsetPath(shape, distance, flatness(), config.precision.max), "the shape encloses nothing: there is nothing to grow"),
    });
    actions.register({
        id: "offset-shrink",
        label: "shrink",
        describe: "A new path inside of the selected shape, at the distance of the field",
        enabled: oneOutlined,
        run: () => outlineOf((shape, distance) => offsetPath(shape, -distance, flatness(), config.precision.max), "nothing is left at that distance"),
    });
    actions.register({
        id: "offset-stroke",
        label: "outline stroke",
        describe: "A new path which is the outline of a stroke as wide as the field, along the selected shape",
        enabled: oneOutlined,
        run: () => outlineOf((shape, distance) => strokeToPath(shape.d, distance, flatness(), config.precision.max, shape.matrix), "there is no line to outline"),
    });
    shortcuts.register("selectConstrain");
    // ---- clipboard: the selection as svg text -----------------------------------------------------------
    const clipboard = mountClipboard({
        selected: () => selection.selected(),
        select: (elements) => selection.select(elements),
        root: doc.root,
        scope: () => selection.scope(),
        // what comes from the clipboard is untrusted like a file
        clean: (text) => sanitizeSvg(text).root,
        commit: () => doc.commit("canvas"),
        enabled: () => tool === "select",
        offset: config.nudge.big,
        precision: config.precision,
        onRefuse: (reason) => {
            show({ message: `Not done: ${reason}`, intent: "warning", key: "refused" });
        },
    });
    actions.register({ id: "sel-duplicate", label: "duplicate", describe: "A copy of the selection, a little aside", shortcut: "duplicate", enabled: someSelected, run: () => clipboard.duplicate() > 0 });
    shortcuts.register("duplicate", () => actions.run("sel-duplicate"));
    // handled by the clipboard events of the browser, listed with the shortcuts
    for (const gesture of ["copy", "cut", "paste"]) {
        shortcuts.register(gesture);
    }
    actions.register({ id: "sel-delete", label: "delete", describe: "Delete the selected objects", shortcut: "deleteSelection", enabled: someSelected, run: () => refused(selection.remove()) });
    for (const [shortcut, action] of Object.entries({ group: "sel-group", ungroup: "sel-ungroup", bringForward: "sel-forward", sendBackward: "sel-backward", deleteSelection: "sel-delete" })) {
        shortcuts.register(shortcut, () => actions.run(action));
    }
    shortcuts.register("selectAll", () => selection.selectAll());
    for (const gesture of ["selectClick", "selectToggle", "selectMarquee", "selectInside"]) {
        shortcuts.register(gesture);
    }
    // step back. Select tool: the selection, then the entered group.
    // Node tool: the selection of anchors, then the path, then the tool
    shortcuts.register("stepBack", () => {
        if (tool === "select") {
            // a drag going on is given back first
            if (transform.cancel()) {
                return true;
            }
            if (selection.selected().length > 0) {
                selection.select([]);
                return true;
            }
            return selection.leave();
        }
        // pen: the path being drawn is thrown away; with nothing drawn the tool is left
        if (tool === "draw") {
            if (shapes.cancel()) {
                return true;
            }
            if (pen.drawing()) {
                pen.cancel();
            }
            else {
                setTool("select");
            }
            return true;
        }
        if (editing !== null && (editing.controller.selected().length > 0 || editing.controller.selectedHandle() !== null)) {
            editing.controller.select([]);
        }
        else if (editing !== null) {
            stopEditing();
            showNode();
        }
        else {
            setTool("select");
        }
        return true;
    });
    for (const gesture of ["nodeSelect", "nodeMove", "nodeInsert", "nodeDeleteClick", "nodeToggleSharp", "nodeBreak", "nodePull", "nodeConstrain"]) {
        shortcuts.register(gesture);
    }
    for (const action of actions.list()) {
        bindAction(byId(action.id), actions, action.id);
    }
    const keys = mountShortcuts(window, shortcuts, { canvas, tool: () => tool });
    showNode();
    showSelection();
    // opening the tab to look up a shortcut is not leaving the canvas: the list keeps describing it
    byId("tab-shortcuts").setAttribute("data-shortcuts-tab", "");
    const shortcutsTab = mountShortcutsTab(byId("panel-shortcuts"), shortcuts, { state: keys.state });
    keys.subscribe(shortcutsTab.render);
    problems.set("shortcuts", shortcuts.problems().map((message) => ({ severity: "warning", message: `shortcuts in config.json: ${message}` })));
    // the source editor has its own undo of text: replaced by the shared one, whatever keys reach it
    source.ready.then(({ editor }) => {
        editor.commands.addCommand({ name: "undo", bindKey: { win: "Ctrl-Z", mac: "Command-Z" }, exec: undo });
        editor.commands.addCommand({ name: "redo", bindKey: { win: "Ctrl-Shift-Z|Ctrl-Y", mac: "Command-Shift-Z|Command-Y" }, exec: redo });
    });
    // ---- start: the document comes from the link, or it is the initial icon -------------------------------
    const linked = url.read();
    applyText(linked === "" ? INITIAL : linked, "url");
    if (doc.root() === null) {
        // the link carried something which is not a document: start from the icon, the problem stays reported
        doc.setText(INITIAL, "url");
    }
    showUrl();
    fit();
});
