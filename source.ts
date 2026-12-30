/**
 * Source of the document: <ace-editor> set up for this project.
 *
 *   - ace is loaded from node_modules by a classic <script>, the component finds it on the page
 *   - checking of syntax in a worker is off: CSP doesn't allow workers made of text, errors come from Problems
 *   - undo of ace is off, there is one history for the whole document
 *
 * Page needs: ace.js in <script>, this module, and after it
 *   <script type="module" src="./ui/ace-web-component.js" data-main-ace="./node_modules/ace-builds/src-min-noconflict/ace.js"></script>
 */
import type { Reported } from "./problems.lib.ts";

type Range = object;

type AceSession = {
  setUndoManager: (manager: object) => void;
  setAnnotations: (list: { row: number; column: number; text: string; type: string }[]) => void;
  doc: { indexToPosition: (index: number) => { row: number; column: number } };
};

type AceEditor = {
  session: AceSession;
  setFontSize: (size: number) => void;
  setShowPrintMargin: (show: boolean) => void;
  gotoLine: (line: number, column: number, animate: boolean) => void;
  focus: () => void;
  isFocused: () => boolean;
  on: (event: "blur" | "focus" | "paste", listener: (event?: { text?: string }) => void) => void;
  selection: { setRange: (range: Range) => void };
  scrollToLine: (line: number, center: boolean, animate: boolean) => void;
};

type Ace = {
  config: { setDefaultValue: (path: string, name: string, value: unknown) => void };
  require: (name: string) => unknown;
};

type AceElement = HTMLElement & { value: string; ready: Promise<{ editor: AceEditor }> };

export type Source = {
  element: HTMLElement;
  value: () => string;
  /** doesn't call onInput */
  set: (text: string) => void;
  mark: (problems: Reported[]) => void;
  goTo: (line: number, column: number) => void;
  /** selects a piece of the text without taking the focus */
  selectRange: (from: number, to: number) => void;
  focused: () => boolean;
};

export type SourceOptions = {
  theme: string;
  fontSize: number;
  debounceMs: number;
  /** pasted: text pasted since the last call, null when there was only typing */
  onInput: (text: string, pasted: string | null) => void;
  onBlur?: () => void;
};

const getAce = (): Ace => (window as unknown as { ace: Ace }).ace;

getAce().config.setDefaultValue("session", "useWorker", false);

/** Real undo manager of ace, because ace calls many of its methods, which never remembers anything */
function createNoUndo(): object {
  const { UndoManager } = getAce().require("ace/undomanager") as { UndoManager: new () => object };

  return Object.assign(new UndoManager(), {
    add: () => {},
    undo: () => {},
    redo: () => {},
    canUndo: () => false,
    canRedo: () => false,
  });
}

export async function createSource(host: HTMLElement, options: SourceOptions): Promise<Source> {
  await customElements.whenDefined("ace-editor");

  const element = document.createElement("ace-editor") as AceElement;

  element.id = "source";

  element.dataset.testid = "source";

  element.setAttribute("lang", "svg");

  element.setAttribute("theme", options.theme);

  element.setAttribute("tab-size", "2");

  host.append(element);

  const { editor } = await element.ready;

  editor.session.setUndoManager(createNoUndo());

  editor.setFontSize(options.fontSize);

  editor.setShowPrintMargin(false);

  let timer: ReturnType<typeof setTimeout> | undefined;

  let pasted: string | null = null;

  const send = (): void => {
    clearTimeout(timer);

    timer = undefined;

    const text = pasted;

    pasted = null;

    options.onInput(element.value, text);
  };

  element.addEventListener("input", () => {
    clearTimeout(timer);

    timer = setTimeout(send, options.debounceMs);
  });

  editor.on("paste", (event) => {
    pasted = event?.text || null;
  });

  editor.on("blur", () => {
    // nothing typed is left waiting when the user goes to the canvas
    if (timer !== undefined) {
      send();
    }

    options.onBlur?.();
  });

  return {
    element,
    value: () => element.value,
    set: (text) => {
      clearTimeout(timer);

      timer = undefined;

      element.value = text;
    },
    mark: (problems) =>
      editor.session.setAnnotations(
        problems
          .filter((p) => p.line !== undefined)
          .map((p) => ({
            row: (p.line as number) - 1,
            column: (p.column || 1) - 1,
            text: p.message,
            type: p.severity,
          })),
      ),
    goTo: (line, column) => {
      editor.focus();

      editor.gotoLine(line, Math.max(0, column - 1), false);
    },
    selectRange: (from, to) => {
      const { Range } = getAce().require("ace/range") as {
        Range: new (a: number, b: number, c: number, d: number) => Range;
      };

      const a = editor.session.doc.indexToPosition(from);

      const b = editor.session.doc.indexToPosition(to);

      editor.selection.setRange(new Range(a.row, a.column, b.row, b.column));

      editor.scrollToLine(a.row, true, false);
    },
    focused: () => editor.isFocused(),
  };
}
