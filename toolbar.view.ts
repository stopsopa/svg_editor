/** Buttons of tools and of actions, drawn from the editor: what is chosen, what can be used now, what is one-way. */
import { escapeHtml } from "./common.ts";
import type { Editor, Tool } from "./editor.core.ts";
import { display, isMac } from "./shortcuts.lib.ts";

const ICONS: Record<string, string> = {
  select: "M5 3l13 8-6 1.5L9 18z",
  node: "M4 18C4 8 20 16 20 6M2.5 16.5h3v3h-3zM18.5 4.5h3v3h-3z",
  pen: "M4 20l3-9 7-7 6 6-7 7zM4 20l6-6",
  rect: "M4 6h16v12H4z",
  ellipse: "M3 12a9 6 0 0 0 18 0 9 6 0 0 0-18 0z",
  line: "M4 20L20 4",
  text: "M5 6V4h14v2M12 4v16M9 20h6",
};

/**
 * Icons of actions. Drawn here only until real ones are picked: data-icon-placeholder on the
 * svg marks them, see ai.md for the list of icons of the project.
 */
const ACTION_ICONS: Record<string, string> = {
  delete: "M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5",
  duplicate: "M9 9h11v11H9zM5 15H4V4h11v1",
  group: "M3 7V3h4M17 3h4v4M21 17v4h-4M7 21H3v-4M7 7h6v6H7zM11 13v4h6v-6h-4",
  ungroup: "M3 3h8v8H3zM13 13h8v8h-8zM15 5h4v4M9 19H5v-4",
  flipX: "M12 3v18M9 7v10H3zM15 7v10h6z",
  flipY: "M3 12h18M7 9h10V3zM7 15h10v6z",
  forward: "M12 20V4M6 10l6-6 6 6",
  backward: "M12 4v16M6 14l6 6 6-6",
  front: "M5 3h14M12 21V7M6 13l6-6 6 6",
  back: "M5 21h14M12 3v14M6 11l6 6 6-6",
  toPath: "M4 4h4v4H4zM16 4h4v4h-4zM16 16h4v4h-4zM4 16h4v4H4zM8 6h8M18 8v8M16 18H8M6 16V8",
  applyTransform: "M9 2l8 4.5-4.5 8-8-4.5zM11 19l3 3 7-7",
  unite: "M3 3h12v6h6v12H9v-6H3z",
  subtract: "M3 3h12v6H9v6H3zM18 9h3v3M21 18v3h-3M12 21H9v-3",
  intersect: "M3 3h12v12H3zM9 9h12v12H9z",
  exclude: "M3 3h12v12H3zM9 9h12v12H9z",
  offset: "M3 3h18v18H3zM8 8h8v8H8z",
  simplify: "M3 17C5 3 19 3 21 17M1.5 17h3v3h-3zM19.5 17h3v3h-3z",
  flatten: "M3 19l3-9 6-4 6 4 3 9",
  trim: "M6 3l10 13M18 3L8 16M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM21 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0z",
  extend: "M2 12h20M6 8l-4 4 4 4M18 8l4 4-4 4",
  reverse: "M4 8h15M15 4l4 4-4 4M20 16H5M9 12l-4 4 4 4",
  closePath: "M9 4.6A8 8 0 1 0 15 4.6M7.5 3h3v3h-3zM13.5 3h3v3h-3z",
  splitPath: "M2 12h7M15 12h7M12 3v4M12 10.5v3M12 17v4",
  join: "M2 12h7M6 9l3 3-3 3M22 12h-7M18 9l-3 3 3 3M12 5v14",
  crossings: "M4 4l16 16M20 4L4 20M9 9h6v6H9z",
  clip: "M6 2v16h16M2 6h16v16",
  mask: "M3 3h18v18H3zM12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10z",
  releaseCover: "M6 2v16h16M2 6h16v16M22 2L2 22",
};

/** Filled part of an icon: what is left after the operation */
const ACTION_AREAS: Record<string, string> = {
  unite: ACTION_ICONS.unite,
  subtract: "M3 3h12v6H9v6H3z",
  intersect: "M9 9h6v6H9z",
  exclude: "M3 3h12v6H9v6H3zM15 9h6v12H9v-6h6z",
  offset: "M8 8h8v8H8z",
  crossings: "M9 9h6v6H9z",
  mask: "M12 7a5 5 0 0 0 0 10z",
};

/** Temporary drawings too, until real icons are picked */
const HISTORY_ICONS = {
  undo: "M8 5L4 9l4 4M4 9h10a5.5 5.5 0 0 1 0 11H9",
  redo: "M16 5l4 4-4 4M20 9H10a5.5 5.5 0 0 0 0 11h5",
};

