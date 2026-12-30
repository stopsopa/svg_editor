/**
 * The only undo / redo of the document, shared by the canvas and the source editor (undo of ace is switched off).
 *
 * A step is a finished action: whole drag, or a burst of typing. Typing is glued to the previous typing until there is
 * a pause or something else happens. Pure: time is given from outside.
 */
export type HistoryOptions = { limit: number; pauseMs: number };

export type History<T> = {
  /** kind "typing" can be glued, everything else is always a step of its own */
  push: (state: T, kind: "action" | "typing", now: number) => void;
  /** the next typing starts a new step, called when the focus leaves the source */
  close: () => void;
  undo: () => T | null;
  redo: () => T | null;
  canUndo: () => boolean;
  canRedo: () => boolean;
  current: () => T;
  /** number of steps which can be undone */
  size: () => number;
};

export function createHistory<T>(initial: T, { limit, pauseMs }: HistoryOptions, same = Object.is): History<T> {
  let states: T[] = [initial];

  let index = 0;

  let lastTyping: number | null = null;

  return {
    push: (state, kind, now) => {
      if (same(state, states[index])) {
        return;
      }

      const glue = kind === "typing" && lastTyping !== null && now - lastTyping <= pauseMs && index > 0;

      states = [...states.slice(0, glue ? index : index + 1), state].slice(-(limit + 1));

      index = states.length - 1;

      lastTyping = kind === "typing" ? now : null;
    },
    close: () => {
      lastTyping = null;
    },
    undo: () => {
      lastTyping = null;

      if (index === 0) {
        return null;
      }

      index -= 1;

      return states[index];
    },
    redo: () => {
      lastTyping = null;

      if (index === states.length - 1) {
        return null;
      }

      index += 1;

      return states[index];
    },
    canUndo: () => index > 0,
    canRedo: () => index < states.length - 1,
    current: () => states[index],
    size: () => index,
  };
}
