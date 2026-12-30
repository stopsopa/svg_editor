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
        `<button type="button" class="secondary" data-action="${id}" data-testid="action-${id}">${escapeHtml(label)}${
          loses ? ' <span class="one-way" data-testid="one-way">⇥ one-way</span>' : ""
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
        why ? `Can't be used now: ${why}` : keys ? display(keys, isMac()) : "",
        action?.loses ? `One-way: ${action.loses} Undo works until the page is closed.` : "",
      ]
        .filter((text) => text !== "")
        .join(" · ");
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
