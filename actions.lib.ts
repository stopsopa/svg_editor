/**
 * Actions of the editor which can be run from buttons and menus. One list gives buttons, tooltips and the behaviour
 * common for all: one action = one step of the history.
 *
 * Some of them can't be turned back by any other action (a rectangle changed to a path is not a rectangle any more).
 * They have "loses": the button is red, the tooltip says what is lost, and after running there is a message with
 * the button Undo. Undo has to give back identical text, a test runs over all actions of the list and checks it.
 */
export type Action = {
  id: string;
  label: string;
  /** one sentence for the tooltip: what it does */
  explains: string;
  /** what can't be recovered, only for one-way actions */
  loses?: string;
  /** null: can be used now, text: why not */
  disabled?: () => string | null;
  run: () => void;
};

export type ActionEvents = {
  /** after every action: the document has changed */
  commit: () => void;
  /** after a one-way action */
  announce: (message: string) => void;
};

export type Actions = {
  register: (list: Action[]) => void;
  list: () => Action[];
  run: (id: string) => boolean;
};

export function createActions({ commit, announce }: ActionEvents): Actions {
  const actions = new Map<string, Action>();

  return {
    register: (list) => {
      for (const action of list) {
        if (actions.has(action.id)) {
          throw new Error(`action "${action.id}" is registered twice`);
        }

        actions.set(action.id, action);
      }
    },
    list: () => [...actions.values()],
    run: (id) => {
      const action = actions.get(id);

      if (!action) {
        throw new Error(`there is no action "${id}"`);
      }

      if (action.disabled?.()) {
        return false;
      }

      action.run();

      commit();

      if (action.loses) {
        announce(`${action.label}: done. ${action.loses}`);
      }

      return true;
    },
  };
}
