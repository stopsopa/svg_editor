/**
 * Canvas with a document: overlay, viewport, live document, problems and history connected together.
 * The base of the editor and of case study pages of tools, which need a real document to work on.
 */
import type { Config } from "./config.ts";
import { createDocument, type LiveDocument, type Origin } from "./document.lib.ts";
import { createHistory, type History } from "./history.lib.ts";
import { mountOverlay, type Overlay } from "./overlay.lib.ts";
import { createProblems, type Problems } from "./problems.lib.ts";
import { createSelection, type Selection } from "./selection.lib.ts";
import { createViewport, type Frame, type Viewport, type ViewSettings } from "./viewport.lib.ts";

export type Workspace = {
  config: Config;
  overlay: Overlay;
  viewport: Viewport;
  doc: LiveDocument;
  problems: Problems;
  history: History<string>;
  selection: Selection;
  /** elements which can't be picked on the canvas, set by Layers */
  locked: Set<Element>;
  /** a tool has changed the tree. finished: one step of the history */
  changed: (finished?: boolean) => void;
  undo: () => void;
  redo: () => void;
  /** another document, one step of the history */
  replace: (text: string, origin?: Origin) => boolean;
  destroy: () => void;
};

export const viewSettings = ({ viewport, document }: Config): ViewSettings => ({
  background: viewport.background as ViewSettings["background"],
  border: viewport.frameBorderVisible,
  grid: viewport.gridVisible,
  outside: viewport.showOutsideFrame,
  currentColor: document.currentColorPreview,
});

export function createWorkspace(
  canvas: HTMLElement,
  config: Config,
  text: string,
  settings = viewSettings(config),
): Workspace {
  const overlay = mountOverlay(canvas);

  const problems = createProblems();

  let doc: LiveDocument | null = null;

  const viewport = createViewport(
    overlay,
    () => doc && doc.root(),
    { ...config.viewport, borderColor: config.overlay.colors.canvasBorder },
    settings,
  );

  const live = createDocument(viewport.area, problems, text);

  doc = live;

  viewport.refresh();

  viewport.fit();

  const locked = new Set<Element>();

  const selection = createSelection(live.root, isLockedIn({ locked }));

  const history = createHistory(live.text(), { limit: config.history.limit, pauseMs: config.history.typingPauseMs });

  /** Another drawing, not another shape. A frame made from the content is different after every change of a shape */
  function isNewFrame(before: Frame, after: Frame): boolean {
    const [a, b] = [before.rect, after.rect];

    if (before.source !== after.source) {
      return true;
    }

    const ratio = Math.max(b.width, b.height) / Math.max(a.width, a.height);

    return after.source === "content"
      ? ratio > 2 || ratio < 0.5
      : a.x !== b.x || a.y !== b.y || a.width !== b.width || a.height !== b.height;
  }

  live.subscribe(({ origin, preview }) => {
    const before = viewport.frame();

    viewport.refresh();

    // zoom good for a small icon shows only an empty corner of a big one. Tools on the canvas keep the view themselves
    if (origin !== "canvas" && isNewFrame(before, viewport.frame())) {
      viewport.fit();
    }

    if (origin !== "canvas" || !preview) {
      selection.prune();
    }
  });

  const restore = (state: string | null): void => {
    if (state !== null) {
      live.setText(state, "history");
    }
  };

  return {
    config,
    overlay,
    viewport,
    doc: live,
    problems,
    history,
    selection,
    locked,
    changed: (finished = true) => {
      live.changed("canvas", !finished);

      if (finished) {
        history.push(live.text(), "action", performance.now());
      }
    },
    undo: () => restore(history.undo()),
    redo: () => restore(history.redo()),
    replace: (next, origin = "import") => {
      const done = live.setText(next, origin);

      if (done) {
        selection.clear();

        history.push(live.text(), "action", performance.now());

        viewport.fit();
      }

      return done;
    },
    destroy: () => {
      viewport.destroy();

      overlay.destroy();
    },
  };
}

export const isLockedIn =
  ({ locked }: Pick<Workspace, "locked">) =>
  (element: Element): boolean => {
    for (let e: Element | null = element; e !== null; e = e.parentElement) {
      if (locked.has(e)) {
        return true;
      }
    }

    return false;
  };
