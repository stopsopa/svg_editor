/** Everything about selected elements in one column: actions, text, paint, effect. The same in the editor and on pages of tools. */
import type { Config } from "./config.ts";
import type { Editor } from "./editor.core.ts";
import { mountFilter } from "./filter.panel.ts";
import { mountGradient } from "./gradient.controller.ts";
import { kindOf } from "./opaque.lib.ts";
import { mountPaint } from "./paint.panel.ts";
import { mountPathOperations } from "./pathops.actions.ts";
import { mountText } from "./text.controller.ts";
import { mountActions, ORDER_ACTIONS } from "./toolbar.view.ts";

/** remembered by the browser, like other settings of the view */
const OPEN_KEY = "svg-editor-operations";

export function mountProperties(host: HTMLElement, editor: Editor, config: Config): void {
  const { selection, doc, viewport, problems } = editor;

  const section = (): HTMLElement => {
    const element = document.createElement("div");

    host.append(element);

    return element;
  };

  const basic = editor.actions
    .list()
    .map((a) => a.id)
    .filter((id) => !ORDER_ACTIONS.includes(id));

  mountActions(section(), editor, basic);

  const operationsHost = document.createElement("div");

  // registers its actions, buttons are drawn from them
  const operations = mountPathOperations(operationsHost, editor, config);

  /** elements of kinds without tools are never painted, nothing is written inside of them */
  const known = () => selection.elements().filter((e) => kindOf(e) !== "opaque");

  const size = (): number => Math.min(viewport.frame().rect.width, viewport.frame().rect.height);

  const text = mountText(section(), editor, config);

  const paint = mountPaint(
    section(),
    {
      elements: known,
      root: doc.root,
      size,
      changed: editor.changed,
      warn: (message) => problems.set("paint", message ? [{ severity: "warning", message }] : []),
    },
    config,
  );

  const effect = mountFilter(
    section(),
    {
      element: () => (known().length === 1 && selection.elements().length === 1 ? known()[0] : null),
      root: doc.root,
      size,
      changed: editor.changed,
    },
    config,
  );

  const details = document.createElement("details");

  details.open = localStorage.getItem(OPEN_KEY) !== "no";

  details.innerHTML = "<summary>Operations on paths</summary>";

  details.addEventListener("toggle", () => localStorage.setItem(OPEN_KEY, details.open ? "yes" : "no"));

  const buttons = document.createElement("div");

  details.append(buttons, operationsHost);

  host.append(details);

  const drawButtons = mountActions(buttons, editor, operations.ids);

  // trim from 0 to 100% can't be used, from 0 to 50% can
  operationsHost.addEventListener("input", drawButtons);

  mountGradient(
    {
      overlay: editor.overlay,
      root: doc.root,
      element: () => (editor.tool() === "select" && selection.elements().length === 1 ? known()[0] || null : null),
      changed: editor.changed,
    },
    {
      size: config.overlay.anchorSizePx + 2,
      hitTolerance: config.overlay.hitTolerancePx + 1,
      color: config.overlay.colors.guide,
    },
  );

  const render = (): void => {
    text.render();

    operations.render();

    paint.render();

    effect.render();
  };

  selection.subscribe(render);

  const showCurrentColor = (): void => host.style.setProperty("--current-color", viewport.settings().currentColor);

  viewport.subscribe(showCurrentColor);

  showCurrentColor();

  render();
}