/** Undo and redo which were buttons with text: an icon, the name for screen readers, a tooltip with the shortcut */
export function decorateHistory(buttons: Record<keyof typeof HISTORY_ICONS, HTMLElement>, editor: Editor): void {
  for (const id of ["undo", "redo"] as const) {
    const button = buttons[id];

    const keys = editor.shortcuts.list().find((s) => s.id === id)?.keys[0];

    button.ariaLabel = id;

    button.dataset.tip = `${id}${keys ? ` ${display(keys, isMac())}` : ""}\nOne history for the canvas and the source`;

    button.innerHTML = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8"
      stroke-linecap="round" stroke-linejoin="round" data-icon-placeholder="${id}"><path d="${HISTORY_ICONS[id]}"/></svg>`;
  }
}

export function mountTools(host: HTMLElement, editor: Editor, tools: Tool[]): void {
  const keys = (id: string): string => {
    const found = editor.shortcuts.list().find((s) => s.id === `tool-${id}`);

    // a shortcut can be switched off in config.json
    return found?.keys[0] ? ` ${display(found.keys[0], isMac())}` : "";
  };

  host.innerHTML = `<div class="button-group">${tools
    .map(
      (
        id,
      ) => `<button type="button" data-tool="${id}" data-testid="tool-${id}" aria-label="${id}" data-tip="${id}${keys(id)}">
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8"
          stroke-linejoin="round"><path d="${ICONS[id]}"/></svg></button>`,
    )
    .join("")}</div>`;

  const render = (): void =>
    host.querySelectorAll<HTMLElement>("[data-tool]").forEach((button) => {
      const chosen = button.dataset.tool === editor.tool();

      button.classList.toggle("secondary", !chosen);

      button.setAttribute("aria-pressed", String(chosen));
    });

  host.addEventListener("click", (event) => {
    const button = (event.target as Element).closest<HTMLElement>("[data-tool]");

    if (button) {
      editor.setTool(button.dataset.tool as Tool);

      editor.focus();
    }
  });

  editor.onTool(render);

  render();
}

/** Order of drawing is what Layers show, so these buttons are there and not with other properties */
export const ORDER_ACTIONS = ["forward", "backward", "front", "back"];

/** Returned function draws buttons again, for reasons not known here */
export function mountActions(host: HTMLElement, editor: Editor, ids: string[]): () => void {
  const { actions, shortcuts, selection } = editor;

  const list = ids.map((id) => {
    const action = actions.list().find((a) => a.id === id);

    if (!action) {
      throw new Error(`there is no action "${id}"`);
    }

    return action;
  });

  host.classList.add("actions", "gcp-css", "gcp-small");

  host.innerHTML = list
    .map(
      ({ id, label, loses }) =>
        `<button type="button" class="secondary ${loses ? "gcp-error" : ""}" ${loses ? "data-one-way" : ""} data-action="${id}" data-testid="action-${id}"
          aria-label="${escapeHtml(label)}${loses ? ", one-way" : ""}">${
            ACTION_ICONS[id]
              ? `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8"
                  stroke-linejoin="round" data-icon-placeholder="${id}">${ACTION_AREAS[id] ? `<path d="${ACTION_AREAS[id]}" fill="currentColor" fill-opacity=".45" stroke="none"/>` : ""}<path d="${ACTION_ICONS[id]}"/></svg>`
              : escapeHtml(label)
          }</button>`,
    )
    .join("");

  function render(): void {
    host.querySelectorAll<HTMLButtonElement>("[data-action]").forEach((button) => {
      const action = list.find((a) => a.id === button.dataset.action);

      const why = action?.disabled?.() || null;

      const keys = shortcuts.list().find((s) => s.id === `action-${action?.id}`)?.keys[0];

      // not "disabled": such a button would not show the tooltip saying why
      button.setAttribute("aria-disabled", String(why !== null));

      button.dataset.tip = [
        `${action?.label}${keys ? ` ${display(keys, isMac())}` : ""}`,
        action?.explains || "",
        why ? `Can't be used now: ${why}` : "",
        action?.loses ? `One-way: ${action.loses} Undo works until the page is closed.` : "",
      ]
        .filter((text) => text !== "")
        .join("\n");
    });
  }

  host.addEventListener("click", (event) => {
    const button = (event.target as Element).closest<HTMLElement>("[data-action]");

    if (button) {
      actions.run(button.dataset.action as string);

      editor.focus();
    }
  });

  editor.doc.subscribe(render);

  // points selected with the node tool
  editor.onTool(render);

  render();

  selection.subscribe(render);

  return render;
}
