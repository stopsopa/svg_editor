/**
 * Actions: the one list of things the user can make the editor do from a button or a menu (PLAN.md section 4.13).
 *
 * Why it exists: some actions throw information away (shape -> path, flatten, boolean operation...). Such
 * "one-way" action has to say so before it runs, and has to be revertable with undo. If every button
 * carried its own mark, tooltip and message, one of them would be forgotten. So an action is registered once,
 * with the flag oneWay: { loses: "..." }, and from that single entry come:
 *   - the label of its button and its tooltip, with the keys of its shortcut
 *   - the visible "one-way" mark and the words about what is lost
 *   - the message right after it ran, offering the way back (Undo)
 *   - a generic test: every registered one-way action is run, undone, and the document has to be identical
 *
 * Two layers:
 *   pure core  - the registry, the text of tooltips and messages. Tested in node (actions.lib.test.ts)
 *   controller - bindAction(): makes an existing <button> the button of an action. Tested by shortcuts.e2e.ts
 *
 * Usage:
 *
 *   const actions = createActions({ keysOf: (id) => ["⌘Z"], notify: (notice) => show({ message: notice.message }) });
 *   actions.register({ id: "undo", label: "undo", describe: "Undo the last change", shortcut: "undo", run: undo, enabled: () => history.canUndo() });
 *   bindAction(button, actions, "undo");
 *   actions.refresh();   // after anything which may change what is enabled
 */

export type OneWay = {
  // plain words: what cannot be got back by another action of the editor
  loses: string;
  // message after it ran, e.g. "Rectangle converted to path"
  done: string;
};

export type Action = {
  id: string;
  // text of the button
  label: string;
  // one sentence for the tooltip
  describe: string;
  // return false = nothing was done
  run: () => void | boolean;
  // missing = always
  enabled?: () => boolean;
  // id of its entry in the shortcuts registry
  shortcut?: string;
  oneWay?: OneWay;
};

// what is shown after a one-way action ran
export type Notice = { action: string; message: string; undo: boolean };

export type Actions = {
  register: (action: Action) => void;
  get: (id: string) => Action;
  list: () => Action[];
  isEnabled: (id: string) => boolean;
  // runs it when enabled; true when it did something
  run: (id: string) => boolean;
  // text of the tooltip, lines separated by "\n"
  tooltip: (id: string) => string;
  // something changed what may be enabled: tell the buttons
  refresh: () => void;
  subscribe: (listener: () => void) => () => void;
};

export type ActionsOptions = {
  // keys of a shortcut, as shown to the user (from the shortcuts registry)
  keysOf?: (shortcut: string) => string[];
  // shows the message after a one-way action
  notify?: (notice: Notice) => void;
  // asked before a one-way action when the user wants a question each time; false cancels
  confirm?: (action: Action) => boolean;
};

export const oneWayNote = "One-way. Undo brings it back while this page stays open, not after a reload.";

export function createActions(options: ActionsOptions = {}): Actions {
  const actions = new Map<string, Action>();

  const listeners = new Set<() => void>();

  function get(id: string): Action {
    const action = actions.get(id);

    if (action === undefined) {
      throw new Error(`actions: >${id}< is not registered`);
    }

    return action;
  }

  function refresh(): void {
    for (const listener of [...listeners]) {
      listener();
    }
  }

  const isEnabled = (id: string): boolean => {
    const action = get(id);

    return action.enabled === undefined || action.enabled();
  };

  return {
    register: (action) => {
      if (actions.has(action.id)) {
        throw new Error(`actions: >${action.id}< is registered twice`);
      }

      if (action.oneWay !== undefined && (action.oneWay.loses.trim() === "" || action.oneWay.done.trim() === "")) {
        throw new Error(`actions: one-way action >${action.id}< has to say what is lost and what was done`);
      }

      actions.set(action.id, action);

      refresh();
    },
    get,
    list: () => [...actions.values()],
    isEnabled,
    run: (id) => {
      const action = get(id);

      if (!isEnabled(id)) {
        return false;
      }

      if (action.oneWay !== undefined && options.confirm && !options.confirm(action)) {
        return false;
      }

      const done = action.run() !== false;

      if (done && action.oneWay !== undefined && options.notify) {
        options.notify({ action: id, message: action.oneWay.done, undo: true });
      }

      refresh();

      return done;
    },
    tooltip: (id) => {
      const action = get(id);

      const keys = action.shortcut !== undefined && options.keysOf ? options.keysOf(action.shortcut) : [];

      const lines = [keys.length > 0 ? `${action.describe} (${keys.join(" or ")})` : action.describe];

      if (action.oneWay !== undefined) {
        lines.push(`Lost: ${action.oneWay.loses}`, oneWayNote);
      }

      return lines.join("\n");
    },
    refresh,
    subscribe: (listener) => {
      listeners.add(listener);

      return () => listeners.delete(listener);
    },
  };
}

// ---- controller -----------------------------------------------------------------------------------------

/**
 * Makes an existing <button> the button of an action: label, one-way mark, tooltip (a popover="hint",
 * shown by the browser on hover and keyboard focus through the interestfor attribute), disabled state, click.
 * The tooltip is appended to the document body; popover.css places it next to the button.
 */
export function bindAction(button: HTMLButtonElement, actions: Actions, id: string): void {
  const action = actions.get(id);

  const testId = button.getAttribute("data-testid") || `action-${id}`;

  const tip = document.createElement("span");

  tip.id = `tip-${testId}`;

  tip.setAttribute("popover", "hint");

  tip.setAttribute("data-popover", "");

  tip.className = "bottom actions-tooltip";

  tip.setAttribute("data-testid", `tip-${testId}`);

  document.body.append(tip);

  button.setAttribute("data-action", id);

  button.setAttribute("interestfor", tip.id);

  button.setAttribute("aria-describedby", tip.id);

  button.replaceChildren(action.label);

  if (action.oneWay !== undefined) {
    const mark = document.createElement("span");

    mark.className = "actions-oneway";

    mark.setAttribute("data-testid", `${testId}-oneway`);

    mark.textContent = "one-way";

    button.append(" ", mark);

    button.setAttribute("data-oneway", "true");
  }

  function sync(): void {
    button.disabled = !actions.isEnabled(id);

    // each line of the tooltip is a line of text, never markup
    tip.replaceChildren(
      ...actions
        .tooltip(id)
        .split("\n")
        .map((line) => {
          const row = document.createElement("div");

          row.textContent = line;

          return row;
        }),
    );
  }

  button.addEventListener("click", () => actions.run(id));

  actions.subscribe(sync);

  sync();
}
